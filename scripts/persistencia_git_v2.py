"""Bounded retry of the SAME local commit; never repeats provider requests.

A lost push response is reconciled against remote main. Never rebase, force,
or overwrite a divergent head. If the remote cannot be verified, fail closed.
"""
import re
import subprocess
import time
from transaccion_sondeo_v2 import git

SHA=re.compile(r"[0-9a-f]{40}")
TRANSIENT=("connection timed out","operation timed out","connection reset",
           "could not resolve host","failed to connect","remote end hung up",
           "the requested url returned error: 502","the requested url returned error: 503",
           "the requested url returned error: 504","early eof","rpc failed","http/2 stream")

def remote_git(root,*args):
    return subprocess.check_output(
        ["git","-C",str(root),*args],text=True,stderr=subprocess.PIPE,timeout=30
    ).strip()

def transient(exc):
    if isinstance(exc,subprocess.TimeoutExpired):return True
    if isinstance(exc,subprocess.CalledProcessError):
        message=str(exc.stderr or "").lower()
        # Explicit conflicts and authentication errors are never transient.
        if any(s in message for s in ("non-fast-forward","fetch first","authentication failed","permission denied","403","401")):
            return False
        return any(s in message for s in TRANSIENT)
    return False

def remote_head(root,run):
    value=run(root,"ls-remote","--exit-code","origin","refs/heads/main").split()
    if len(value)!=2 or not SHA.fullmatch(value[0]) or value[1]!="refs/heads/main":
        raise RuntimeError("unverified remote main")
    return value[0]

def push_confirmed(root,*,run=remote_git,sleep=time.sleep,local_git=git):
    local=local_git(root,"rev-parse","HEAD")
    parents=local_git(root,"rev-list","--parents","-n","1","HEAD").split()
    if len(parents)!=2 or parents[0]!=local or not all(SHA.fullmatch(x) for x in parents):
        raise RuntimeError("unexpected local commit ancestry")
    parent=parents[1]
    for attempt in range(1,4):
        try:
            current=remote_head(root,run)
            if current==local:
                print("V2_GIT_PERSIST confirmed_existing",flush=True)
                return
            if current!=parent:
                raise RuntimeError("remote main moved; refusing retry")
            if local_git(root,"rev-parse","HEAD")!=local:
                raise RuntimeError("local commit changed; refusing retry")
            run(root,"push","origin","HEAD:main")
            print("V2_GIT_PERSIST accepted",flush=True)
            return
        except (subprocess.TimeoutExpired,subprocess.CalledProcessError) as exc:
            if not transient(exc):raise
            print(f"V2_GIT_PERSIST transient attempt={attempt}/3",flush=True)
            if attempt<3:sleep(2*attempt)
    # A third push may have succeeded despite its lost response.
    if remote_head(root,run)==local:
        print("V2_GIT_PERSIST confirmed_after_timeout",flush=True)
        return
    raise RuntimeError("Git persistence unconfirmed after three attempts; preserve HTTP hold")
