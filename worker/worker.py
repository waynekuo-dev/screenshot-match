"""
M1 worker: polls one job at a time, downloads the video, runs Whisper,
writes TXT back to job_sessions.subtitle_txt_content.

Started by distributor.py (one Popen per pending job). Reads JOB_ID from env.
Reads OPENAI_API_KEY / SUPABASE_URL / SUPABASE_SECRET_KEY from AWS Secrets
Manager — the EC2's IAM instance profile grants `secretsmanager:GetSecretValue`
on exactly those three secret names, so no credentials ever live on disk.
"""
import os
import sys
import math
import subprocess
import tempfile
from pathlib import Path

import boto3
from openai import OpenAI
from supabase import create_client


def _get_secret(client, name: str) -> str:
    """Fetch one Secrets Manager secret by name (returns the SecretString)."""
    return client.get_secret_value(SecretId=name)["SecretString"]


def _load_secrets() -> dict[str, str]:
    """Load the three creds. Prefer env vars (M4 / Fargate: injected by the Lambda's
    RunTask override), falling back to AWS Secrets Manager (M1 / EC2 instance profile).
    The same image therefore runs in both environments."""
    keys = ("OPENAI_API_KEY", "SUPABASE_URL", "SUPABASE_SECRET_KEY")
    if all(os.environ.get(k) for k in keys):
        return {k: os.environ[k] for k in keys}
    sm = boto3.client("secretsmanager")
    return {
        "OPENAI_API_KEY": _get_secret(sm, "openai-api-key"),
        "SUPABASE_URL": _get_secret(sm, "supabase-url"),
        "SUPABASE_SECRET_KEY": _get_secret(sm, "supabase-secret-key"),
    }


_secrets = _load_secrets()
db = create_client(_secrets["SUPABASE_URL"], _secrets["SUPABASE_SECRET_KEY"])
openai_client = OpenAI(api_key=_secrets["OPENAI_API_KEY"])

# OpenAI Whisper has a 25 MB file-size limit. 10 minutes of 64 kbps mono mp3 ~= 4.8 MB,
# safely under the limit. Long videos get split into 600-second chunks.
CHUNK_SECONDS = 600


def get_job(job_id: str) -> dict:
    return db.table("jobs").select("*").eq("id", job_id).single().execute().data


def update_job(job_id: str, **fields) -> None:
    db.table("jobs").update({**fields, "updated_at": "now()"}).eq("id", job_id).execute()


def update_session(session_id: str, **fields) -> None:
    db.table("job_sessions").update(fields).eq("id", session_id).execute()


def get_credits_balance(user_id: str) -> float:
    rows = db.table("profiles").select("credits_balance").eq("id", user_id).limit(1).execute().data
    return float(rows[0]["credits_balance"]) if rows else 0.0


def mark_insufficient(job_id: str, user_id: str, minutes: int, balance: float) -> None:
    """Terminal state: not enough credits. No Whisper call, nothing deducted."""
    update_job(job_id, status="insufficient_credits")
    db.table("credit_transactions").insert({
        "user_id": user_id,
        "amount": 0,
        "type": "deduction",
        "description": f"Insufficient credits: video is {minutes} min, you have {int(balance)}",
        "job_id": job_id,
    }).execute()


def deduct_credits(job_id: str, user_id: str, minutes: int) -> None:
    """On success: write a deduction ledger row and decrement the balance."""
    db.table("credit_transactions").insert({
        "user_id": user_id,
        "amount": -minutes,
        "type": "deduction",
        "description": f"Transcribed {minutes} min video",
        "job_id": job_id,
    }).execute()
    balance = get_credits_balance(user_id)
    db.table("profiles").update(
        {"credits_balance": max(0.0, balance - minutes)}
    ).eq("id", user_id).execute()


def probe_duration_minutes_cheap(url: str) -> "int | None":
    """Read duration WITHOUT downloading (works for manifest sources like YouTube/
    Vimeo). Returns None for direct mp4/mp3 URLs that report `NA` — those fall back
    to a precise ffprobe after download."""
    url = url.strip()
    if not url.startswith(("http://", "https://")):
        return None
    try:
        out = subprocess.run(
            ["yt-dlp", "--print", "duration", "--no-warnings", url],
            check=True, capture_output=True, text=True, timeout=30,
        ).stdout.strip()
    except subprocess.SubprocessError:
        return None
    if not out or out.upper() == "NA":
        return None
    try:
        return max(1, math.ceil(float(out) / 60))
    except ValueError:
        return None


def download_video(url: str, dest_dir: Path) -> Path:
    """yt-dlp for URLs; pass through for local file paths."""
    url = url.strip()  # pasted URLs often carry stray whitespace
    if url.startswith(("http://", "https://")):
        out_template = str(dest_dir / "video.%(ext)s")
        subprocess.run(["yt-dlp", "-o", out_template, url], check=True)
        return next(dest_dir.glob("video.*"))
    return Path(url).expanduser().resolve()


def to_mp3(video_path: Path, dest_dir: Path) -> Path:
    """Convert any video/audio container to 64 kbps mono 16 kHz mp3 (Whisper-friendly)."""
    mp3 = dest_dir / "audio.mp3"
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(video_path),
            "-vn", "-ac", "1",
            "-ar", "16000", "-ab", "64k",
            "-acodec", "libmp3lame",
            str(mp3),
        ],
        check=True,
        capture_output=True,
    )
    return mp3


def get_duration_seconds(audio_path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(out.stdout.strip())


def split_chunks(mp3_path: Path, dest_dir: Path) -> list[Path]:
    """Split into CHUNK_SECONDS-second chunks (re-encode to keep sizes predictable)."""
    duration = get_duration_seconds(mp3_path)
    n_chunks = max(1, math.ceil(duration / CHUNK_SECONDS))
    chunks = []
    for i in range(n_chunks):
        chunk = dest_dir / f"chunk_{i:03d}.mp3"
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", str(mp3_path),
                "-ss", str(i * CHUNK_SECONDS),
                "-t", str(CHUNK_SECONDS),
                "-acodec", "libmp3lame",
                "-ab", "64k",
                str(chunk),
            ],
            check=True,
            capture_output=True,
        )
        chunks.append(chunk)
    return chunks


def transcribe_chunk(chunk_path: Path, language: str) -> str:
    with open(chunk_path, "rb") as f:
        return openai_client.audio.transcriptions.create(
            model="whisper-1",
            file=f,
            response_format="text",
            language=language,
        )


def main() -> None:
    job_id = os.environ["JOB_ID"]
    job = get_job(job_id)
    session_id = job["current_session_id"]
    user_id = job["user_id"]

    # Claim the job FIRST — if anything below crashes, the job sits in
    # 'downloading' and won't be re-spawned by the distributor's pending poll.
    update_job(job_id, status="downloading")
    print(f"[{job_id}] downloading {job['video_source_url']}")

    balance = get_credits_balance(user_id)

    # Stage 1 — cheap gate: block before downloading when duration is known.
    cheap_minutes = probe_duration_minutes_cheap(job["video_source_url"])
    if cheap_minutes is not None and cheap_minutes > balance:
        mark_insufficient(job_id, user_id, cheap_minutes, balance)
        print(f"[{job_id}] insufficient credits (pre-download): {cheap_minutes} min > {balance} cr")
        return

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        video = download_video(job["video_source_url"], tmp_path)
        mp3 = to_mp3(video, tmp_path)

        # Stage 2 — precise gate: ffprobe the actual audio, 1 credit per minute.
        minutes = max(1, math.ceil(get_duration_seconds(mp3) / 60))
        if minutes > balance:
            mark_insufficient(job_id, user_id, minutes, balance)
            print(f"[{job_id}] insufficient credits: {minutes} min > {balance} cr")
            return

        update_job(job_id, status="transcribe")
        chunks = split_chunks(mp3, tmp_path)
        print(f"[{job_id}] transcribing {len(chunks)} chunk(s)")

        full_text = "\n\n".join(
            transcribe_chunk(c, job["language"]) for c in chunks
        )

        update_session(session_id, subtitle_txt_content=full_text)
        deduct_credits(job_id, user_id, minutes)
        update_job(job_id, status="done")

    print(f"[{job_id}] done — {len(full_text)} chars, -{minutes} cr")


if __name__ == "__main__":
    main()
