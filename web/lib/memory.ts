import { randomUUID } from "node:crypto";

function config() {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Hunter memory storage is not configured.");
  return { base: base.replace(/\/$/, ""), key };
}

export async function memoryDb(table: string, method = "GET", query = "", body?: unknown) {
  const { base, key } = config();
  const response = await fetch(`${base}/rest/v1/${table}${query}`, {
    method, cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Hunter memory storage failed (${response.status}). Apply the memory migration.`);
  if (response.status === 204) return [];
  return response.json();
}

export async function memoryEnabled() {
  const rows = await memoryDb("hunter_memory_settings", "GET", "?id=eq.1&select=enabled,auto_save");
  return rows[0] || { enabled: true, auto_save: true };
}

/** Keeps a saved note to 5 words or fewer. */
export function shortNote(text: string) {
  return text.trim().split(/\s+/).slice(0, 5).join(" ").slice(0, 80).replace(/[,.;:]+$/, "");
}

export async function searchMemories(query: string) {
  const settings = await memoryEnabled();
  if (!settings.enabled || !query.trim()) return [];
  const { base, key } = config();
  const response = await fetch(`${base}/rest/v1/rpc/hunter_search_memories`, {
    method: "POST", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_query: query.slice(0, 500), p_limit: 6 })
  });
  if (!response.ok) throw new Error("Could not retrieve Hunter memories.");
  return response.json() as Promise<Array<{ id: string; content: string; category: string; importance: number }>>;
}

export const PAUSED_REPLY = "Paused before I finished. Tell me to carry on whenever you like.";

export async function saveExchange(conversationId: string | null, userText: string, assistantText: string) {
  let id = conversationId;
  if (id) {
    const owned = await memoryDb("hunter_conversations", "GET", `?id=eq.${encodeURIComponent(id)}&select=id`);
    if (!owned.length) throw new Error("Conversation not found.");
  } else {
    const created = await memoryDb("hunter_conversations", "POST", "", { title: userText.slice(0, 72) || "New conversation" });
    id = created[0]?.id || null;
  }
  if (!id) throw new Error("Could not create conversation.");
  const now = Date.now();
  await memoryDb("hunter_messages", "POST", "", [
    { conversation_id: id, role: "user", content: userText.slice(0, 20000), created_at: new Date(now).toISOString() },
    { conversation_id: id, role: "assistant", content: assistantText.slice(0, 20000), created_at: new Date(now + 1).toISOString() }
  ]);
  await memoryDb("hunter_conversations", "PATCH", `?id=eq.${encodeURIComponent(id)}&title=eq.New%20conversation`, { title: userText.trim().slice(0, 72) || "New conversation", updated_at: new Date().toISOString() });
  await memoryDb("hunter_conversations", "PATCH", `?id=eq.${encodeURIComponent(id)}`, { updated_at: new Date().toISOString() });
  return id;
}

export async function linkJob(jobId: string, conversationId: string | null) {
  if (!conversationId) return;
  await memoryDb("hunter_jobs", "PATCH", `?id=eq.${encodeURIComponent(jobId)}`, { conversation_id: conversationId });
}

export async function extractAndSaveMemories(conversationId: string | null, userText: string, assistantText = "") {
  const settings = await memoryEnabled();
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!settings.enabled || !settings.auto_save || !apiKey) return;
  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.HUNTER_CHAT_MODEL || "deepseek-flash",
      temperature: 0,
      max_tokens: 500,
      messages: [
        { role: "system", content: "Extract at most 3 concise, durable memory notes from the user's message. Write each as a label of 1 to 5 words, never a sentence or explanation. Example: 'Please audit CapyFi and prepare the findings' becomes 'Audit CapyFi'. Only include facts clearly stated by the user, not assistant assumptions. Do not save secrets, credentials, API keys, passwords, recovery codes, financial account details, health data, sensitive personal data, or one-time/temporary facts. Prefer project context, stable preferences, and explicit decisions. Return ONLY JSON: {\"memories\":[{\"content\":\"...\",\"category\":\"preference|project|decision|context\",\"importance\":1}]}. Return an empty array if nothing qualifies." },
        { role: "user", content: `User: ${userText.slice(0, 4000)}\nAssistant: ${assistantText.slice(0, 1500)}` }
      ]
    }),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) return;
  const data = await response.json();
  const raw = data.choices?.[0]?.message?.content;
  if (typeof raw !== "string") return;
  try {
    const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    const candidates = Array.isArray(parsed.memories) ? parsed.memories.slice(0, 3) : [];
    for (const item of candidates) {
      if (typeof item?.content !== "string") continue;
      let content = item.content.trim().replace(/\s+/g, " ").replace(/\.{2,}$/g, "");
      content = shortNote(content);
      if (content.length < 3 || /(?:password|api[_ -]?key|secret|recovery code|private key|seed phrase|diagnos(?:is|ed)|medical condition|medication|mental health|sexual orientation|sex life|religion|ethnicity|race|political affiliation|home address|passport|national id)/i.test(content)) continue;
      const category = ["preference", "project", "decision", "context"].includes(item.category) ? item.category : "context";
      const importance = Math.max(1, Math.min(5, Number(item.importance) || 3));
      const existing = await memoryDb("hunter_memories", "GET", `?content=eq.${encodeURIComponent(content)}&select=id`);
      if (existing.length) {
        await memoryDb("hunter_memories", "PATCH", `?id=eq.${existing[0].id}`, { active: true, category, importance, source_conversation_id: conversationId, updated_at: new Date().toISOString() });
      } else {
        await memoryDb("hunter_memories", "POST", "", { id: randomUUID(), content, category, importance, source_conversation_id: conversationId });
      }
    }
  } catch { /* Malformed model output is ignored; chat remains successful. */ }
}

/** Load durable work history so a fresh chat can resume previous Hunter work. */
export async function loadRecentWorkContext() {
  const [recent, selfInspections] = await Promise.all([
    memoryDb("hunter_jobs", "GET", "?select=id,target_name,status,instruction,result,created_at,conversation_id&order=created_at.desc&limit=5"),
    memoryDb("hunter_jobs", "GET", "?target_name=eq.hunter-self&select=id,target_name,status,instruction,result,created_at,conversation_id&order=created_at.desc&limit=5")
  ]);
  const byId = new Map<string, any>();
  for (const row of [...selfInspections, ...recent]) byId.set(row.id, row);
  const relevant = [...byId.values()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 12);
  const summaries = await Promise.all(relevant.map(async (row: any) => {
    let session = null;
    try {
      const sessions = await memoryDb("hunter_openhands_sessions", "GET",
        "?job_id=eq." + encodeURIComponent(row.id) + "&select=conversation_id,status,events,updated_at");
      session = sessions[0] || null;
    } catch { /* Older jobs may not have an OpenHands session row. */ }
    const events = Array.isArray(session?.events) ? session.events.slice(-3) : [];
    return [
      "Job " + row.id + " | " + row.target_name + " | " + row.status + " | " + row.created_at,
      "Instruction: " + String(row.instruction || "").slice(0, 700),
      "Saved result/progress: " + String(row.result || "(no result saved)").slice(-1200),
      session ? "OpenHands conversation: " + session.conversation_id + " | session status: " + session.status + " | latest events: " + JSON.stringify(events).slice(0, 700) : "No persisted OpenHands session metadata."
    ].join("\n");
  }));
  return summaries.length
    ? "PERSISTENT HUNTER WORK HISTORY (from previous conversations; use this to remember prior self-inspections and continue rather than restarting):\n" + summaries.join("\n\n---\n\n")
    : "";
}


/** Load the durable transcript for the current conversation, not just the browser's last 20 messages. */
export async function loadConversationHistory(conversationId: string) {
  const rows = await memoryDb("hunter_messages", "GET",
    "?conversation_id=eq." + encodeURIComponent(conversationId) + "&select=role,content,created_at&order=created_at.desc&limit=24");
  return rows.reverse().map((row: any) => ({ role: row.role as "user" | "assistant", content: String(row.content || "").slice(0, 2500) }));
}

/** Retrieve relevant turns from every conversation without making another model call. */
export async function searchConversationHistory(query: string) {
  if (!query.trim()) return [];
  const { base, key } = config();
  const response = await fetch(`${base}/rest/v1/rpc/hunter_search_conversation_history`, {
    method: "POST", cache: "no-store",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_query: query.slice(0, 500), p_limit: 6 })
  });
  if (!response.ok) throw new Error("Could not search previous Hunter conversations.");
  return response.json() as Promise<Array<{ conversation_id: string; title: string; role: string; content: string; created_at: string }>>;
}
