-- Add a cached AI summary alongside each session's transcript.
-- Generated on demand by POST /api/jobs/[id]/summary (OpenAI chat completions),
-- then reused for free on subsequent "View" clicks.
alter table public.job_sessions add column summary_content text;
