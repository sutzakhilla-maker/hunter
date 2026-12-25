import { NextRequest, NextResponse } from "next/server";
import {
  authState, beginSetup, finishSetup, loginWithTotp, loginWithRecoveryCode,
  endSession, hasSession, checkPasswordAttempt, passwordAttemptFingerprint,
  isPasswordAttemptAllowed, isTrustedDevice, trustCurrentDevice, createRecoveryCodes,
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
  return passwordAttemptFingerprint(ip, req.headers.get("user-agent") || "");
}
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
  try {
    const body = await req.json();
    if (body.action === "start") {
      const fp = fingerprint(req);
      if (!(await isPasswordAttemptAllowed(fp))) {
        return NextResponse.json({ error: "Too many password attempts. Try again in 15 minutes." }, { status: 429 });
      }
      if (!passwordMatches(body.password)) {
        const allowed = await checkPasswordAttempt(fp, false);
        return NextResponse.json(
          { error: allowed ? "Incorrect workspace password." : "Too many password attempts. Try again in 15 minutes." },
          { status: allowed ? 401 : 429 }
        );
      }
      await checkPasswordAttempt(fp, true);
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
      const fp = fingerprint(req);
      if (!(await isPasswordAttemptAllowed(fp))) {
        return NextResponse.json({ error: "Too many password attempts. Try again in 15 minutes." }, { status: 429 });
      }
      if (!passwordMatches(body.password)) {
        const allowed = await checkPasswordAttempt(fp, false);
        return NextResponse.json(
          { error: allowed ? "Incorrect workspace password." : "Too many password attempts. Try again in 15 minutes." },
          { status: allowed ? 401 : 429 }
        );
      }
      await checkPasswordAttempt(fp, true);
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
        const fp = fingerprint(req);
        if (!(await isPasswordAttemptAllowed(fp))) return NextResponse.json({ error: "Too many recovery attempts. Try again in 15 minutes." }, { status: 429 });
        try {
          await loginWithRecoveryCode(body.recoveryCode);
          await checkPasswordAttempt(fp, true);
        } catch (error) {
          const allowed = await checkPasswordAttempt(fp, false);
          return NextResponse.json(
            { error: allowed ? (error instanceof Error ? error.message : "Invalid recovery code.") : "Too many recovery attempts. Try again in 15 minutes." },
            { status: allowed ? 401 : 429 }
          );
        }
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
