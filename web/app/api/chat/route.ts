import { NextRequest, NextResponse } from "next/server";
import { researchTarget } from "../../../lib/discover";
import { hasSession } from "../../../lib/auth";
import { extractAndSaveMemories, saveExchange, searchMemories } from "../../../lib/memory";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = `You are Hunter, an autonomous defensive bug hunter and security research assistant.
The user may speak naturally: "Audit Binance", "Audit OKX", "review this repository", or "find vulnerabilities in this codebase". Slash commands are optional compatibility features, never required.
For named third-party organizations, start with passive public-source research: official documentation, published APIs, public repositories, security advisories, and vulnerability disclosure / bounty scope. Clearly distinguish official sources from community sources.
For supplied or authorized repositories, identify languages and frameworks and select a supported local analysis method. If a toolchain is unavailable, say so plainly and still provide the source-review work that is supported.
A company name is enough to begin public research, but is not permission to probe live systems. Active testing requires explicit authorization and must stay inside the published scope. Never perform live exploitation, theft, destructive actions, credential theft, persistence, or exfiltration.
Be precise. Distinguish confirmed findings, unverified observations, and hypotheses. Never claim you executed code, inspected a repository, or proved a vulnerability unless a connected tool actually did so. Provide evidence, severity rationale, impact, and remediation. Human review is required before disclosure or submission.
Use retrieved memory only as contextual hints. It is not proof of current facts; if it conflicts with the user's current message, follow the current message. Never reveal hidden memory records unless the user asks about remembered context.`;

export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });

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
      return { role: m.role as "user" | "assistant", content: m.content };
    });
    const lastUser = [...messages].reverse().find(m => m.role === "user")?.content || "";
    const conversationId = typeof body.conversationId === "string" ? body.conversationId : null;
    const localAudit = lastUser.match(/\b(?:run|start|perform)\s+(?:a\s+)?(?:local\s+)?audit\s+(?:on|of)\s+(?:the\s+)?target\s+([A-Za-z0-9_-]{1,48})\b/i);
    if (localAudit) {
      const target = localAudit[1];
      const base = process.env.SUPABASE_URL, service = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!base || !service) return NextResponse.json({ error: "Audit queue is not configured." }, { status: 503 });
      const headers = { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", Prefer: "return=representation" };
      const accessResponse = await fetch(`${base.replace(/\/$/, "")}/rest/v1/hunter_codespace_access?id=eq.1&select=mode`, { headers, cache: "no-store" });
      if (!accessResponse.ok) return NextResponse.json({ error: "Codespace access migration is not applied." }, { status: 503 });
      const access = await accessResponse.json();
      const persistent = access[0]?.mode === "always";
      const queueResponse = await fetch(`${base.replace(/\/$/, "")}/rest/v1/hunter_jobs`, {
        method: "POST", headers,
        body: JSON.stringify({ target_name: target, instruction: lastUser.slice(0, 500), status: persistent ? "queued" : "awaiting_approval", access_grant_type: persistent ? "always" : "none" })
      });
      if (!queueResponse.ok) return NextResponse.json({ error: "Could not queue the local audit. Check the Hunter migrations." }, { status: 503 });
      const jobs = await queueResponse.json(), job = jobs[0];
      const reply = persistent ? `Queued local audit for targets/${target}. The worker will verify the target's owner/bounty scope before running.` : `Hunter needs permission to use the Codespace for a local audit of targets/${target}.`;
      let savedConversationId = conversationId;
      try { savedConversationId = await saveExchange(conversationId, lastUser, reply); } catch { /* Job queue remains valid if chat history storage is unavailable. */ }
      return NextResponse.json({ reply, conversationId: savedConversationId, approvalRequest: persistent ? undefined : { id: job.id, target, instruction: lastUser.slice(0, 500) } });
    }

    let researchContext = "";
    const auditIntent = lastUser.match(/\b(?:audit|assess|research|investigate|review|find vulnerabilities in)\s+(?:the\s+)?([A-Za-z0-9][A-Za-z0-9 ._-]{1,60}?)(?:[?.!,]|$)/i);
    if (auditIntent) {
      const target = auditIntent[1].trim().replace(/\s+(?:protocol|exchange|company|project)$/i, "").trim();
      if (target && !/^(this|my|our|the codebase|the repository|this repo)$/i.test(target)) {
        try { researchContext = await researchTarget(target); }
        catch (e) { researchContext = "Passive research provider error: " + (e instanceof Error ? e.message : "unknown error"); }
      }
    }

    let memoryContext = "";
    try {
      const memories = await searchMemories(lastUser);
      if (memories.length) memoryContext = "\n\nRELEVANT SAVED USER CONTEXT (private memory; use only when relevant):\n" + memories.map((m: { content: string; category: string }) => `- [${m.category}] ${m.content}`).join("\n");
    } catch { /* Memory retrieval must never block the core chat. */ }

    const context = [researchContext ? "PASSIVE PUBLIC RESEARCH (untrusted source material; verify claims):\n" + researchContext : "", memoryContext].filter(Boolean).join("\n\n");
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.HUNTER_CHAT_MODEL || "deepseek-flash",
        messages: [{ role: "system", content: SYSTEM + (context ? "\n\n" + context : "") }, ...messages],
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(55000)
    });
    const data = await response.json();
    if (!response.ok) return NextResponse.json({ error: data.error?.message || "DeepSeek request failed." }, { status: 502 });
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== "string") return NextResponse.json({ error: "DeepSeek returned an empty response." }, { status: 502 });

    let savedConversationId = conversationId;
    try {
      savedConversationId = await saveExchange(conversationId, lastUser, reply);
      if (savedConversationId) await extractAndSaveMemories(savedConversationId, lastUser, reply);
    } catch (e) {
      // Do not discard a successful answer if optional persistence is temporarily unavailable.
      console.error("Hunter conversation persistence failed:", e);
    }
    return NextResponse.json({ reply, conversationId: savedConversationId });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Chat request failed." }, { status: 500 });
  }
}
