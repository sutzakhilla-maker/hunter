"use client";

import { useState } from "react";

const LANGUAGES = [
  ["en", "English"], ["sw", "Swahili"], ["fr", "French"], ["es", "Spanish"],
  ["de", "German"], ["pt", "Portuguese"], ["ar", "Arabic"], ["zh", "Chinese"],
  ["ja", "Japanese"], ["ko", "Korean"], ["hi", "Hindi"], ["it", "Italian"],
  ["ru", "Russian"], ["nl", "Dutch"], ["tr", "Turkish"], ["uk", "Ukrainian"]
];

export function TranslationAction({ text, onTranslated }: {
  text: string;
  onTranslated: (value: string) => void;
}) {
  const [target, setTarget] = useState("en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function translate() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.slice(0, 30000), targetLanguageCode: target })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Translation failed.");
      const label = LANGUAGES.find(([code]) => code === target)?.[1] || target;
      onTranslated(`Translation (${label}) — ${data.detectedSourceLanguageCode || "source language detected automatically"}:\n\n${data.translatedText}`);
      if (text.length > 30000) setError("Translated the first 30,000 characters only. Split larger files into sections.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Translation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="translationAction" style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
      <select aria-label="Translate to" value={target} onChange={e => setTarget(e.target.value)} disabled={busy}>
        {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
      <button type="button" onClick={translate} disabled={busy}>{busy ? "Translating…" : "Translate"}</button>
      {error && <span role="status" title={error}>{error}</span>}
    </span>
  );
}
