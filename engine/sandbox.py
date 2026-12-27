"""Container limits for running untrusted target code. Self-repair cannot change this file."""
import os, subprocess, uuid

IMAGE = "hunter-sandbox"

def docker(work, command, network=False, timeout=1800):
    """Run a command in the sandbox. The API key is never passed in."""
    name = "hunt-" + uuid.uuid4().hex[:8]
    args = ["docker", "run", "--rm", "--name", name, "--user", f"{os.getuid()}:{os.getgid()}",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "4096",
            "-v", f"{work}:/work", "-w", "/work", "-e", "HOME=/work/.h", "-e", "CARGO_HOME=/work/.h/cargo"]
    if not network:
        args += ["--network", "none", "-e", "CARGO_NET_OFFLINE=true"]
    try:
        p = subprocess.run(args + [IMAGE, "bash", "-c", command], capture_output=True, text=True,
                           errors="replace", timeout=timeout)
        return p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired:
        subprocess.run(["docker", "kill", name], capture_output=True)
        return 124, "TIMEOUT"
