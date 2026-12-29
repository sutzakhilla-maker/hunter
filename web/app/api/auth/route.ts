import { NextRequest, NextResponse } from "next/server";
import {
  authState, beginSetup, finishSetup, loginWithTotp, loginWithRecoveryCode,
  endSession, hasSession, checkPasswordAttempt, passwordAttemptFingerprint,
  consumeRecoveryCode, isTrustedDevice, trustCurrentDevice, createRecoveryCodes,
  establishSession, resetAuthenticatorForSetup
} from "../../../lib/auth";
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
function fingerprint(req: NextRequest) {
  const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    || req.headers.get("x-real-ip") || "unknown";
  return passwordAttemptFingerprint(ip);
}
/** Returns an error response unless the workspace password is right and the caller is not locked out. */
async function requirePassword(req: NextRequest, password: unknown) {
  const fp = fingerprint(req);
  // Counted before comparing, so parallel guesses cannot all slip in under the limit.
  if (!(await checkPasswordAttempt(fp, false))) {
    return NextResponse.json({ error: "Too many password attempts. Try again in 15 minutes." }, { status: 429 });
  }
  if (!passwordMatches(password)) return NextResponse.json({ error: "Incorrect workspace password." }, { status: 401 });
  await checkPasswordAttempt(fp, true);
  return null;
}
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  try {
    const body = await req.json();
    if (["start", "reset-setup", "verify-setup", "verify-login"].includes(body.action)) {
      const refused = await requirePassword(req, body.password);
      if (refused) return refused;
    }
    if (body.action === "start") {
      const state = await authState();
      if (state.configured && await isTrustedDevice()) {
        await establishSession();
        await trustCurrentDevice(req.headers.get("user-agent") || "Trusted browser");
        return NextResponse.json({ authenticated: true, trustedDevice: true });
      }
      if (state.configured) return NextResponse.json({ stage: "totp" });
      const setup = await beginSetup();
      return NextResponse.json({ stage: "setup", secret: setup.secret, uri: setup.uri });
    }
    if (body.action === "reset-setup") {
      // Replacing the authenticator needs a second factor, not just the password.
      if (typeof body.recoveryCode !== "string" || !(await consumeRecoveryCode(body.recoveryCode))) {
        return NextResponse.json({ error: "A valid unused recovery code is required." }, { status: 401 });
      }
      await resetAuthenticatorForSetup();
      const setup = await beginSetup();
      return NextResponse.json({ stage: "setup", secret: setup.secret, uri: setup.uri });
    }
    if (body.action === "verify-setup") {
      if (typeof body.code !== "string") return NextResponse.json({ error: "Enter the 6-digit code." }, { status: 400 });
      await finishSetup(body.code);
      const recoveryCodes = await createRecoveryCodes();
      await trustCurrentDevice(req.headers.get("user-agent") || "Trusted browser");
      return NextResponse.json({ authenticated: true, recoveryCodes });
    }
    if (body.action === "verify-login") {
      if (typeof body.recoveryCode === "string") {
        await loginWithRecoveryCode(body.recoveryCode);
      } else {
        if (typeof body.code !== "string") return NextResponse.json({ error: "Enter the 6-digit code." }, { status: 400 });
        await loginWithTotp(body.code);
      }
      await trustCurrentDevice(req.headers.get("user-agent") || "Trusted browser");
      return NextResponse.json({ authenticated: true });
    }
    if (body.action === "logout") {
      await endSession();
      return NextResponse.json({ authenticated: false });
    }
    return NextResponse.json({ error: "Unknown authentication action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Authentication failed." }, { status: 400 });
  }
}
export async function GET() {
  return NextResponse.json({ authenticated: await hasSession() }, { headers: { "Cache-Control": "no-store" } });
}
