"""Keeps each audit job inside the chat that started it. Run from the repo root."""
from pathlib import Path

files = {}


def swap(path, old, new, count=1):
    text = files.get(path) or Path(path).read_text()
    found = text.count(old)
    if found != count:
        raise SystemExit(f"STOPPED, nothing changed: {path} expected {count} of {old[:60]!r}, found {found}")
    files[path] = text.replace(old, new)


PAGE = "web/app/page.tsx"
ACT = "web/app/activity.tsx"
JOBS = "web/app/api/jobs/route.ts"
CHAT = "web/app/api/chat/route.ts"
CMD = "web/app/api/command/route.ts"
MEM = "web/lib/memory.ts"

swap(MEM, "export async function extractAndSaveMemories(", """export async function linkJob(jobId: string, conversationId: string | null) {
  if (!conversationId) return;
  await memoryDb("hunter_jobs", "PATCH", `?id=eq.${encodeURIComponent(jobId)}`, { conversation_id: conversationId });
}

export async function extractAndSaveMemories(""")

swap(CHAT, "import { extractAndSaveMemories, saveExchange,", "import { extractAndSaveMemories, linkJob, saveExchange,")
swap(CHAT, "try { savedConversationId = await saveExchange(conversationId, lastUser, reply); }",
     "try { savedConversationId = await saveExchange(conversationId, lastUser, reply); await linkJob(job.id, savedConversationId); }", 2)
swap(CHAT, '      return NextResponse.json({ reply: "Open the rules link and check they cover this repo. Then tap Allow once.", conversationId,',
     '''      const prepReply = "Open the rules link and check they cover this repo. Then tap Allow once.";
      let prepConversationId = conversationId;
      try { prepConversationId = await saveExchange(conversationId, lastUser, prepReply); await linkJob(job.id, prepConversationId); } catch { /* The job stays queued. */ }
      return NextResponse.json({ reply: prepReply, conversationId: prepConversationId,''')

swap(CMD, 'import { hasSession } from "../../../lib/auth";',
     'import { hasSession } from "../../../lib/auth";\nimport { linkJob, saveExchange } from "../../../lib/memory";')
swap(CMD, "const {text}=await req.json();", "const {text,conversationId}=await req.json();")
swap(CMD, "return NextResponse.json(await run(text));", """const result=await run(text);
    let saved:string|null=typeof conversationId==="string"?conversationId:null;
    if(result.job){
      try{ saved=await saveExchange(saved,text,result.reply); await linkJob(result.job.id,saved); }catch{ /* The job stays queued. */ }
    }
    return NextResponse.json({...result,conversationId:saved});""")

swap(JOBS, """  const recent = req.nextUrl.searchParams.has("recent");
""", """  const chat = req.nextUrl.searchParams.get("conversation") || "";
  const recent = /^[0-9a-f-]{36}$/i.test(chat);
""")
swap(JOBS, 'recent ? "id=not.is.null"', "recent ? `conversation_id=eq.${chat}`")
swap(JOBS, "limit=${recent ? 5 : 10}", "limit=10")

text = Path(ACT).read_text()
start = text.find("/** Follows real job status")
end = text.find("export function AgentAvatar")
if start < 0 or end < start:
    raise SystemExit("STOPPED, nothing changed: job hook not found")
files[ACT] = text[:start] + """/** Follows the jobs that belong to the open conversation only. */
export function useJobs(unlocked: boolean, conversationId: string | null) {
  const [loaded, setLoaded] = useState<{ chat: string; jobs: Job[] }>({ chat: "", jobs: [] });
  const [tick, setTick] = useState(0);
  const [stale, setStale] = useState(false);
  const track = useCallback((_id?: string) => setTick(n => n + 1), []);

  useEffect(() => {
    setStale(false);
    if (!unlocked || !conversationId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = true;
      try {
        const res = await fetch("/api/jobs?conversation=" + conversationId, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (stopped) return;
        setLoaded({ chat: conversationId, jobs: data.jobs });
        setStale(false);
        again = data.jobs.some((job: Job) => !FINISHED.includes(job.status));
      } catch {
        if (!stopped) setStale(true);
      }
      if (!stopped && again) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [unlocked, conversationId, tick]);

  const jobs = unlocked && loaded.chat === conversationId ? loaded.jobs : [];
  return { jobs, track, stale };
}

""" + text[end:]
swap(ACT, "status: string; steps: string[];", "status: string; createdAt: string; steps: string[];")

swap(PAGE, "import { FormEvent, useEffect,", "import { FormEvent, Fragment, useEffect,")
swap(PAGE, "type Message = { role: \"user\" | \"assistant\"; content: string };",
     "type Message = { role: \"user\" | \"assistant\"; content: string; at?: number };")
swap(PAGE, "useJobs(unlocked);", """useJobs(unlocked, conversationId);
  const openChat = useRef<string | null>(null);
  openChat.current = conversationId;""")
swap(PAGE, "  const closeDrawerOnPhone =", """  // Each job sits under the reply that queued it.
  const jobSlots = jobs.map(job => {
    const i = messages.findIndex(m => m.role === "assistant" && (m.at ?? 0) >= Date.parse(job.createdAt));
    return i < 0 ? messages.length - 1 : i;
  });
  const closeDrawerOnPhone =""")
swap(PAGE, "setMessages((data.messages || []).map((m: Message) => ({ role: m.role, content: m.content })));",
     "setMessages((data.messages || []).map((m: Message & { created_at: string }) => ({ role: m.role, content: m.content, at: Date.parse(m.created_at) })));")
swap(PAGE, "    setMessages(next); setDraft(\"\"); setBusy(true); setError(\"\");",
     "    const startedIn = conversationId;\n    setMessages(next); setDraft(\"\"); setBusy(true); setError(\"\");")
swap(PAGE, "JSON.stringify(isCommand ? { text } :", "JSON.stringify(isCommand ? { text, conversationId } :")
swap(PAGE, "      setMessages([...next, { role: \"assistant\", content: data.reply }]);",
     """      // If you moved to another chat while waiting, leave that chat alone.
      if (openChat.current !== startedIn) { refreshConversations(); return; }
      setMessages([...next, { role: "assistant", content: data.reply, at: Date.now() }]);""")
swap(PAGE, """    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");""",
     """    } catch (err) {
      if (openChat.current !== startedIn) return;
      setError(err instanceof Error ? err.message : "Something went wrong");""")
swap(PAGE, "{messages.map((m,i) => <article className={m.role} key={i}>",
     "{messages.map((m,i) => <Fragment key={i}><article className={m.role}>")
swap(PAGE, "{m.content}</p></div></article>)}",
     "{m.content}</p></div></article><JobActivity jobs={jobs.filter((_, n) => jobSlots[n] === i)} stale={stale} /></Fragment>)}")
swap(PAGE, "<JobActivity jobs={jobs} stale={stale} />",
     "{messages.length === 0 && <JobActivity jobs={jobs} stale={stale} />}")

Path("supabase/migrations/20261226000000_link_jobs_to_conversations.sql").write_text(
    """alter table public.hunter_jobs
  add column if not exists conversation_id uuid references public.hunter_conversations(id) on delete set null;
create index if not exists hunter_jobs_conversation_idx on public.hunter_jobs (conversation_id, created_at);
""")
for path, content in files.items():
    Path(path).write_text(content)
print("FIXED:", ", ".join(files))
