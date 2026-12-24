import ipaddress
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import signal
import subprocess
import sys
import time


def command(argv, env, cap):
    if os.name != "posix":
        raise ValueError("Requires POSIX")
    program = shutil.which(argv[0])
    if not program or not Path(program).is_absolute() or Path(program).resolve().is_relative_to(Path.cwd().resolve()):
        raise ValueError("Install a trusted " + argv[0] + " outside the project")
    deadline = time.monotonic() + 20
    with subprocess.Popen([program, *argv[1:]], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, env=env, start_new_session=True,
                          cwd=Path.home()) as proc, selectors.DefaultSelector() as selector:
        try:
            data, errors = bytearray(), bytearray()
            selector.register(proc.stdout, selectors.EVENT_READ, data)
            selector.register(proc.stderr, selectors.EVENT_READ, errors)
            while selector.get_map():
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not (events := selector.select(remaining)):
                    raise TimeoutError("Operation timed out")
                for key, _ in events:
                    chunk = os.read(key.fd, 8192)
                    if not chunk:
                        selector.unregister(key.fileobj)
                        continue
                    key.data.extend(chunk)
                    if len(key.data) > (cap if key.data is data else 8192):
                        raise ValueError("Response too large")
            code = proc.wait(timeout=max(0, deadline-time.monotonic()))
            if code:
                if code == 255:
                    diagnostic = errors.lower()
                    for marker, reason in [
                        (b"host key verification failed", "Host key not trusted or changed"),
                        (b"permission denied", "Public key authentication denied"),
                        (b"connection refused", "Connection refused"),
                        (b"timed out", "Connection timed out"),
                        (b"could not resolve", "Hostname resolution failed"),
                    ]:
                        if marker in diagnostic:
                            raise ValueError(reason)
                    raise ValueError("SSH session failed or disconnected")
                raise ValueError("Remote check failed or unavailable")
            return data.decode("utf-8")
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("Operation timed out") from exc
        finally:
            if proc.returncode is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass


CHECKS = {"system": "uname -sr", "load": "uptime", "disk": "df -Pk /"}


def arguments(req):
    service = req.get("check") == "service"
    if set(req) != ({"host", "port", "user", "check"} | ({"service"} if service else set())):
        raise ValueError("Invalid SSH request")
    host, port, user = req["host"], req["port"], req["user"]
    if (not isinstance(host, str) or len(host) > 253
            or not all(re.fullmatch("[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", p)
                       for p in host.split(".")) or not re.fullmatch("[a-zA-Z_][a-zA-Z0-9_-]{0,31}", user)
            or type(port) is not int or not 1 <= port <= 65535 or (not service and req["check"] not in CHECKS)):
        raise ValueError("Invalid SSH target or check")
    if re.fullmatch(r"[0-9.]+", host):
        ipaddress.IPv4Address(host)
    if service:
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}\.service", req["service"]):
            raise ValueError("Invalid service name")
        check = "systemctl show --no-pager --property=LoadState,ActiveState,SubState,Result -- " + req["service"]
    else:
        check = CHECKS[req["check"]]
    return ["ssh", "-F", "/dev/null", "-T", "-a", "-x", "-n",
            "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oUpdateHostKeys=no",
            "-oClearAllForwardings=yes", "-oPreferredAuthentications=publickey",
            "-oConnectTimeout=8", "-oConnectionAttempts=1", "-oControlMaster=no",
            "-p", str(port), "-l", user, host, check]


def run(req):
    env = {k: os.environ[k] for k in ("HOME", "PATH", "SSH_AUTH_SOCK") if k in os.environ}
    env["LC_ALL"] = "C"
    result = command(arguments(req), env, 4096)
    lines = result.splitlines()
    if not lines or len(lines) > 10 or re.search(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", result):
        raise ValueError("Unexpected SSH output")
    if req["check"] == "service":
        status = {}
        for line in lines:
            field, _, value = line.partition("=")
            if (field not in ("ActiveState", "SubState", "LoadState", "Result") or field in status
                    or not re.fullmatch("[a-z0-9-]{1,48}", value)):
                raise ValueError("Unexpected service response")
            status[field] = value
        if not {"LoadState", "ActiveState", "SubState"} <= status.keys():
            raise ValueError("Incomplete service response")
        return {**req, "status": status}
    return {**req, "lines": lines}

if __name__ == "__main__":
    try:
        payload = sys.stdin.buffer.read(4097)
        if len(payload) > 4096:
            raise ValueError("Request too large")
        request = json.loads(payload)
        if not isinstance(request, dict):
            raise ValueError("Expected an object")
        print(json.dumps(run(request), ensure_ascii=False, allow_nan=False))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError, RuntimeError) as error:
        print(json.dumps({"error": str(error)[:200]}), file=sys.stderr)
        sys.exit(1)
