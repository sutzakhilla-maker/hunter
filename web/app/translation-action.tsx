"use client";

import { useState } from "react";

// DeepL target-language codes. English and Portuguese use explicit variants.
const LANGUAGES = [
  ["EN-US", "English (US)"], ["EN-GB", "English (UK)"], ["FR", "French"],
  ["ES", "Spanish"], ["DE", "German"], ["PT-BR", "Portuguese (Brazil)"],
  ["PT-PT", "Portuguese (Portugal)"], ["AR", "Arabic"], ["ZH", "Chinese"],
  ["JA", "Japanese"], ["KO", "Korean"], ["IT", "Italian"], ["RU", "Russian"],
  ["NL", "Dutch"], ["TR", "Turkish"], ["UK", "Ukrainian"], ["BG", "Bulgarian"],
  ["CS", "Czech"], ["DA", "Danish"], ["EL", "Greek"], ["ET", "Estonian"],
  ["FI", "Finnish"], ["HU", "Hungarian"], ["ID", "Indonesian"], ["LT", "Lithuanian"],
  ["LV", "Latvian"], ["NB", "Norwegian"], ["PL", "Polish"], ["RO", "Romanian"],
  ["SK", "Slovak"], ["SL", "Slovenian"], ["SV", "Swedish"]
];

export function TranslationAction({ text, onTranslated }: {
  text: string;
  onTranslated: (value: string) => void;
}) {
  const [target, setTarget] = useState("EN-US");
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
