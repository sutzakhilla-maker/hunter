/** Jina Reader, Tavily and Context7. Everything returned here is untrusted web data. */
const SECRET_LIKE = /(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})/g;
const clean = (text: unknown, max: number) => String(text || "").replace(/\u0000/g, "").replace(SECRET_LIKE, "[REDACTED]").slice(0, max);
const bearer = (key?: string): Record<string, string> => key ? { Authorization: "Bearer " + key } : {};

async function call(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(18000) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} returned ${response.status}`);
  return response;
}

/** One public page as markdown. The caller must validate the URL first. Works without a key, at a low rate. */
export async function jinaRead(url: string, max = 20000): Promise<string> {
  const response = await call("https://r.jina.ai/" + url, { headers: bearer(process.env.JINA_API_KEY) });
  return clean(await response.text(), max);
}

export async function tavilySearch(query: string): Promise<{ url: string; title: string; markdown: string }[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return [];
  const response = await call("https://api.tavily.com/search", {
    method: "POST", headers: { ...bearer(key), "Content-Type": "application/json" },
    body: JSON.stringify({ query: query.slice(0, 400), max_results: 6, include_raw_content: "markdown" })
  });
  const data = await response.json();
  return (data.results || []).map((r: any) => ({ url: r.url, title: r.title, markdown: r.raw_content || r.content || "" }));
}

/** Current documentation for a coding library. */
export async function libraryDocs(library: string, question: string): Promise<string> {
  const headers = bearer(process.env.CONTEXT7_API_KEY);
  const search = new URLSearchParams({ libraryName: library, query: question });
  const found = await (await call("https://context7.com/api/v2/libs/search?" + search, { headers })).json();
  const match = found.results?.[0];
  if (!match?.id) return "Context7 has no documentation for " + library + ".";
  const context = new URLSearchParams({ libraryId: match.id, query: question, type: "json" });
  const data = await (await call("https://context7.com/api/v2/context?" + context, { headers })).json();
  return clean(`Context7 documentation for ${match.title || match.id} (untrusted data):\n` +
    JSON.stringify({ code: data.codeSnippets, notes: data.infoSnippets }), 24000);
}
