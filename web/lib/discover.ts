import ecosystems from "./ecosystems.json";

type Hit = { ecosystem: string; title: string; url: string; description?: string };
const eco = ecosystems as Record<string, string>;

async function get(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`);
  return r.json();
}
async function github(q: string, name: string, n: number): Promise<Hit[]> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "hunter" };
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  const d = await get(`https://api.github.com/search/repositories?per_page=${n}&q=${encodeURIComponent(q)}`, { headers });
  return (d.items || []).map((x: any) => ({ ecosystem: name, title: x.full_name, url: x.html_url, description: x.description || "" }));
}
async function brave(q: string, name: string): Promise<Hit[]> {
  const key = process.env.BRAVE_SEARCH_API_KEY; if (!key) return [];
  const d = await get(`https://api.search.brave.com/res/v1/web/search?count=8&q=${encodeURIComponent(q)}`,
    { headers: { Accept: "application/json", "X-Subscription-Token": key } });
  return (d.web?.results || []).map((x: any) => ({ ecosystem: name, title: x.title, url: x.url, description: x.description || "" }));
}
async function firecrawl(q: string, name: string): Promise<Hit[]> {
  const key = process.env.FIRECRAWL_API_KEY; if (!key) return [];
  const d = await get("https://api.firecrawl.dev/v2/search", { method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: q, limit: 8 }) });
  return (d.data?.web || []).map((x: any) => ({ ecosystem: name, title: x.title, url: x.url, description: x.description || "" }));
}

/** Passive public-source research. Search hits are leads, never proof or authorization. */
export async function discover(topic: string, where = "all") {
  if (where !== "all" && !eco[where]) return `Unknown ecosystem. Use one of: all, ${Object.keys(eco).join(", ")}.`;
  const query = `${topic} official website security documentation API architecture bug bounty vulnerability disclosure public GitHub repository`;
  const names = where === "all" ? Object.keys(eco) : [where];
  const settled = await Promise.allSettled([
    brave(query, "public-web"), firecrawl(query, "public-web"),
    ...names.map(n => github(`${topic} ${eco[n]}`, n, where === "all" ? 2 : 6)),
    github(`${topic} software OR API OR backend OR security`, "general-software", 5),
  ]);
  const seen = new Set<string>();
  const hits = settled.flatMap(r => r.status === "fulfilled" ? r.value : [])
    .filter(h => h.url && !seen.has(h.url) && seen.add(h.url));
  const failed = settled.filter(r => r.status === "rejected").length;
  const lines = hits.slice(0, 35).map(h => `[${h.ecosystem}] ${h.title}${h.description ? ` — ${h.description}` : ""}\n${h.url}`);
  return [
    `Passive research for: ${topic}`,
    lines.join("\n\n") || "No public-source results returned.",
    failed ? `\n${failed} of ${settled.length} searches failed; research is incomplete.` : "",
    "\nResearch only: public information is not permission to test. Read current official scope before any active testing.",
  ].join("\n");
}
