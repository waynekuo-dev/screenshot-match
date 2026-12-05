import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const LANG_NAME: Record<string, string> = { zh: "Traditional Chinese", en: "English", ja: "Japanese" };

// POST /api/jobs/[id]/summary — return the cached summary, or generate one with
// OpenAI (ChatGPT) and cache it in job_sessions.summary_content.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // 1. Auth + ownership (secret key bypasses RLS, so re-impose user_id).
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: job } = await admin
    .from("jobs")
    .select("id, user_id, status, language, current_session_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!job) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (job.status !== "done" || !job.current_session_id) {
    return NextResponse.json({ error: "not ready" }, { status: 409 });
  }

  const { data: session } = await admin
    .from("job_sessions")
    .select("subtitle_txt_content, summary_content")
    .eq("id", job.current_session_id)
    .single();

  // 2. Cached — return it for free.
  if (session?.summary_content) {
    return NextResponse.json({ summary: safeParse(session.summary_content), cached: true });
  }

  const transcript = session?.subtitle_txt_content;
  if (!transcript) {
    return NextResponse.json({ error: "transcript missing" }, { status: 409 });
  }

  // 3. Generate with OpenAI chat completions.
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "server missing OPENAI_API_KEY" }, { status: 500 });
  }
  const langName = LANG_NAME[job.language] ?? "the same language as the transcript";

  let summaryObj: { tldr: string; takeaways: string[] };
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.3,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              `You summarize video transcripts. Reply in ${langName}. ` +
              `Return a JSON object with exactly these keys: ` +
              `"tldr" (one concise sentence) and "takeaways" (an array of 3-6 short bullet strings).`,
          },
          { role: "user", content: transcript.slice(0, 20000) },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        { error: `OpenAI error (${res.status})`, detail: errText.slice(0, 200) },
        { status: 502 },
      );
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content ?? "{}";
    const parsed = safeParse(content);
    summaryObj = {
      tldr: typeof parsed?.tldr === "string" ? parsed.tldr : "",
      takeaways: Array.isArray(parsed?.takeaways) ? parsed.takeaways.filter((t: unknown) => typeof t === "string") : [],
    };
    if (!summaryObj.tldr && summaryObj.takeaways.length === 0) {
      return NextResponse.json({ error: "empty summary" }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: "summary generation failed" }, { status: 502 });
  }

  // 4. Cache it.
  await admin
    .from("job_sessions")
    .update({ summary_content: JSON.stringify(summaryObj) })
    .eq("id", job.current_session_id);

  return NextResponse.json({ summary: summaryObj, cached: false });
}

function safeParse(s: string): { tldr?: string; takeaways?: string[] } {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}
