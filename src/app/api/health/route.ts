import { NextResponse } from "next/server";
import { getSupabaseConfig, supabaseRest } from "@/lib/supabaseServer";

export async function GET() {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return NextResponse.json(
      { ok: false, configured: false, error: "Missing SUPABASE_URL or SUPABASE_SECRET_KEY" },
      { status: 500 }
    );
  }

  const check = await supabaseRest("donations?select=receipt_no&limit=1");
  if (!check.ok) {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        tablesReady: false,
        error: check.error,
      },
      { status: 503 }
    );
  }

  return NextResponse.json({ ok: true, configured: true, tablesReady: true });
}
