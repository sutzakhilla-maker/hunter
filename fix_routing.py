"""One-time fix: send self-change requests straight to improve_self. Run from the repo root."""
from pathlib import Path

ROUTE = "web/app/api/chat/route.ts"
TOOLS = "web/lib/agent-tools.ts"
files = {p: Path(p).read_text() for p in (ROUTE, TOOLS)}

def swap(path, old, new):
    if files[path].count(old) != 1:
        raise SystemExit(f"Nothing changed: {path} differs from what this fix expects near {old[:60]!r}")
    files[path] = files[path].replace(old, new)

swap(ROUTE, '''    const githubMatch = typed.match(''', '''    // A request to change Hunter's own code needs no web research.
    const selfChange = /^\\s*(?:please\\s+)?(?:improve|fix|update|change)\\s+(?:yourself|your\\s+(?:own\\s+)?code|hunter(?:'s\\s+code)?)(?![\\w'-])/i.test(typed);
    const githubMatch = selfChange ? null : typed.match(''')

swap(ROUTE, '''    const urlMatch = typed.match(/(?:https?:\\/\\/)?(?:www\\.)?[a-z0-9][a-z0-9.-]*\\.[a-z]{2,}(?:\\/[^\\s<>"']*)?/i);''',
'''    // File names and paths such as engine/daytona_verify.py are not websites.
    const withoutFiles = typed.replace(/(?<![\\w:/.-])(?:[\\w.-]+\\/)*[\\w.-]*\\.(?:py|rs|tsx?|jsx?|json|toml|ya?ml|md|sh|lock|sol|go|move)(?![\\w/-])/gi, " ");
    const urlMatch = selfChange ? null : withoutFiles.match(/(?:https?:\\/\\/)?(?:www\\.)?[a-z0-9][a-z0-9.-]*\\.[a-z]{2,}(?:\\/[^\\s<>"']*)?/i);''')

swap(ROUTE, '''    const auditIntent = typed.match(''', '''    const auditIntent = selfChange ? null : typed.match(''')
swap(ROUTE, '''    const wantsPublicResearch = !githubMatch && (''', '''    const wantsPublicResearch = !githubMatch && !selfChange && (''')
# The audit branch has already researched the target; do not do it twice.
swap(ROUTE, '''} else if (wantsPublicResearch && urlMatch && !githubMatch) {''', '''} else if (wantsPublicResearch && !auditIntent && urlMatch && !githubMatch) {''')
swap(ROUTE, '''      conversationId,
      startedJobs
    );''', '''      conversationId,
      startedJobs,
      selfChange ? "improve_self" : undefined
    );''')

swap(TOOLS, '''  created: string[] = []
): Promise<string> {
  const complete''', '''  created: string[] = [],
  firstTool?: string
): Promise<string> {
  const seen = new Set<string>();
  const complete''')
swap(TOOLS, '''      tools: definitions,''', '''      tools: round === 0 && firstTool ? definitions.filter(d => d.function.name === firstTool) : definitions,''')
swap(TOOLS, '''        result = await execute(name, rawArgs, emit, conversationId, created);''', '''        const key = name + rawArgs;
        if (seen.has(key)) {
          result = { note: "Already ran with these arguments this turn. Do a different step or answer now." };
        } else {
          seen.add(key);
          result = await execute(name, rawArgs, emit, conversationId, created);
        }''')

for path, text in files.items():
    Path(path).write_text(text)
print("Fixed", ", ".join(files))
