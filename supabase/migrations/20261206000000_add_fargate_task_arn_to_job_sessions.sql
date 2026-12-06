-- M4 serverless: idempotency for the stateless Lambda distributor.
-- The Lambda only spawns jobs WHERE fargate_task_arn IS NULL, and writes the
-- task ARN right after ecs:RunTask, so a re-poll never double-spawns a job.
alter table job_sessions add column if not exists fargate_task_arn text;
create index if not exists idx_job_sessions_unspawned
  on job_sessions (id) where fargate_task_arn is null;
