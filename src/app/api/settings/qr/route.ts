import { NextRequest, NextResponse } from "next/server";
import { supabaseRest } from "@/lib/supabaseServer";

interface SettingRow {
  key: string;
  value: string;
}

export async function GET() {
  const res = await supabaseRest<SettingRow[]>(
    "portal_settings?select=key,value&key=eq.qr&limit=1"
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }
  const qr = res.data && res.data.length > 0 ? res.data[0].value : null;
  return NextResponse.json({ qr });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const qr = typeof body.qr === "string" ? body.qr : "";
  if (!qr) {
    return NextResponse.json({ error: "qr string is required" }, { status: 400 });
  }

  const res = await supabaseRest("portal_settings", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      key: "qr",
      value: qr,
      updated_at: new Date().toISOString(),
    }),
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }

  return NextResponse.json({ ok: true });
}
