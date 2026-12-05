import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SiteHeader, SiteFooter } from "@/components/SiteHeader";
import { PageMeta } from "@/components/PageMeta";
import { BuyButton } from "@/components/BuyButton";

// Reads the cookie session + live balance, so it must render per-request.
export const dynamic = "force-dynamic";

const TX_STYLE: Record<string, string> = {
  purchase: "text-success",
  signup_bonus: "text-primary",
  deduction: "text-muted-foreground",
  admin_grant: "text-foreground",
};

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

export default async function CreditsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/auth");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("credits_balance")
    .eq("id", user.id)
    .maybeSingle();
  const balance = Number(profile?.credits_balance ?? 0);

  const { data: products } = await supabase
    .from("credit_products")
    .select("id, name, credits, price_usd, stripe_price_id")
    .eq("active", true)
    .order("price_usd");
  const tiers = products ?? [];

  const { data: transactions } = await supabase
    .from("credit_transactions")
    .select("id, amount, type, description, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(50);

  // Baseline = the most expensive $/credit tier; others earn a discount badge.
  const baseUsdPerCredit = tiers.length
    ? Math.max(...tiers.map((t) => Number(t.price_usd) / Number(t.credits)))
    : 1;

  return (
    <>
      <PageMeta title="Credits | Video Speed Reader" noindex />
      <SiteHeader account />
      <main className="dashboard container-wide fade-in">
        <p className="eyebrow">BILLING</p>
        <h1>Credits</h1>

        <div className="mt-6 rounded-xl border border-border bg-card px-6 py-5">
          <p className="text-sm text-muted-foreground">Current balance</p>
          <p className="mt-1 text-3xl font-semibold text-foreground">
            {balance}
            <span className="ml-2 text-base font-normal text-muted-foreground">credits</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">1 credit = 1 minute of video.</p>
        </div>

        <h2 className="mt-8 text-lg font-semibold text-foreground">Buy more</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {tiers.map((t) => {
            const credits = Number(t.credits);
            const perCredit = Number(t.price_usd) / credits;
            const bonusPct = Math.round((1 - perCredit / baseUsdPerCredit) * 100);
            return (
              <div key={t.id} className="flex flex-col rounded-xl border border-border bg-card p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-foreground">{t.name}</h3>
                  {bonusPct > 0 && (
                    <span className="rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium text-success">
                      +{bonusPct}%
                    </span>
                  )}
                </div>
                <p className="mt-2 text-2xl font-semibold text-foreground">
                  {money(Number(t.price_usd))}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {credits} credits · {money(perCredit)}/credit
                </p>
                <div className="mt-auto pt-4">
                  <BuyButton productId={t.id} label={`Buy ${credits} credits`} />
                </div>
              </div>
            );
          })}
        </div>

        <h2 className="mt-10 text-lg font-semibold text-foreground">History</h2>
        {!transactions || transactions.length === 0 ? (
          <p className="mt-3 rounded-xl border border-border bg-card px-5 py-6 text-center text-sm text-muted-foreground">
            No transactions yet.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">When</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id} className="border-b border-border/60 last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {new Date(tx.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-foreground">{tx.type}</td>
                    <td className="px-4 py-3 text-muted-foreground">{tx.description}</td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 text-right font-medium ${
                        TX_STYLE[tx.type] ?? "text-foreground"
                      }`}
                    >
                      {Number(tx.amount) > 0 ? `+${Number(tx.amount)}` : Number(tx.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
