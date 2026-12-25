import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";

export const runtime = "nodejs";

async function db(path: string, method = "GET", body?: unknown) {
  const base = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Codespace access storage is not configured.");
  const r = await fetch(`${base.replace(/\/$/, "")}/rest/v1/${path}`, {
    method, cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`Access control request failed (${r.status}). Apply the Codespace access migration.`);
  return r.json();
}
function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return !origin || new URL(origin).host === req.headers.get("host");
}
export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    const rows = await db("hunter_codespace_access?id=eq.1&select=mode");
    return NextResponse.json({ mode: rows[0]?.mode || "denied" }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Access lookup failed." }, { status: 503 }); }
}
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  try {
    const { action, jobId } = await req.json();
    if (!["allow-once","allow-always","decline","revoke"].includes(action)) return NextResponse.json({ error: "Invalid access action." }, { status: 400 });
    if (action === "revoke") {
      await db("hunter_codespace_access?id=eq.1", "PATCH", { mode: "denied", updated_at: new Date().toISOString() });
      return NextResponse.json({ ok: true, mode: "denied" });
    }
    if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId)) return NextResponse.json({ error: "A valid pending job is required." }, { status: 400 });
    if (action === "allow-always") {
      await db("hunter_codespace_access?id=eq.1", "PATCH", { mode: "always", updated_at: new Date().toISOString() });
      const rows = await db(`hunter_jobs?id=eq.${encodeURIComponent(jobId)}&status=eq.awaiting_approval`, "PATCH", { status: "queued", access_grant_type: "always" });
      if (!rows.length) return NextResponse.json({ error: "This approval request is no longer pending." }, { status: 409 });
      return NextResponse.json({ ok: true, mode: "always" });
    }
    const grant = action === "allow-once" ? "once" : "none";
    const status = action === "allow-once" ? "queued" : "rejected";
    const rows = await db(`hunter_jobs?id=eq.${encodeURIComponent(jobId)}&status=eq.awaiting_approval`, "PATCH", { status, access_grant_type: grant });
    if (!rows.length) return NextResponse.json({ error: "This approval request is no longer pending." }, { status: 409 });
    return NextResponse.json({ ok: true, mode: action === "allow-once" ? "once" : "denied" });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Access action failed." }, { status: 500 }); }
}
