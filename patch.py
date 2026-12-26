from pathlib import Path


def swap(path, old, new):
    p = Path(path)
    text = p.read_text()
    assert text.count(old) == 1, (path, old)
    p.write_text(text.replace(old, new))


W = "engine/worker.py"
swap(W, "def stream(args, on_step, timeout):", '''def cancelled(ident):
    """True once the job was stopped from the web app."""
    try:
        rows = api("hunter_jobs", "GET", f"?id=eq.{urllib.parse.quote(str(ident))}&select=status")
    except (OSError, ValueError):
        return False
    return bool(rows) and rows[0].get("status") != "running"

def stream(args, on_step, timeout, stopped=None):''')
swap(W, "    timer = threading.Timer(timeout, expire)\n    timer.start()\n", '''    timer = threading.Timer(timeout, expire)
    timer.start()

    def watch():
        while p.poll() is None:
            time.sleep(5)
            if stopped():
                kill()
                found = subprocess.run(["docker", "ps", "-q", "--filter", "name=hunt-"], capture_output=True, text=True).stdout.split()
                if found:
                    subprocess.run(["docker", "kill", *found], capture_output=True)
                return

    if stopped:
        threading.Thread(target=watch, daemon=True).start()
''')
swap(W, "on_step, 4*3600)", "on_step, 4*3600,\n                                     (lambda: cancelled(job[\"id\"])) if job.get(\"id\") else None)")

# Free the disk: the copied project, toolchain and build output are large.
H = "engine/hunt.py"
swap(H, "import difflib, json,", "import atexit, difflib, json,")
swap(H, '    (work / ".h").mkdir()\n', '    (work / ".h").mkdir()\n    atexit.register(shutil.rmtree, work, ignore_errors=True)\n')

J = "web/app/api/jobs/route.ts"
p = Path(J)
p.write_text(p.read_text() + '''
/** Stops one unfinished job. The worker notices and ends the run. */
export async function POST(req: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await req.json().catch(() => ({}));
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  try {
    await memoryDb("hunter_jobs", "PATCH", `?id=eq.${id}&status=in.(awaiting_approval,queued,running)`, { status: "rejected", result: "Stopped by you.", access_grant_type: "none" });
    return NextResponse.json({ stopped: true });
  } catch {
    return NextResponse.json({ error: "Could not stop the job." }, { status: 503 });
  }
}
''')

A = "web/app/activity.tsx"
swap(A, "/** Shown while a chat reply is being written. */", '''function StopButton({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  async function stop() {
    setState("busy");
    const res = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
    if (!res?.ok) setState("failed");
  }
  return <button type="button" className="stopJob" onClick={stop} disabled={state === "busy"}>{state === "busy" ? "Stopping..." : state === "failed" ? "Could not stop. Tap to retry" : "\\u25a0 Stop"}</button>;
}

/** Shown while a chat reply is being written. */''')
swap(A, "        {stale && !finished &&", "        {!finished && <StopButton id={job.id} />}\n        {stale && !finished &&")

c = Path("web/app/bubbles.css")
c.write_text(c.read_text() + "\n.stopJob{background:#2c2b27;border:1px solid #70404a;color:#ffc6ca;border-radius:999px;padding:7px 16px;font-size:12px}\n")
