"""M4 serverless distributor — replaces M1's always-on distributor.py.

Fired by EventBridge every minute. One pass: find pending jobs that haven't been
spawned yet (job_sessions.fargate_task_arn IS NULL), launch one Fargate task per
job via ecs:RunTask, and stamp the task ARN so a re-poll never double-spawns.

Imports only boto3 + supabase (no OpenAI/Anthropic) — it forwards the worker's
creds to the Fargate task via containerOverrides env.
"""
import os
import boto3
from supabase import create_client

db = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])
ecs = boto3.client("ecs")

CLUSTER = os.environ["ECS_CLUSTER"]
TASK_DEF = os.environ["TASK_DEFINITION"]
SUBNETS = [s for s in os.environ["SUBNETS"].split(",") if s]
SECURITY_GROUPS = [s for s in os.environ.get("SECURITY_GROUPS", "").split(",") if s]
WORKER_ENV_KEYS = ("SUPABASE_URL", "SUPABASE_SECRET_KEY", "OPENAI_API_KEY")


def _ensure_session(job_id: str) -> str:
    """Return the job's current_session_id, creating AND linking a session if absent.
    The link (jobs.current_session_id) is the easy-to-miss part: without it the
    worker crashes on its first update_session()."""
    job = db.table("jobs").select("current_session_id").eq("id", job_id).single().execute().data
    if job.get("current_session_id"):
        return job["current_session_id"]
    row = db.table("job_sessions").insert({"job_id": job_id, "session_number": 1}).execute().data[0]
    db.table("jobs").update({"current_session_id": row["id"]}).eq("id", job_id).execute()
    return row["id"]


def _already_spawned(session_id: str) -> bool:
    s = db.table("job_sessions").select("fargate_task_arn").eq("id", session_id).single().execute().data
    return bool(s and s.get("fargate_task_arn"))


def handler(event, context):
    pending = db.table("jobs").select("id").eq("status", "pending").execute().data or []
    spawned = 0
    for job in pending:
        job_id = job["id"]
        session_id = _ensure_session(job_id)
        if _already_spawned(session_id):
            continue  # idempotency — a task is already out for this job

        worker_env = [{"name": k, "value": os.environ[k]} for k in WORKER_ENV_KEYS]
        worker_env.append({"name": "JOB_ID", "value": job_id})
        netcfg = {"awsvpcConfiguration": {"subnets": SUBNETS, "assignPublicIp": "ENABLED"}}
        if SECURITY_GROUPS:
            netcfg["awsvpcConfiguration"]["securityGroups"] = SECURITY_GROUPS

        resp = ecs.run_task(
            cluster=CLUSTER,
            taskDefinition=TASK_DEF,
            launchType="FARGATE",
            networkConfiguration=netcfg,
            overrides={"containerOverrides": [{"name": "worker", "environment": worker_env}]},
        )
        tasks = resp.get("tasks", [])
        if not tasks:
            print(f"run_task failed for {job_id}: {resp.get('failures')}")
            continue
        arn = tasks[0]["taskArn"]
        db.table("job_sessions").update({"fargate_task_arn": arn}).eq("id", session_id).execute()
        spawned += 1
        print(f"spawned {job_id} -> {arn}")

    print(f"distributor pass: pending={len(pending)} spawned={spawned}")
    return {"pending": len(pending), "spawned": spawned}
