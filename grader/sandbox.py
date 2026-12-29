"""Starts worker.py in isolation and collects what it writes.

Two drivers:

docker  The production boundary. No network, read-only root, non-root user, all
        capabilities dropped, and hard CPU, memory and process limits.
local   For development on your own machine. A separate process with a wall-clock
        timeout, a memory cap, no child processes, a scrubbed environment, a static
        import check and an audit hook. It stops accidents and casual mischief. It
        is NOT a security boundary, and the API refuses to use it in production.
"""
import json
import os
import subprocess
import sys
import sysconfig
import tempfile
import threading
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_OUTPUT = 48 * 1024 * 1024
IMAGE = os.environ.get("SANDBOX_IMAGE", "ml-lab-sandbox")


def _limit_windows(proc, memory_mb):
    """Put the process in a job object: capped memory, one process only."""
    import ctypes
    from ctypes import wintypes as w

    class Basic(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", w.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", w.DWORD),
                    ("Affinity", ctypes.c_size_t), ("PriorityClass", w.DWORD), ("SchedulingClass", w.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("Basic", Basic), ("Io", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t)]

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = w.HANDLE
    k.CreateJobObjectW.argtypes = [ctypes.c_void_p, w.LPCWSTR]
    k.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
    k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    job = k.CreateJobObjectW(None, None)
    info = Extended()
    # ACTIVE_PROCESS | PROCESS_MEMORY | KILL_ON_JOB_CLOSE
    info.Basic.LimitFlags = 0x8 | 0x100 | 0x2000
    info.Basic.ActiveProcessLimit = 1
    info.ProcessMemoryLimit = memory_mb * 1024 * 1024
    if not (job and k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info))
            and k.AssignProcessToJobObject(job, int(proc._handle))):
        proc.kill()
        raise OSError(ctypes.get_last_error(), "could not apply sandbox limits")
    return lambda: k.CloseHandle(w.HANDLE(job))


def _limit_posix(memory_mb, seconds):
    def apply():
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (memory_mb * 4 * 2**20,) * 2)  # virtual, so generous
        resource.setrlimit(resource.RLIMIT_CPU, (int(seconds) + 2,) * 2)
        resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    return apply


def _start_local(memory_mb, seconds, cwd):
    exe = getattr(sys, "_base_executable", None) or sys.executable  # a venv launcher would be a 2nd process
    packages = "|".join({sysconfig.get_path("purelib"), sysconfig.get_path("platlib")})
    env = {"OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1", "MKL_NUM_THREADS": "1",
           "PYTHONDONTWRITEBYTECODE": "1", "TEMP": cwd, "TMP": cwd, "HOME": cwd}
    if os.name == "nt":
        root = os.environ["SYSTEMROOT"]
        env |= {"SYSTEMROOT": root, "PATH": os.path.join(root, "System32")}
    # -I drops the script folder from sys.path, so pass the grader folder along with the packages.
    cmd = [exe, "-I", "-S", "-B", os.path.join(HERE, "worker.py"), packages + "|" + HERE]
    extra = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else \
            {"preexec_fn": _limit_posix(memory_mb, seconds), "start_new_session": True}
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         cwd=cwd, env=env, **extra)
    # The worker is blocked on stdin here, so limits are in force before it sees any learner code.
    cleanup = _limit_windows(p, memory_mb) if os.name == "nt" else (lambda: None)
    return p, p.kill, cleanup


def _start_docker(memory_mb, seconds, cwd):
    name = "mllab-" + uuid.uuid4().hex
    cmd = ["docker", "run", "--rm", "-i", "--name", name, "--network", "none", "--read-only",
           "--tmpfs", "/tmp:rw,noexec,nosuid,size=16m", "--memory", f"{memory_mb}m",
           "--memory-swap", f"{memory_mb}m", "--cpus", "1", "--pids-limit", "32", "--cap-drop", "ALL",
           "--security-opt", "no-new-privileges", "--user", "65534:65534", "--ulimit", "nofile=128", IMAGE]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def stop():
        subprocess.run(["docker", "kill", name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        p.kill()
    return p, stop, lambda: None


def run(code, calls, *, torch=False, seconds=5.0, memory_mb=768):
    """Returns (messages, status) with status one of ok, timeout, crashed, output_limit."""
    driver = os.environ.get("SANDBOX_DRIVER", "local")
    if driver not in ("local", "docker"):
        raise RuntimeError(f"unknown SANDBOX_DRIVER {driver!r}")
    start = _start_docker if driver == "docker" else _start_local
    with tempfile.TemporaryDirectory(prefix="mllab-", ignore_cleanup_errors=True) as cwd:
        p, stop, cleanup = start(memory_mb, seconds, cwd)
        state = {"status": "ok"}

        def expire():
            state["status"] = "timeout"
            stop()

        startup = threading.Timer(60, expire)  # importing torch is slow and is not the learner's fault
        startup.start()
        timer = None
        drain = threading.Thread(target=lambda: state.__setitem__("stderr", p.stderr.read(20000)), daemon=True)
        drain.start()
        messages, size = [], 0
        try:
            try:
                p.stdin.write(json.dumps({"code": code, "calls": calls, "torch": torch}).encode())
                p.stdin.close()
            except OSError:
                pass
            while line := p.stdout.readline(MAX_OUTPUT + 1):
                size += len(line)
                if size > MAX_OUTPUT:
                    state["status"] = "output_limit"
                    stop()
                    break
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(msg, dict):
                    continue
                if msg.get("ready") and timer is None:
                    startup.cancel()
                    timer = threading.Timer(seconds, expire)
                    timer.start()
                else:
                    messages.append(msg)
            p.wait(10)
        finally:
            startup.cancel()
            if timer:
                timer.cancel()
            if p.poll() is None:
                stop()
                p.wait()
            cleanup()
            drain.join(2)
        if state["status"] == "ok" and p.returncode != 0:
            state["status"] = "crashed"
        if timer is None and state["status"] != "ok":
            raise RuntimeError("sandbox failed to start: " + state.get("stderr", b"").decode(errors="replace")[-800:])
        return messages, state["status"]
