import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { hasSession } from "../../../lib/auth";
import { get, put } from "@vercel/blob";
import { createWorker } from "tesseract.js";

export const runtime = "nodejs";
export const maxDuration = 120;
// Vercel Functions have a 4.5 MB request-body ceiling on the standard runtime.
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_TEXT = 120_000;
const TYPES: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "application/pdf": "pdf", "text/plain": "txt", "text/markdown": "md", "text/csv": "csv",
  "application/json": "json",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx"
};
function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "upload";
}
function blobOptions() {
  return { access: "private" as const, token: process.env.BLOB_READ_WRITE_TOKEN };
}
async function extractText(bytes: Buffer, mime: string): Promise<string> {
  if (mime.startsWith("text/") || mime === "application/json") {
    const text = bytes.toString("utf8");
    if (mime === "application/json") JSON.parse(text);
    return text.slice(0, MAX_TEXT);
  }
  if (mime.startsWith("image/")) {
    // /tmp is the only writable directory on Vercel.
    const ocr = (async () => {
      const worker = await createWorker(process.env.HUNTER_OCR_LANG || "eng", 1, { cachePath: "/tmp" });
      try {
        const result = await worker.recognize(bytes);
        return String(result.data.text || "").slice(0, MAX_TEXT);
      } finally {
        await worker.terminate();
      }
    })();
    // A worker that fails to start never settles, so the request needs its own limit.
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Reading text from the photo timed out.")), 60_000); });
    try { return await Promise.race([ocr, limit]); }
    finally { clearTimeout(timer); }
  }
  if (mime === "application/pdf") {
    // The package root runs a self-test when imported like this, so load the library file.
    const pdfParse = (await import("pdf-parse/lib/pdf-parse.js")).default;
    // The bundled PDF reader misreads Node Buffers that share memory, so give it its own copy.
    const result = await pdfParse(new Uint8Array(bytes) as Buffer, { max: 80 });
    return String(result.text || "").slice(0, MAX_TEXT);
  }
  if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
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
    if (!(file instanceof File) || !file.size) {
      return NextResponse.json({ error: "Choose a file first." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Files must be 4 MB or smaller on this upload route." }, { status: 413 });
    }
    if (!TYPES[file.type]) {
      return NextResponse.json({ error: "Supported: photos, PDF, DOCX, TXT, Markdown, CSV and JSON." }, { status: 415 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    // Reject obvious content-type spoofing before OCR or storage.
    if (file.type === "image/png" && bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      return NextResponse.json({ error: "The file content does not match PNG." }, { status: 415 });
    }
    if (file.type === "image/jpeg" && !(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
      return NextResponse.json({ error: "The file content does not match JPEG." }, { status: 415 });
    }
    if (file.type === "application/pdf" && bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return NextResponse.json({ error: "The file content does not match PDF." }, { status: 415 });
    }

    const hash = createHash("sha256").update(bytes).digest("hex");
    const pathname = `hunter-uploads/owner/${hash}/file`;
    const metadataPath = `hunter-uploads/owner/${hash}/metadata.json`;
    const filename = safeName(file.name);
    const createdAt = new Date().toISOString();

    // Persist the original before OCR/document parsing. A slow or failed
    // extractor must never turn a successful upload into a lost attachment.
    await put(pathname, new Blob([new Uint8Array(bytes)], { type: file.type }), {
      ...blobOptions(), addRandomSuffix: false, allowOverwrite: true
    });

    let extractedText = "";
    let extractionStatus: "complete" | "empty" | "failed" = "empty";
    let extractionError: string | null = null;
    try {
      extractedText = await extractText(bytes, file.type);
      extractionStatus = extractedText.trim() ? "complete" : "empty";
    } catch (error) {
      extractionStatus = "failed";
      extractionError = error instanceof Error ? error.message.slice(0, 300) : "Text extraction failed.";
      console.error("Hunter attachment extraction failed after durable upload:", error);
    }

    // Keep the file's searchable/processing metadata beside its immutable
    // content. The returned ID is stable (SHA-256) and can be referenced by
    // conversations, jobs, later extraction retries and retrieval tools.
    await put(metadataPath, JSON.stringify({
      owner: "owner", id: hash, filename, mimeType: file.type,
      size: file.size, sha256: hash, createdAt,
      extractionStatus, extractionError
    }), {
      ...blobOptions(), addRandomSuffix: false, allowOverwrite: true,
      contentType: "application/json"
    });

    return NextResponse.json({
      file: {
        id: hash, filename: file.name.slice(0, 160), mimeType: file.type,
        size: file.size, extractedText, extractionStatus, extractionError,
        stored: true, downloadUrl: `/api/files?id=${hash}`
      }
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Hunter file processing failed:", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Could not process file."
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[a-f0-9]{64}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid file identifier." }, { status: 400 });
  }
  try {
    const prefix = `hunter-uploads/owner/${id}`;
    const metadataBlob = await get(`${prefix}/metadata.json`, blobOptions());
    if (!metadataBlob || metadataBlob.statusCode !== 200) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }
    const metadata = JSON.parse(await new Response(metadataBlob.stream).text());
    // This application currently has one authenticated owner account.
    if (metadata.owner !== "owner" || metadata.id !== id) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }
    const stored = await get(`${prefix}/file`, blobOptions());
    if (!stored || stored.statusCode !== 200) {
      return NextResponse.json({ error: "File content not found." }, { status: 404 });
    }
    const filename = safeName(String(metadata.filename || "hunter-file"));
    return new Response(stored.stream, {
      headers: {
        "Content-Type": String(metadata.mimeType || stored.blob.contentType || "application/octet-stream"),
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(metadata.size || stored.blob.size),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store"
      }
    });
  } catch (error) {
    console.error("Hunter private file retrieval failed:", error);
    return NextResponse.json({ error: "Could not retrieve this file." }, { status: 503 });
  }
}
