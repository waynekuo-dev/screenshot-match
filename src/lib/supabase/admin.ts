import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createSupabaseFetch } from "./fetch";

// Server-only admin client using the Supabase SECRET key. It bypasses RLS, so:
//   - NEVER import this into a Client Component or anything shipped to the browser.
//   - Always re-impose per-user ownership (e.g. .eq("user_id", user.id)) in queries.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY (server env).");
  }
  return createClient<Database>(url, secret, {
    global: { fetch: createSupabaseFetch(secret) },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
