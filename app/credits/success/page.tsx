"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { SiteHeader, SiteFooter } from "@/components/SiteHeader";

// UX only — the webhook is the single source of truth that credits the account.
// This page just polls the balance a few times so the update feels instant.
export default function CreditsSuccessPage() {
  const [balance, setBalance] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let tries = 0;
    async function poll() {
      try {
        const res = await fetch("/api/credits", { cache: "no-store" });
        if (res.ok) {
          const d = await res.json();
          if (active) setBalance(Number(d.balance));
        }
      } catch {
        // ignore — retry below
      }
      tries += 1;
      if (active && tries < 5) setTimeout(poll, 1500);
    }
    poll();
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <SiteHeader account />
      <main className="dashboard container-wide fade-in">
        <div className="mx-auto mt-16 max-w-md rounded-xl border border-border bg-card p-8 text-center">
          <CheckCircle2 className="mx-auto text-success" size={40} />
          <h1 className="mt-4 text-xl font-semibold text-foreground">Payment complete</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your credits are being added — this can take a few seconds.
          </p>
          <div className="mt-4 text-2xl font-semibold text-foreground">
            {balance === null ? (
              <Loader2 className="mx-auto animate-spin" size={20} />
            ) : (
              `${balance} credits`
            )}
          </div>
          <div className="mt-6 flex justify-center gap-4 text-sm">
            <Link href="/credits" className="text-primary hover:underline">
              Back to credits
            </Link>
            <Link href="/upload" className="text-primary hover:underline">
              Go to workspace
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
