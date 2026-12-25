"""Speech-bubble messages and a tappable progress line. Run from the repo root."""
from pathlib import Path

PAGE = Path("web/app/page.tsx")
ACT = Path("web/app/activity.tsx")
page, act = PAGE.read_text(), ACT.read_text()


def swap(text, old, new):
    if text.count(old) != 1:
        raise SystemExit(f"STOPPED, nothing changed: could not find {old[:60]!r}")
    return text.replace(old, new)


start = act.find("export function JobActivity")
if start < 0:
    raise SystemExit("STOPPED, nothing changed: JobActivity not found")

act = act[:start] + '''/** One tappable line: what is happening now, how long, and the steps behind it. */
function Progress({ title, steps, since, live }: { title: string; steps: string[]; since?: number; live: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const secs = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
  const time = secs < 60 ? secs + "s" : Math.floor(secs / 60) + "m " + (secs % 60) + "s";
  return <details className="progress">
    <summary>
      {live ? <span className="liveDots" aria-hidden="true"><i/><i/><i/></span> : <span aria-hidden="true">\u25f7</span>}
      <span className="progressTitle" role="status">{title}</span>
      {live && since ? <span className="progressTime">{time}</span> : null}
      <span className="chevron" aria-hidden="true">\u203a</span>
    </summary>
    <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
  </details>;
}

/** Shown while a chat reply is being written. */
export function Thinking({ text }: { text: string }) {
  const [since] = useState(() => Date.now());
  const [steps, setSteps] = useState<string[]>([]);
  useEffect(() => {
    if (text) setSteps(old => old[old.length - 1] === text ? old : [...old, text]);
  }, [text]);
  return <article className="assistant thinking">
    <AgentAvatar />
    <div className="turn">
      <Progress title={text || "Thinking..."} steps={steps} since={since} live />
      <div className="bubble typingOnly"><TypingDots /></div>
    </div>
  </article>;
}

export function JobActivity({ jobs, stale }: { jobs: Job[]; stale: boolean }) {
  return <>{jobs.map(job => {
    const running = job.status === "running";
    const finished = FINISHED.includes(job.status);
    const working = running || job.status === "queued";
    const steps = job.steps.filter((step, i, all) => step !== all[i - 1]);
    const createdAt = (job as Job & { createdAt?: string }).createdAt;
    return <article className={running ? "assistant thinking" : "assistant"} key={job.id}>
      <AgentAvatar />
      <div className="turn">
        {(working || steps.length > 0) && <Progress title={finished ? "Worked on targets/" + job.target : headline(job)} steps={steps} since={createdAt ? Date.parse(createdAt) : undefined} live={working} />}
        {working ? <div className="bubble typingOnly"><TypingDots /></div> : <div className="bubble">
          <div className="who">HUNTER \u00b7 targets/{job.target}</div>
          <p className={"activityNow " + job.status}>{headline(job)}</p>
          {job.reason && <p className="activityNote">{job.reason}</p>}
          {job.report && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{job.report}</p>}
        </div>}
        {stale && !finished && <p className="activityNote">Can't reach job status right now. Retrying.</p>}
      </div>
    </article>;
  })}</>;
}
'''

page = swap(page, "JobActivity, TypingDots,", "JobActivity, Thinking,")
page = swap(page, 'import "./mobile.css";', 'import "./mobile.css";\nimport "./bubbles.css";')
a = page.find('{busy && <article className="assistant thinking">')
b = page.find("</article>}", a)
if a < 0 or b < 0:
    raise SystemExit("STOPPED, nothing changed: typing block not found")
page = page[:a] + "{busy && <Thinking text={activity} />}" + page[b + len("</article>}"):]

CSS = '''/* Every message is a whole speech bubble with a tail. */
.messages article .bubble{position:relative;margin-bottom:8px;background:#2c2b27;border:0;border-radius:22px;padding:12px 16px;box-shadow:none}
.messages article.user .bubble{background:#3a3a3a;border:0;border-radius:22px}
.messages article .bubble::after{content:"";position:absolute;left:5px;bottom:-6px;width:18px;height:18px;background:inherit;clip-path:polygon(30% 0,100% 45%,0 100%)}
.messages article.user .bubble::after{left:auto;right:5px;transform:scaleX(-1)}
.turn{display:flex;flex-direction:column;align-items:flex-start;gap:8px;flex:1;min-width:0}
.messages article .turn .bubble{max-width:min(100%,620px)}

/* Waiting: the bubble alone, holding the dots. */
.messages article .bubble.typingOnly{padding:11px 18px}
.messages article .bubble .typingAsset{display:flex;align-items:center;justify-content:center;gap:6px;width:40px;height:16px;flex:0 0 40px;background:none;overflow:visible}
.messages article .bubble .typingAsset i{position:static;width:8px;height:8px}

/* Progress line */
.progress{width:100%;font-size:13px;color:var(--muted)}
.progress summary{display:flex;align-items:center;gap:9px;list-style:none;cursor:pointer;padding:4px 0}
.progress summary::-webkit-details-marker{display:none}
.progressTitle{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.progress[open] .chevron{transform:rotate(90deg)}
.progress ol{margin:4px 0 0 6px;padding:0 0 0 16px;border-left:1px solid var(--line);list-style:none;font-size:12px;line-height:1.9;overflow-wrap:anywhere}
.liveDots{display:inline-flex;gap:3px}
.liveDots i{width:5px;height:5px;border-radius:50%;background:#e8825a;animation:typingPulse 1.05s ease-in-out infinite}
.liveDots i:nth-child(2){animation-delay:.18s}.liveDots i:nth-child(3){animation-delay:.36s}
@media(prefers-reduced-motion:reduce){.liveDots i{animation:none}}
'''
Path("web/app/bubbles.css").write_text(CSS)
PAGE.write_text(page)
ACT.write_text(act)
print("FIXED: bubbles and progress line")
