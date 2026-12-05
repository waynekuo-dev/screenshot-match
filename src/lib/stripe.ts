import Stripe from "stripe";

// Lazily instantiated so importing this module never throws at build time
// (Next.js evaluates route modules during page-data collection, when env vars
// may be absent). apiVersion is left to the SDK's pinned default (stripe@22.x)
// so the TS literal type always matches the installed SDK.
let _stripe: Stripe | null = null;

export function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      throw new Error("STRIPE_SECRET_KEY is required");
    }
    _stripe = new Stripe(key);
  }
  return _stripe;
}
