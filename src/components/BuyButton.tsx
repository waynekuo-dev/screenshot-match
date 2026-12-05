"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function BuyButton({ productId, label }: { productId: string; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function buy() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: productId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        setError(data.error || `Checkout failed (${res.status})`);
        setBusy(false);
        return;
      }
      window.location.href = data.url; // redirect to checkout.stripe.com
    } catch {
      setError("Unable to connect. Please try again.");
      setBusy(false);
    }
  }

  return (
    <>
      <Button className="w-full" onClick={buy} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" size={16} /> : null}
        {busy ? "Redirecting…" : label}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
