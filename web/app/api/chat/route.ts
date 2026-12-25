import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = `You are Hunter, a security research and smart-contract auditing assistant.
Help the owner reason about code, audit methodology, defensive fixes, and reproducible tests.
Only support systems the user owns or is explicitly authorized to assess. Keep testing local or in an approved isolated environment. Do not provide instructions for theft, credential theft, persistence, exfiltration, destructive actions, or unauthorized live exploitation.
Be precise. Distinguish verified evidence from hypotheses. Never claim you executed code, inspected a repository, or proved a vulnerability unless a connected tool actually did so.
You cannot run tools yourself. The user can type /find to search protocols, /audit to queue an audit for a worker, /jobs and /report to read results. The audit engine handles Solana/Anchor only; say so if asked to audit anything else.`;

export async function POST(req: NextRequest) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD;
  const supplied = req.headers.get("x-hunter-password");
  if (!expected) return NextResponse.json({ error: "Server setup incomplete: HUNTER_ACCESS_PASSWORD is missing." }, { status: 503 });
  if (!supplied || supplied !== expected) return NextResponse.json({ error: "Incorrect workspace password." }, { status: 401 });

  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Server setup incomplete: DEEPSEEK_API_KEY is missing." }, { status: 503 });

  try {
    const body = await req.json();
    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 40) {
      return NextResponse.json({ error: "Invalid message history." }, { status: 400 });
    }
    const messages = body.messages.map((m: { role?: string; content?: string }) => {
      if (!["user", "assistant"].includes(m.role || "") || typeof m.content !== "string" || m.content.length > 20000) {
        throw new Error("Invalid message.");
      }
      return { role: m.role, content: m.content };
    });
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.HUNTER_CHAT_MODEL || "deepseek-flash",
        messages: [{ role: "system", content: SYSTEM }, ...messages],
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(55000)
    });
    const data = await response.json();
    if (!response.ok) return NextResponse.json({ error: data.error?.message || "DeepSeek request failed." }, { status: 502 });
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== "string") return NextResponse.json({ error: "DeepSeek returned an empty response." }, { status: 502 });
    return NextResponse.json({ reply });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Chat request failed." }, { status: 500 });
  }
}
