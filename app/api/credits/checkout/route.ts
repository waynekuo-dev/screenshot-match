import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/stripe";

// POST /api/credits/checkout — create a Stripe Checkout Session for a credit tier.
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const productId = typeof body.product_id === "string" ? body.product_id : "";
  if (!productId) {
    return NextResponse.json({ error: "product_id required" }, { status: 400 });
  }

  // Look up the tier (RLS lets authenticated users read active products).
  const { data: product } = await supabase
    .from("credit_products")
    .select("id, credits, stripe_price_id, active")
    .eq("id", productId)
    .eq("active", true)
    .maybeSingle();
  if (!product || !product.stripe_price_id) {
    return NextResponse.json({ error: "product unavailable" }, { status: 400 });
  }

  // Origin header works on the Vercel URL today and the custom domain in M3,
  // with no code change when the domain moves.
  const origin = req.headers.get("origin") || new URL(req.url).origin;

  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    payment_method_types: ["card"],
    line_items: [{ price: product.stripe_price_id, quantity: 1 }],
    success_url: `${origin}/credits/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/credits`,
    client_reference_id: user.id,
    metadata: {
      user_id: user.id,
      product_id: product.id,
      credits: String(product.credits),
    },
  });

  return NextResponse.json({ url: session.url });
}
