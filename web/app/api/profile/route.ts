import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";

export const runtime = "nodejs";

function config() {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Profile storage is not configured.");
  return { base: base.replace(/\/$/, ""), key };
}
async function db(path: string, method = "GET", body?: unknown) {
  const { base, key } = config();
  const response = await fetch(`${base}/rest/v1/${path}`, {
    method, cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Profile database request failed (${response.status}).`);
  return response.status === 204 ? [] : response.json();
}
async function signedAvatar(path: string | null) {
  if (!path) return "";
  const { base, key } = config();
  const response = await fetch(`${base}/storage/v1/object/sign/hunter-chat-profiles/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 86400 })
  });
  if (!response.ok) throw new Error("Could not create a private profile-photo link.");
  const data = await response.json();
  const url = data.signedURL || data.signedUrl;
  return typeof url === "string" ? (url.startsWith("http") ? url : base + "/storage/v1" + url) : "";
}
async function removeObject(path: string | null) {
  if (!path) return;
  const { base, key } = config();
  await fetch(`${base}/storage/v1/object/hunter-chat-profiles`, {
    method: "DELETE", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [path] })
  });
}

export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const rows = await db("hunter_chat_profiles?id=eq.1&select=display_name,avatar_path");
    const row = rows[0] || { display_name: "YOU", avatar_path: null };
    return NextResponse.json({ name: row.display_name, image: await signedAvatar(row.avatar_path) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load profile." }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  let oldPath: string | null = null;
  try {
    const form = await req.formData();
    const name = String(form.get("name") || "YOU").trim().slice(0, 32) || "YOU";
    const rows = await db("hunter_chat_profiles?id=eq.1&select=avatar_path");
    oldPath = rows[0]?.avatar_path || null;
    const removeAvatar = form.get("removeAvatar") === "true";
    const avatar = form.get("avatar");
    let avatarPath = removeAvatar ? null : oldPath;
    if (avatar instanceof File && avatar.size > 0) {
      if (avatar.size > 2 * 1024 * 1024) return NextResponse.json({ error: "Profile photo must be 2 MB or smaller." }, { status: 413 });
      const types: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      const ext = types[avatar.type];
      if (!ext) return NextResponse.json({ error: "Use a JPG, PNG or WebP image." }, { status: 415 });
      const bytes = Buffer.from(await avatar.arrayBuffer());
      const signatureOk = avatar.type === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8
        : avatar.type === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
        : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
      if (!signatureOk) return NextResponse.json({ error: "The uploaded file is not a valid image." }, { status: 415 });
      const { base, key } = config();
      avatarPath = `owner/avatar-${Date.now()}.${ext}`;
      const upload = await fetch(`${base}/storage/v1/object/hunter-chat-profiles/${avatarPath}`, {
        method: "POST", cache: "no-store",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": avatar.type, "x-upsert": "false" },
        body: bytes
      });
      if (!upload.ok) throw new Error(`Profile photo upload failed (${upload.status}).`);
    }
    await db("hunter_chat_profiles?id=eq.1", "PATCH", { display_name: name, avatar_path: avatarPath, updated_at: new Date().toISOString() });
    if (oldPath && oldPath !== avatarPath) await removeObject(oldPath);
    return NextResponse.json({ name, image: await signedAvatar(avatarPath) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not save profile." }, { status: 503 });
  }
}
