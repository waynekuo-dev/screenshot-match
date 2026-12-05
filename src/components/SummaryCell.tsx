"use client";

import { useState } from "react";
import { FileText, Loader2, Sparkles, X } from "lucide-react";

type Summary = { tldr: string; takeaways: string[] };

export function SummaryCell({
  jobId,
  status,
  hasSummary,
}: {
  jobId: string;
  status: string;
  hasSummary: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (status !== "done") {
    return <span className="text-muted-foreground">—</span>;
  }

  async function handleClick() {
    setError("");
    if (data) {
      setOpen(true);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/summary`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || `Failed (${res.status})`);
        return;
      }
      setData(body.summary as Summary);
      setOpen(true);
    } catch {
      setError("Unable to connect.");
    } finally {
      setLoading(false);
    }
  }

  const ready = hasSummary || !!data;
  const Icon = ready ? FileText : Sparkles;

  return (
    <>
      <button
        onClick={handleClick}
        disabled={loading}
        className="inline-flex items-center gap-1 text-primary hover:underline disabled:opacity-60"
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} />}
        {loading ? "Summarizing…" : ready ? "View" : "Summarize"}
      </button>
      {error && <span className="ml-2 text-xs text-destructive">{error}</span>}

      {open && data && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-semibold text-foreground">Summary</h2>
              <button
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Cached after first generation — open again any time at no cost.
            </p>
            {data.tldr && (
              <p className="mt-4 text-sm leading-6 text-foreground">
                <span className="font-semibold">TL;DR:</span> {data.tldr}
              </p>
            )}
            {data.takeaways?.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-foreground">Key takeaways</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
                  {data.takeaways.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
