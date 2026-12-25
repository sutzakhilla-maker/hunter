import { NextRequest, NextResponse } from "next/server";
import { hasSession, listTrustedDevices, revokeTrustedDevice } from "../../../lib/auth";

export const runtime = "nodejs";
function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return !origin || new URL(origin).host === req.headers.get("host");
}
export async function GET() {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  try {
    return NextResponse.json({ devices: await listTrustedDevices() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not load trusted devices." }, { status: 503 });
  }
}
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  try {
    const body = await req.json();
    if (typeof body.id !== "string") return NextResponse.json({ error: "Device id is required." }, { status: 400 });
    const currentDevice = await revokeTrustedDevice(body.id);
    return NextResponse.json({ ok: true, currentDevice });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not revoke device." }, { status: 400 });
  }
}
