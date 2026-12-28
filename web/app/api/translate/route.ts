import { NextRequest, NextResponse } from "next/server";
import { hasSession } from "../../../lib/auth";

export const runtime = "nodejs";
export const maxDuration = 30;

const LANGUAGE_CODE = /^[A-Z]{2}(?:-[A-Z]{2})?$/;

export async function POST(req: NextRequest) {
  if (!(await hasSession())) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const targetLanguageCode = typeof body.targetLanguageCode === "string"
      ? body.targetLanguageCode.trim().toUpperCase()
      : "";
    const sourceLanguageCode = typeof body.sourceLanguageCode === "string"
      ? body.sourceLanguageCode.trim().toUpperCase()
      : undefined;

    if (!text) return NextResponse.json({ error: "Enter text to translate." }, { status: 400 });
    if (text.length > 30000) {
      return NextResponse.json({ error: "Translate up to 30,000 characters per request." }, { status: 413 });
    }
    if (!LANGUAGE_CODE.test(targetLanguageCode)) {
      return NextResponse.json({ error: "Choose a supported target language." }, { status: 400 });
    }
    if (sourceLanguageCode && !LANGUAGE_CODE.test(sourceLanguageCode)) {
      return NextResponse.json({ error: "Invalid source language code." }, { status: 400 });
    }

    const authKey = process.env.DEEPL_AUTH_KEY?.trim();
    if (!authKey) {
      return NextResponse.json({
        error: "DeepL is not configured. Add DEEPL_AUTH_KEY to Hunter's Vercel Production environment."
      }, { status: 503 });
    }

    // DeepL API Free keys end in :fx and must use the free API hostname.
    const apiBase = authKey.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);

    let response: Response;
    try {
      response = await fetch(`${apiBase}/v2/translate`, {
        method: "POST",
        headers: {
          Authorization: `DeepL-Auth-Key ${authKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          text: [text],
          target_lang: targetLanguageCode,
          ...(sourceLanguageCode ? { source_lang: sourceLanguageCode } : {})
        }),
        cache: "no-store",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = response.status === 403
        ? "DeepL rejected the API key. Check that it is active and that its account type matches the configured key."
        : response.status === 456
          ? "DeepL API usage limit reached for this billing period."
          : response.status === 429
            ? "DeepL is rate-limiting requests. Wait a moment and try again."
            : response.status === 400
              ? "DeepL could not process this language pair or text. Check the selected language."
              : "DeepL translation failed. Please try again.";
      console.error("DeepL API error:", response.status, data?.message || data?.detail || "unknown");
      return NextResponse.json({ error: message }, {
        status: response.status === 429 ? 429 : 502,
        headers: { "Cache-Control": "no-store" }
      });
    }

    const translation = data.translations?.[0];
    if (typeof translation?.text !== "string" || !translation.text) {
      return NextResponse.json({ error: "DeepL returned no translated text." }, { status: 502 });
    }

    return NextResponse.json({
      translatedText: translation.text,
      detectedSourceLanguageCode: translation.detected_source_language || null,
      targetLanguageCode,
      provider: "deepl"
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.error("Hunter DeepL translation failed:", error);
    return NextResponse.json({
      error: timedOut ? "DeepL took too long to respond. Try again." : "Translation failed. Please try again."
    }, { status: timedOut ? 504 : 503, headers: { "Cache-Control": "no-store" } });
  }
}
