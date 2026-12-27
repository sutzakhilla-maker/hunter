"""Container limits for running untrusted target code. Self-repair cannot change this file."""
import os, subprocess, time, uuid

IMAGE = "hunter-sandbox"

def docker(work, command, network=False, timeout=1800):
    """Run a command in the sandbox. The API key is never passed in."""
    name = "hunt-" + uuid.uuid4().hex[:8]
    args = ["docker", "run", "--rm", "--name", name, "--user", f"{os.getuid()}:{os.getgid()}",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "4096",
            "-v", f"{work}:/work", "-w", "/work", "-e", "HOME=/work/.h", "-e", "CARGO_HOME=/work/.h/cargo"]
    if not network:
        args += ["--network", "none", "-e", "CARGO_NET_OFFLINE=true"]
    p = subprocess.Popen(args + [IMAGE, "bash", "-c", command], stdout=subprocess.PIPE,
                         stderr=subprocess.STDOUT, text=True, errors="replace")
    used = 0.0
    while True:
        started = time.monotonic()
        try:
            out = p.communicate(timeout=5)[0]
            return p.returncode, out
        except subprocess.TimeoutExpired:
            # Each step counts for at most 5s, so a long pause costs almost nothing.
            used += min(time.monotonic() - started, 5)
            if used >= timeout:
                subprocess.run(["docker", "kill", name], capture_output=True)
                p.kill()
                p.communicate()
                return 124, "TIMEOUT"
