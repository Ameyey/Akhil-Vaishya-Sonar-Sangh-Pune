import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const FOLDER_NAME = "अखिल वैश्य सोनार संघ पुणे";

function resolveDesktopDir(): string {
  const home = os.homedir();
  const oneDriveDesktop = path.join(home, "OneDrive", "Desktop");
  if (fs.existsSync(oneDriveDesktop)) {
    return oneDriveDesktop;
  }
  return path.join(home, "Desktop");
}

export async function POST(req: NextRequest) {
  let body: { fileName?: unknown; pdfBase64?: unknown };
  try {
    body = (await req.json()) as { fileName?: unknown; pdfBase64?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const rawName = String(body.fileName || "AVSSP-Receipt.pdf");
  const safeName = path.basename(rawName).replace(/[^A-Za-z0-9._-]/g, "") || "AVSSP-Receipt.pdf";
  const pdfBase64 = String(body.pdfBase64 || "");
  if (!pdfBase64) {
    return NextResponse.json({ error: "pdfBase64 is required" }, { status: 400 });
  }

  const targetDir = path.join(resolveDesktopDir(), FOLDER_NAME);
  await fsp.mkdir(targetDir, { recursive: true });

  const targetPath = path.join(targetDir, safeName);
  const buffer = Buffer.from(pdfBase64, "base64");
  await fsp.writeFile(targetPath, buffer);

  return NextResponse.json({ ok: true, path: targetPath });
}
