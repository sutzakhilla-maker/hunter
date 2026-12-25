import { NextRequest, NextResponse } from "next/server";
export const runtime = "nodejs";

async function rest(path: string, method: string, body?: unknown, prefer = "return=representation") {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service configuration is missing.");
  const r = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${path}`, {
    method, cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: prefer },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`Approval update failed (${r.status}). Apply the Codespace approval migration first.`);
  return r.json();
}

export async function POST(req: NextRequest) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD;
  if (!expected || req.headers.get("x-hunter-password") !== expected)
    return NextResponse.json({ error: "Workspace authentication failed." }, { status: 401 });
  try {
    const { jobId, decision } = await req.json();
    if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId) ||
        !["once", "always", "decline"].includes(decision))
      return NextResponse.json({ error: "Invalid approval decision." }, { status: 400 });

    if (decision === "decline") {
      const rows = await rest(`hunter_jobs?id=eq.${jobId}&status=eq.awaiting_approval`, "PATCH",
        { status: "rejected", approval_decided_at: new Date().toISOString() });
      if (!rows.length) return NextResponse.json({ error: "This request is no longer awaiting approval." }, { status: 409 });
      return NextResponse.json({ ok: true, message: "Request declined. No Codespace operation was started." });
    }

    if (decision === "always") {
      await rest("hunter_access_grants?on_conflict=id", "POST",
        { id: true, enabled: true, granted_at: new Date().toISOString(), revoked_at: null },
        "resolution=merge-duplicates,return=representation");
    }
    const rows = await rest(`hunter_jobs?id=eq.${jobId}&status=eq.awaiting_approval`, "PATCH",
      { status: "queued", approval_mode: decision, approval_decided_at: new Date().toISOString() });
    if (!rows.length) return NextResponse.json({ error: "This request is no longer awaiting approval." }, { status: 409 });
    return NextResponse.json({ ok: true, message: decision === "once"
      ? "Approved once. This exact job may now run."
      : "Persistent Codespace access enabled until you revoke it in Settings." });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Approval failed." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD;
  if (!expected || req.headers.get("x-hunter-password") !== expected)
    return NextResponse.json({ error: "Workspace authentication failed." }, { status: 401 });
  try {
    await rest("hunter_access_grants?id=eq.true", "PATCH",
      { enabled: false, revoked_at: new Date().toISOString() });
    return NextResponse.json({ ok: true, message: "Persistent Codespace access revoked." });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Revocation failed." }, { status: 500 });
  }
}
