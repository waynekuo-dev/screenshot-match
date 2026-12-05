import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// GET /api/credits — the signed-in user's current balance (header badge + success page).
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data } = await supabase
    .from("profiles")
    .select("credits_balance")
    .eq("id", user.id)
    .maybeSingle();
  return NextResponse.json({ balance: Number(data?.credits_balance ?? 0) });
}
