import { NextRequest, NextResponse } from "next/server";
import { supabaseRest } from "@/lib/supabaseServer";

interface DonationRow {
  receipt_no: string;
  name: string;
  phone: string;
  category: string;
  amount: number;
  utr: string;
  status: string;
  created_at: string;
  ist_time: string;
  whatsapp_status: string;
  pdf_generated: boolean;
  created_by: string;
  audit: unknown[];
}

function toClientRecord(row: DonationRow) {
  return {
    receiptNo: row.receipt_no,
    name: row.name,
    phone: row.phone,
    category: row.category,
    amount: Number(row.amount) || 0,
    utr: row.utr,
    status: row.status,
    createdAt: row.created_at,
    istTime: row.ist_time,
    whatsappStatus: row.whatsapp_status,
    pdfGenerated: Boolean(row.pdf_generated),
    createdBy: row.created_by,
    audit: Array.isArray(row.audit) ? row.audit : [],
  };
}

export async function GET() {
  const res = await supabaseRest<DonationRow[]>(
    "donations?select=*&order=created_at.desc&limit=500"
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }
  const records = (res.data || []).map(toClientRecord);
  return NextResponse.json({ records });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const utr = String(body.utr || "").trim();
  const receiptNo = String(body.receiptNo || "").trim();
  if (!receiptNo || !utr) {
    return NextResponse.json({ error: "receiptNo and utr are required" }, { status: 400 });
  }

  // Check for duplicate active UTR
  const dup = await supabaseRest<DonationRow[]>(
    `donations?select=receipt_no,name,status&utr=eq.${encodeURIComponent(utr)}&status=neq.${encodeURIComponent("रद्द")}&limit=1`
  );
  if (dup.ok && dup.data && dup.data.length > 0) {
    return NextResponse.json(
      {
        error: "Duplicate UTR",
        duplicate: { receiptNo: dup.data[0].receipt_no, name: dup.data[0].name },
      },
      { status: 409 }
    );
  }

  const payload = {
    receipt_no: receiptNo,
    name: String(body.name || ""),
    phone: String(body.phone || ""),
    category: String(body.category || ""),
    amount: Number(body.amount) || 0,
    utr,
    status: String(body.status || "Online"),
    created_at: String(body.createdAt || new Date().toISOString()),
    ist_time: String(body.istTime || ""),
    whatsapp_status: String(body.whatsappStatus || "प्रलंबित"),
    pdf_generated: Boolean(body.pdfGenerated),
    created_by: String(body.createdBy || "guest"),
    audit: Array.isArray(body.audit) ? body.audit : [],
  };

  const insertRes = await supabaseRest<DonationRow[]>("donations", {
    method: "POST",
    body: JSON.stringify(payload),
  });

  if (!insertRes.ok || !insertRes.data || !insertRes.data.length) {
    return NextResponse.json({ error: insertRes.error || "Insert failed" }, { status: insertRes.status || 500 });
  }

  return NextResponse.json({ record: toClientRecord(insertRes.data[0]) }, { status: 201 });
}
