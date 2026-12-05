import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/jobs — enqueue a new transcription job for the signed-in user.
export async function POST(req: Request) {
  // 1. Authenticate the caller via the cookie session.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Fast credit floor: block the obvious "no credits" case at submit. The
  // precise per-minute check runs on the worker, where the duration is known.
  const { data: profile } = await supabase
    .from("profiles")
    .select("credits_balance")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || Number(profile.credits_balance) < 1) {
    return NextResponse.json(
      { error: "insufficient credits — buy more at /credits" },
      { status: 402 },
    );
  }

  const body = await req.json().catch(() => ({}));
  // Trim — pasted URLs often carry a leading/trailing space, which would make
  // the worker treat the URL as a local path and skip the download.
  const videoUrl = typeof body.video_source_url === "string" ? body.video_source_url.trim() : "";
  if (!videoUrl) {
    return NextResponse.json({ error: "video_source_url required" }, { status: 400 });
  }
  const topic = typeof body.topic === "string" && body.topic.trim() ? body.topic.trim() : null;

  // 2. Insert job + its first session with the Secret key (bypasses RLS).
  //    The caller is already authenticated above; we set user_id explicitly.
  const admin = createAdminClient();

  const { data: job, error: jobErr } = await admin
    .from("jobs")
    .insert({
      user_id: user.id,
      video_source_url: videoUrl,
      topic,
      language: body.language ?? "zh",
      status: "pending",
    })
    .select()
    .single();
  if (jobErr) {
    return NextResponse.json({ error: jobErr.message }, { status: 500 });
  }

  const { data: session, error: sessErr } = await admin
    .from("job_sessions")
    .insert({ job_id: job.id, session_number: 1 })
    .select()
    .single();
  if (sessErr) {
    return NextResponse.json({ error: sessErr.message }, { status: 500 });
  }

  await admin.from("jobs").update({ current_session_id: session.id }).eq("id", job.id);

  return NextResponse.json({ job_id: job.id });
}
