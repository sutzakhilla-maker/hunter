const API = "https://api.github.com";

/** Starts Hunter's own Codespace. Returns the message to show in chat. */
export async function wakeCodespace(): Promise<string> {
  if (process.env.HUNTER_WORKER === "docker") return "Hunter's worker runs in Docker, so there is no Codespace to wake. Send your audit.";
  const token = process.env.GITHUB_CODESPACE_TOKEN;
  if (!token) return "I can't wake the Codespace yet. Add GITHUB_CODESPACE_TOKEN in Vercel, then redeploy.";
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "hunter" };
  const repo = (process.env.HUNTER_REPO || "sutzakhilla-maker/hunter").toLowerCase();

  const list = await fetch(`${API}/user/codespaces?per_page=100`, { headers, cache: "no-store" });
  if (!list.ok) return `GitHub refused the Codespace token (${list.status}). Check its permissions and expiry.`;
  const data = await list.json();
  const space = (data.codespaces || [])
    .filter((c: { repository?: { full_name?: string } }) => c.repository?.full_name?.toLowerCase() === repo)
    .sort((a: { last_used_at: string }, b: { last_used_at: string }) => b.last_used_at.localeCompare(a.last_used_at))[0];
  if (!space) return "I found no Codespace for the Hunter repository. Create one on GitHub first.";
  if (space.state === "Available") return "The Codespace is already awake.";

  const started = await fetch(`${API}/user/codespaces/${encodeURIComponent(space.name)}/start`, { method: "POST", headers });
  if (!started.ok) return `GitHub could not start the Codespace (${started.status}). Open github.com/codespaces to see why.`;
  return "Waking the Codespace. Give it a few minutes, then send your audit.";
}
