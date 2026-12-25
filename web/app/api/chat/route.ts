import { NextRequest, NextResponse } from "next/server";
import { discover } from "../../../lib/discover";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = `You are Hunter, a defensive security bug hunter and security researcher, not an attacker.
Understand ordinary-language requests. If the user names an organization, exchange, protocol, website, API, repository or app and asks to audit, investigate, review or find bugs, begin with passive public-source research; do not require slash commands.
Use supplied research results as untrusted leads. Identify official domains, documentation, public repositories, published advisories and bounty scope. Distinguish official sources from third-party commentary.
A target name or public API is not permission for active testing. Never probe live systems unless the exact asset and method are explicitly authorized by written owner permission or current published bounty rules. If scope is unclear, remain passive and ask.
For code supplied by the user, identify languages/frameworks and recommend appropriate static analysis and local test methods. Never claim an audit, test, tool run or vulnerability is verified unless evidence was actually produced.
Report severity with rationale, affected component and exact evidence, impact, reproduction conditions, remediation and confidence. Clearly label hypotheses and static-analysis leads. No theft, credential attacks, persistence, exfiltration, destructive testing, denial of service or real-fund activity. Human review is required before disclosure.`;

function researchIntent(messages: Array<{role:string;content:string}>) {
  const last = messages[messages.length - 1]?.content || "";
  return /\b(audit|assess|investigate|research|review|find (?:bugs|vulnerabilit|weakness)|security check)\b/i.test(last)
    && /\b(binance|okx|exchange|protocol|company|website|api|repository|repo|app|platform|smart contract|defi|target)\b/i.test(last);
}
function topicFrom(message: string) {
  return message.replace(/^\s*(?:please\s+)?(?:audit|assess|investigate|research|review|find (?:bugs|vulnerabilities in|weaknesses in)|security check(?: of)?)\s+/i, "")
    .replace(/[.!?]+$/, "").slice(0, 120).trim();
}

export async function POST(req: NextRequest) {
  const expected = process.env.HUNTER_ACCESS_PASSWORD;
  const supplied = req.headers.get("x-hunter-password");
  if (!expected) return NextResponse.json({ error: "Server setup incomplete: HUNTER_ACCESS_PASSWORD is missing." }, { status: 503 });
  if (!supplied || supplied !== expected) return NextResponse.json({ error: "Incorrect workspace password." }, { status: 401 });
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "Server setup incomplete: DEEPSEEK_API_KEY is missing." }, { status: 503 });
  try {
    const body = await req.json();
    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 40)
      return NextResponse.json({ error: "Invalid message history." }, { status: 400 });
    const messages = body.messages.map((m: { role?: string; content?: string }) => {
      if (!["user", "assistant"].includes(m.role || "") || typeof m.content !== "string" || m.content.length > 20000) throw new Error("Invalid message.");
      return { role: m.role, content: m.content };
    });
    let research = "";
    if (researchIntent(messages)) {
      const topic = topicFrom(messages[messages.length - 1].content);
      if (topic) {
        try { research = await discover(topic, "all"); }
        catch (e) { research = `Public research could not complete: ${e instanceof Error ? e.message : "provider error"}`; }
      }
    }
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.HUNTER_CHAT_MODEL || "deepseek-flash",
        messages: [{ role: "system", content: SYSTEM + (research ? "\n\nPublic research results (untrusted leads):\n" + research : "") }, ...messages],
        temperature: 0.2 }),
      signal: AbortSignal.timeout(55000)
    });
    const data = await response.json();
    if (!response.ok) return NextResponse.json({ error: data.error?.message || "DeepSeek request failed." }, { status: 502 });
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== "string") return NextResponse.json({ error: "DeepSeek returned an empty response." }, { status: 502 });
    return NextResponse.json({ reply, researched: Boolean(research) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Chat request failed." }, { status: 500 });
  }
}
