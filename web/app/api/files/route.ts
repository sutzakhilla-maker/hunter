import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";
import { put } from "@vercel/blob";
import { createWorker } from "tesseract.js";

export const runtime = "nodejs";
export const maxDuration = 120;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_TEXT = 120_000;
const TYPES: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "application/pdf": "pdf", "text/plain": "txt", "text/markdown": "md", "text/csv": "csv",
  "application/json": "json",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx"
};
function safeName(name: string) { return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "upload"; }
async function extractText(bytes: Buffer, mime: string): Promise<string> {
  if (mime.startsWith("text/") || mime === "application/json") return bytes.toString("utf8").slice(0, MAX_TEXT);
  if (mime.startsWith("image/")) {
    const worker = await createWorker(process.env.HUNTER_OCR_LANG || "eng");
    try { const result = await worker.recognize(bytes); return String(result.data.text || "").slice(0, MAX_TEXT); }
    finally { await worker.terminate(); }
  }
  if (mime === "application/pdf") {
    const pdfParse = (await import("pdf-parse")).default;
    const result = await pdfParse(bytes, { max: 80 });
    return String(result.text || "").slice(0, MAX_TEXT);
  }
  if (mime.endsWith("wordprocessingml.document")) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer: bytes });
    return String(result.value || "").slice(0, MAX_TEXT);
  }
  return "";
}
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a file first." }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "Files must be 10 MB or smaller." }, { status: 413 });
    if (!TYPES[file.type]) return NextResponse.json({ error: "Supported: photos, PDF, DOCX, TXT, Markdown, CSV and JSON." }, { status: 415 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Buffer.from(digest).toString("hex");
    const pathname = `hunter-uploads/${hash}/${safeName(file.name)}`;
    const stored = await put(pathname, new Blob([new Uint8Array(bytes)], { type: file.type }), {
      access: "private", addRandomSuffix: true, token: process.env.BLOB_READ_WRITE_TOKEN
    });
    const extractedText = await extractText(bytes, file.type);
    return NextResponse.json({ file: { id: hash, filename: file.name.slice(0, 160),
      mimeType: file.type, size: file.size, extractedText, stored: !!stored.url } },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Hunter file processing failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not process file." }, { status: 503 });
  }
}
