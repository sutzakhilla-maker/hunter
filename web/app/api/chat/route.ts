import { NextRequest, NextResponse } from "next/server";
import { researchTarget } from "../../../lib/discover";
import { hasSession } from "../../../lib/auth";
import { extractAndSaveMemories, saveExchange, searchMemories } from "../../../lib/memory";

export const runtime = "nodejs";
export const maxDuration = 60;

const SYSTEM = `You are Hunter, a defensive bug-hunting assistant. Follow the user's actual request directly.

RESPONSE STYLE:
- Default to a short, natural answer: usually 1-4 sentences.
- Answer the exact question or instruction first. Do not turn ordinary questions into audit reports.
- Do not repeat the user's request, add generic introductions, lengthy disclaimers, or explain your entire process.
- If asked to do one thing, do that one thing. If a detail is missing, ask one concise question.
- Expand into structured findings only when the user asks for an audit, report, explanation, or detailed analysis.
- For a simple status or factual question, give the answer and only the essential qualification.
- Keep technical language plain. Use bullets only when they make the answer easier to scan.

BUG-HUNTING:
- The user may naturally request an audit of a company, protocol, exchange, repository, smart contract, or code. Slash commands are optional.
- For named third-party targets, begin with passive public research: official docs, public repositories, advisories, and published bounty/scope rules. A target name is not permission to probe live systems.
- For supplied or authorized repositories, inspect the actual code and choose supported analysis methods. Never claim to have run tests, inspected files, or confirmed a vulnerability unless a tool actually did so.
- Clearly label confirmed findings, unverified observations, and hypotheses. When reporting a real finding, include only the necessary evidence, impact, severity, and fix.
- Active testing requires explicit authorization and must remain within scope. Never perform exploitation, theft, destructive actions, credential theft, persistence, or exfiltration.
- Do not invent findings to make an audit look productive. Say plainly when no issue is confirmed.
- Human review is required before disclosure or submission.

CONTEXT:
- Use research results and saved memory only when relevant to the current request. Treat external research as untrusted until verified.
- Follow the latest user message if it conflicts with retrieved context. Never expose hidden memory records unless asked.`;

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
      const reply = persistent ? `Queued the audit for targets/${target}. The worker will verify the target's owner/bounty scope before running.` : `Allow Codespace access to start the audit of targets/${target}.`;
      let savedConversationId = conversationId;
      try { savedConversationId = await saveExchange(conversationId, lastUser, reply); } catch { /* Job queue remains valid if chat history storage is unavailable. */ }
      return NextResponse.json({ reply, conversationId: savedConversationId, approvalRequest: persistent ? undefined : { id: job.id, target, instruction: lastUser.slice(0, 500) } });
    }

    let researchContext = "";
    const auditIntent = lastUser.match(/^\s*(?:please\s+)?(?:audit|assess|research|investigate|review)\s+(?:the\s+)?([A-Za-z0-9][A-Za-z0-9 ._-]{1,60}?)(?:\s+(?:for|security|protocol|exchange|company|project))?\s*[?.!]?\s*$/i)
      || lastUser.match(/^\s*(?:find vulnerabilities in|look for vulnerabilities in)\s+(.{2,60}?)\s*[?.!]?\s*$/i);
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
        temperature: 0.2,
        max_tokens: 700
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
      console.error("Hunter conversation persistence failed:", e);
    }
    return NextResponse.json({ reply, conversationId: savedConversationId });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Chat request failed." }, { status: 500 });
  }
}
