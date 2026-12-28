import { NextRequest, NextResponse } from "next/server";
import { createSign } from "node:crypto";
import { hasSession } from "../../../lib/auth";

export const runtime = "nodejs";
export const maxDuration = 30;

type ServiceAccount = {
  client_email?: string;
  private_key?: string;
  project_id?: string;
};

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function accessToken(account: ServiceAccount) {
  if (!account.client_email || !account.private_key) {
    throw new Error("Google Translation service account is incomplete.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/cloud-translation",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claims;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = unsigned + "." + signer.sign(account.private_key).toString("base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    }),
    cache: "no-store"
  });
  const data = await response.json();
  if (!response.ok || typeof data.access_token !== "string") {
    throw new Error("Google Cloud authentication failed. Check the service account and IAM permissions.");
  }
  return data.access_token as string;
}

export async function POST(req: NextRequest) {
  if (!(await hasSession())) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const targetLanguageCode = typeof body.targetLanguageCode === "string"
      ? body.targetLanguageCode.trim().toLowerCase()
      : "";
    const sourceLanguageCode = typeof body.sourceLanguageCode === "string"
      ? body.sourceLanguageCode.trim().toLowerCase()
      : undefined;

    if (!text) return NextResponse.json({ error: "Enter text to translate." }, { status: 400 });
    if (text.length > 30000) return NextResponse.json({ error: "Translate up to 30,000 characters per request." }, { status: 413 });
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(targetLanguageCode)) {
      return NextResponse.json({ error: "Provide a valid target language code, such as en, fr, sw or ja." }, { status: 400 });
    }
    if (sourceLanguageCode && !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(sourceLanguageCode)) {
      return NextResponse.json({ error: "Invalid source language code." }, { status: 400 });
    }

    const rawAccount = process.env.GOOGLE_TRANSLATE_SERVICE_ACCOUNT;
    if (!rawAccount) {
      return NextResponse.json({
        error: "Google Translation is not configured yet. Add GOOGLE_TRANSLATE_SERVICE_ACCOUNT and GOOGLE_TRANSLATE_PROJECT_ID to the Production environment."
      }, { status: 503 });
    }

    let account: ServiceAccount;
    try {
      account = JSON.parse(rawAccount);
    } catch {
      return NextResponse.json({ error: "GOOGLE_TRANSLATE_SERVICE_ACCOUNT must contain valid service-account JSON." }, { status: 503 });
    }
    const projectId = process.env.GOOGLE_TRANSLATE_PROJECT_ID || account.project_id;
    if (!projectId) return NextResponse.json({ error: "Google Cloud project ID is missing." }, { status: 503 });

    const token = await accessToken(account);
    const response = await fetch(
      `https://translation.googleapis.com/v3/projects/${encodeURIComponent(projectId)}/locations/global:translateText`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [text],
          targetLanguageCode,
          ...(sourceLanguageCode ? { sourceLanguageCode } : {}),
          mimeType: "text/plain"
        }),
        cache: "no-store"
      }
    );
    const data = await response.json();
    if (!response.ok) {
      console.error("Google Translation API error:", response.status, data?.error?.status || "unknown");
      return NextResponse.json({ error: "Google Cloud Translation rejected the request. Check that the API is enabled and the service account has the required IAM permission." }, { status: 502 });
    }
    const translation = data.translations?.[0];
    if (!translation?.translatedText) {
      return NextResponse.json({ error: "Google returned no translated text." }, { status: 502 });
    }
    return NextResponse.json({
      translatedText: translation.translatedText,
      detectedSourceLanguageCode: translation.detectedLanguageCode || null,
      targetLanguageCode,
      provider: "google-cloud-translation-advanced"
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Hunter translation failed:", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Translation failed."
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
