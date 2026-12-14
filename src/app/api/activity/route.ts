import { NextRequest, NextResponse } from "next/server";
import { supabaseRest } from "@/lib/supabaseServer";

interface ActivityRow {
  time: string;
  user_label: string;
  action: string;
  receipt_no: string;
  details: string;
}

export async function GET() {
  const res = await supabaseRest<ActivityRow[]>(
    "activity_logs?select=time,user_label,action,receipt_no,details&order=created_at.desc&limit=200"
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }

  const logs = (res.data || []).map((row) => ({
    time: row.time,
    user: row.user_label,
    action: row.action,
    receiptNo: row.receipt_no,
    details: row.details,
  }));

  return NextResponse.json({ logs });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const res = await supabaseRest("activity_logs", {
    method: "POST",
    body: JSON.stringify({
      time: String(body.time || ""),
      user_label: String(body.user || "guest"),
      action: String(body.action || ""),
      receipt_no: String(body.receiptNo || "-"),
      details: String(body.details || ""),
    }),
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
