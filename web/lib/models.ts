/** Optional extra models. Each one stays off until its API key is set on the server. */
export type Provider = "claude" | "chatgpt";
type Turn = { role: "user" | "assistant"; content: string };

export const LABEL: Record<Provider, string> = { claude: "Claude", chatgpt: "ChatGPT" };
const KEY_NAME: Record<Provider, string> = { claude: "ANTHROPIC_API_KEY", chatgpt: "OPENAI_API_KEY" };

/** "ask claude ...", "claude: ...", "ask chatgpt ..." */
export function requestedProvider(text: string): Provider | null {
  const m = text.match(/^\s*(?:ask\s+(claude|chatgpt)\b|(claude|chatgpt)\s*[:,])/i);
  return m ? ((m[1] || m[2]).toLowerCase() as Provider) : null;
}

export async function askProvider(provider: Provider, system: string, messages: Turn[]): Promise<string> {
  const key = process.env[KEY_NAME[provider]];
  if (!key) return `${LABEL[provider]} is switched off. Add ${KEY_NAME[provider]} in Vercel and redeploy to turn it on.`;
  const claude = provider === "claude";
  const response = await fetch(claude ? "https://api.anthropic.com/v1/messages" : "https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: claude
      ? { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" }
      : { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(claude
      ? { model: process.env.HUNTER_CLAUDE_MODEL || "claude-sonnet-5-6", max_tokens: 8000, system, messages }
      : { model: process.env.HUNTER_OPENAI_MODEL || "gpt-6.3-astra", max_completion_tokens: 8000, messages: [{ role: "system", content: system }, ...messages] })
  });
  const data = await response.json();
  if (!response.ok) return `${LABEL[provider]} request failed: ${data.error?.message || response.status}`;
  const text = claude
    ? (data.content || []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("")
    : data.choices?.[0]?.message?.content;
  return text ? `${LABEL[provider]}: ${text}` : `${LABEL[provider]} returned an empty reply.`;
}
