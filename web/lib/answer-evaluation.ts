type Turn = { role: "system" | "user" | "assistant"; content: string };

type Candidate = { apiKey: string; baseUrl: string; model: string };

function candidates(): Candidate[] {
  const env = process.env;
  const out: Candidate[] = [];
  if (env.NVIDIA_API_KEY) out.push({
    apiKey: env.NVIDIA_API_KEY,
    baseUrl: (env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1").replace(/\/$/, ""),
    model: env.NVIDIA_MODEL || "nvidia/nemotron-3.5-super-vl-120b-a12b"
  });
  if (env.INFERAFT_API_KEY) out.push({
    apiKey: env.INFERAFT_API_KEY,
    baseUrl: (env.HUNTER_LLM_BASE_URL || "https://inferaft.com/v1").replace(/\/$/, ""),
    model: env.HUNTER_CHAT_MODEL || "deepseek-v4.1-flash"
  });
  if (env.DEEPSEEK_API_KEY) out.push({
    apiKey: env.DEEPSEEK_API_KEY,
    baseUrl: (env.HUNTER_LLM_BASE_URL || "https://api.deepseek.com").replace(/\/$/, ""),
    model: env.HUNTER_CHAT_MODEL || "deepseek-v4-pro"
  });
  return out;
}

/** Independent final-pass quality gate; no tools or actions are available here. */
export async function evaluateFinalAnswer(
  messages: Turn[],
  draft: string,
  onProgress?: (message: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const userTurns = messages.filter(m => m.role === "user").slice(-8);
  if (!userTurns.length || !draft.trim()) return draft;
  const available = candidates();
  if (!available.length) return draft;

  onProgress?.("Checking that the response matches your instruction...");
  const system = [
    "You are Hunter's independent answer evaluator and editor.",
    "Check whether the draft understood and fulfilled the user's actual request, including recent conversation context.",
    "Evaluate intent match, constraints, reference resolution, completeness, factual support, uncertainty, safety/authorization, and honesty about actions, tests and tool results.",
    "Identify missed instructions, wrong assumptions, irrelevant detail, contradictions, unsupported claims and claims of work not evidenced in the draft.",
    "Preserve a good draft. Otherwise rewrite it to satisfy the request using only information in the conversation and draft.",
    "Never invent tool results, source checks, tests, code changes, commits, deployments or capabilities. Never turn a hypothesis into a finding.",
    "Do not execute tools, reveal hidden reasoning, or include the rubric in the user-facing answer.",
    "Return only JSON: {\"passed\":boolean,\"issues\":string[],\"answer\":string}. answer must be the complete final response."
  ].join(" ");

  const userContent = JSON.stringify({
    recent_user_messages: userTurns.map(m => m.content.slice(0, 6000)),
    draft_answer: draft.slice(0, 18000)
  });

  for (const candidate of available) {
    try {
      const response = await fetch(candidate.baseUrl + "/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + candidate.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: candidate.model,
          temperature: 0.1,
          response_format: { type: "json_object" },
          max_tokens: 5000,
          messages: [{ role: "system", content: system }, { role: "user", content: userContent }]
        }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000)
      });
      const payload = await response.json();
      if (!response.ok) continue;
      const raw = payload.choices?.[0]?.message?.content;
      if (typeof raw !== "string") continue;
      const parsed = JSON.parse(raw);
      const answer = typeof parsed.answer === "string" ? parsed.answer.trim() : "";
      if (!answer || answer.length > 20000) continue;
      return answer;
    } catch {
      signal?.throwIfAborted();
    }
  }
  onProgress?.("The evaluator was unavailable; keeping the original response.");
  return draft;
}
