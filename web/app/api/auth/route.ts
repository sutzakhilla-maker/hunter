import { NextRequest, NextResponse } from "next/server";
import { authState, beginSetup, finishSetup, loginWithTotp, endSession, revokeAuthenticator, hasSession } from "../../../lib/auth";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
function passwordMatches(value: unknown) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD || "";
  if (typeof value !== "string" || !expected) return false;
  const a = Buffer.from(value), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return !origin || new URL(origin).host === req.headers.get("host");
}
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  try {
    const body = await req.json();
    if (body.action === "start") {
      if (!passwordMatches(body.password)) return NextResponse.json({ error: "Incorrect workspace password." }, { status: 401 });
      const state = await authState();
      if (state.configured) return NextResponse.json({ stage: "totp" });
      const setup = await beginSetup();
      return NextResponse.json({ stage: "setup", secret: setup.secret, uri: setup.uri });
    }
    if (body.action === "verify-setup") {
      if (typeof body.code !== "string") return NextResponse.json({ error: "Enter the 6-digit code." }, { status: 400 });
      await finishSetup(body.code);
      return NextResponse.json({ authenticated: true });
    }
    if (body.action === "verify-login") {
      if (typeof body.code !== "string") return NextResponse.json({ error: "Enter the 6-digit code." }, { status: 400 });
      await loginWithTotp(body.code);
      return NextResponse.json({ authenticated: true });
    }
    if (body.action === "logout") {
      await endSession();
      return NextResponse.json({ authenticated: false });
    }
    if (body.action === "revoke-authenticator") {
      await revokeAuthenticator();
      return NextResponse.json({ authenticated: false, revoked: true });
    }
    return NextResponse.json({ error: "Unknown authentication action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Authentication failed." }, { status: 400 });
  }
}

export async function GET() { return NextResponse.json({ authenticated: await hasSession() }); }
