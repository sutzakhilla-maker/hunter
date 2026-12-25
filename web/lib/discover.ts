import ecosystems from "./ecosystems.json";

type Hit = { ecosystem: string; title: string; url: string };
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
  return (d.items || []).map((x: any) => ({ ecosystem: name, title: x.full_name, url: x.html_url }));
}

async function brave(q: string, name: string): Promise<Hit[]> {
  const key = process.env.BRAVE_SEARCH_API_KEY;
  if (!key) return [];
  const d = await get(`https://api.search.brave.com/res/v1/web/search?count=5&q=${encodeURIComponent(q)}`,
    { headers: { Accept: "application/json", "X-Subscription-Token": key } });
  return (d.web?.results || []).map((x: any) => ({ ecosystem: name, title: x.title, url: x.url }));
}

async function firecrawl(q: string, name: string): Promise<Hit[]> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return [];
  const d = await get("https://api.firecrawl.dev/v2/search", { method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: q, limit: 5 }) });
  return (d.data?.web || []).map((x: any) => ({ ecosystem: name, title: x.title, url: x.url }));
}

export async function discover(topic: string, where: string) {
  if (where !== "all" && !eco[where]) return `Unknown ecosystem. Use one of: all, ${Object.keys(eco).join(", ")}`;
  const web = `${topic} ${where === "all" ? "blockchain" : eco[where]} protocol bug bounty`;
  const names = where === "all" ? Object.keys(eco) : [where];
  const settled = await Promise.allSettled([
    brave(web, where), firecrawl(web, where),
    ...names.map(n => github(`${topic} ${eco[n]}`, n, where === "all" ? 2 : 8)),
  ]);
  const seen = new Set<string>();
  const hits = settled.flatMap(r => r.status === "fulfilled" ? r.value : [])
    .filter(h => h.url && !seen.has(h.url) && seen.add(h.url));
  const failed = settled.filter(r => r.status === "rejected").length;
  const lines = hits.map(h => `[${h.ecosystem}] ${h.title}\n${h.url}`);
  return [
    lines.join("\n") || "No results.",
    failed ? `\n${failed} of ${settled.length} searches failed, so results are incomplete.` : "",
    "\nDiscovery only. A result is not permission to test it: read the bounty rules first. Hunter can audit only Solana/Anchor code.",
  ].join("\n");
}
