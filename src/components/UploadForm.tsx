"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function UploadForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("zh");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needCredits, setNeedCredits] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNeedCredits(false);
    setBusy(true);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ video_source_url: url, topic: topic || null, language }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 402) setNeedCredits(true);
        setError(data.error || `Request failed (${res.status})`);
        return;
      }
      setUrl("");
      setTopic("");
      router.refresh();
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 max-w-xl rounded-xl border border-border bg-card p-6">
      <h2 className="text-lg font-semibold text-foreground">New transcription</h2>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="video-url">Video URL</label>
          <Input
            id="video-url"
            type="url"
            required
            placeholder="Direct mp4 / mp3 URL (e.g. CloudFront, Vimeo, Internet Archive)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="topic">Topic (optional)</label>
          <Input
            id="topic"
            type="text"
            placeholder="e.g. Tech podcast — useful context for the model"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="language">Language</label>
          <select
            id="language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none"
          >
            <option value="zh">中文 (zh)</option>
            <option value="en">English (en)</option>
            <option value="ja">日本語 (ja)</option>
          </select>
        </div>
        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
            {needCredits && (
              <>
                {" "}
                <Link href="/credits" className="font-medium underline">
                  Buy credits
                </Link>
              </>
            )}
          </p>
        )}
        <Button className="submit" type="submit" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {busy ? "Submitting…" : "Transcribe"}
          {!busy && <ArrowRight />}
        </Button>
      </form>
      <p className="mt-4 text-xs text-muted-foreground">
        Use a direct media URL (mp4 / mp3) — e.g. a file hosted on CloudFront, S3, Vimeo, or the
        Internet Archive.
      </p>
    </section>
  );
}
