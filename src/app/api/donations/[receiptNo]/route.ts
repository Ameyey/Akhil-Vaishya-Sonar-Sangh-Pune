import { NextRequest, NextResponse } from "next/server";
import { supabaseRest } from "@/lib/supabaseServer";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ receiptNo: string }> }
) {
  const { receiptNo } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const update: Record<string, unknown> = {};
  if (typeof body.name === "string") update.name = body.name;
  if (typeof body.phone === "string") update.phone = body.phone;
  if (typeof body.status === "string") update.status = body.status;
  if (typeof body.whatsappStatus === "string") update.whatsapp_status = body.whatsappStatus;
  if (typeof body.pdfGenerated === "boolean") update.pdf_generated = body.pdfGenerated;
  if (Array.isArray(body.audit)) update.audit = body.audit;

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "No updatable fields provided" }, { status: 400 });
  }

  const res = await supabaseRest(
    `donations?receipt_no=eq.${encodeURIComponent(receiptNo)}`,
    {
      method: "PATCH",
      body: JSON.stringify(update),
    }
  );

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ receiptNo: string }> }
) {
  const { receiptNo } = await context.params;
  const res = await supabaseRest(
    `donations?receipt_no=eq.${encodeURIComponent(receiptNo)}`,
    {
      method: "DELETE",
    }
  );

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status || 500 });
  }

  return NextResponse.json({ ok: true });
}
