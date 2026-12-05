import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader, SiteFooter } from "@/components/SiteHeader";
import { PageMeta } from "@/components/PageMeta";
import { UploadForm } from "@/components/UploadForm";

// Reads the cookie session + the user's jobs, so it must render per-request.
export const dynamic = "force-dynamic";

type Job = {
  id: string;
  created_at: string;
  video_source_url: string;
  status: string;
};

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diffMs / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function truncate(url: string, max = 50): string {
  return url.length > max ? url.slice(0, max) + "…" : url;
}

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-secondary text-muted-foreground",
  downloading: "bg-secondary text-muted-foreground",
  transcribe: "bg-accent text-foreground",
  done: "bg-success/15 text-success",
};

export default async function UploadPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/auth");
  }

  const { data } = await supabase
    .from("jobs")
    .select("id, created_at, video_source_url, status")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);
  const jobs = (data ?? []) as Job[];

  return (
    <>
      <PageMeta title="Upload | Video Speed Reader" noindex />
      <SiteHeader account />
      <main className="dashboard container-wide fade-in">
        <p className="eyebrow">YOUR WORKSPACE</p>
        <h1>Transcriptions</h1>

        {jobs.length === 0 ? (
          <p className="mt-6 rounded-xl border border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground">
            No transcriptions yet. Submit your first video below.
          </p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Created</th>
                  <th className="px-4 py-3 font-medium">URL</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Transcript</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} className="border-b border-border/60 last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {relativeTime(job.created_at)}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-foreground" title={job.video_source_url}>
                      {truncate(job.video_source_url)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          STATUS_BADGE[job.status] ?? "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {job.status === "done" ? (
                        <a
                          href={`/api/jobs/${job.id}/transcript`}
                          download={`transcript-${job.id.slice(0, 8)}.txt`}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <Download size={14} />
                          .txt
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <UploadForm />
      </main>
      <SiteFooter />
    </>
  );
}
