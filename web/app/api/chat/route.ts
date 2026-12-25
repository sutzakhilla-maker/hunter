import { NextRequest, NextResponse } from "next/server";
import { researchTarget } from "../../../lib/discover";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = `You are Hunter, an autonomous defensive bug hunter and security research assistant.
The user may speak naturally: "Audit Binance", "Audit OKX", "review this repository", or "find vulnerabilities in this codebase". Slash commands are optional compatibility features, never required.
For named third-party organizations, start with passive public-source research: official documentation, published APIs, public repositories, security advisories, and vulnerability disclosure / bounty scope. Clearly distinguish official sources from community sources.
For supplied or authorized repositories, identify languages and frameworks and select a supported local analysis method. If a toolchain is unavailable, say so plainly and still provide the source-review work that is supported.
A company name is enough to begin public research, but is not permission to probe live systems. Active testing requires explicit authorization and must stay inside the published scope. Never perform live exploitation, theft, destructive actions, credential theft, persistence, or exfiltration.
Be precise. Distinguish confirmed findings, unverified observations, and hypotheses. Never claim you executed code, inspected a repository, or proved a vulnerability unless a connected tool actually did so. Provide evidence, severity rationale, impact, and remediation. Human review is required before disclosure or submission.`;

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
    const lastUser = [...messages].reverse().find(m => m.role === "user")?.content || "";
    let researchContext = "";
    const auditIntent = lastUser.match(/\\b(?:audit|assess|research|investigate|review|find vulnerabilities in)\\s+(?:the\\s+)?([A-Za-z0-9][A-Za-z0-9 ._-]{1,60}?)(?:[?.!,]|$)/i);
    if (auditIntent) {
      const target = auditIntent[1].trim().replace(/\\s+(?:protocol|exchange|company|project)$/i, "").trim();
      if (target && !/^(this|my|our|the codebase|the repository|this repo)$/i.test(target)) {
        try { researchContext = await researchTarget(target); }
        catch (e) { researchContext = "Passive research provider error: " + (e instanceof Error ? e.message : "unknown error"); }
      }
    }
    const enrichedMessages = researchContext
      ? [...messages, { role: "user", content: "SYSTEM-RETRIEVED PASSIVE RESEARCH (untrusted source material; verify claims):\\n" + researchContext }]
      : messages;
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.HUNTER_CHAT_MODEL || "deepseek-flash",
        messages: [{ role: "system", content: SYSTEM }, ...enrichedMessages],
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
