"""Read a local Docker Engine over Unix sockets, without loading CLI contexts or project config."""
import http.client
import json
from pathlib import Path
import re
import signal
import socket
import sys
from urllib.parse import urlencode


class Local(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(5)
        self.sock.connect(str(self.endpoint))


def get(endpoint, route, log=False):
    conn = Local("localhost")
    conn.endpoint = endpoint
    try:
        conn.request("GET", route)
        res = conn.getresponse()
        if res.status != 200:
            raise ValueError(f"Docker Engine HTTP {res.status}")
        cap = 131072 if log else 1048576
        body = res.read(cap + 1)
        if len(body) > cap:
            raise ValueError("Docker response too large")
        return body if log else json.loads(body)
    except http.client.HTTPException as error:
        raise ValueError("Invalid Docker response") from error
    finally:
        conn.close()


def logs(raw, tty, lines):
    if not tty:
        data = bytearray()
        offset = 0
        while offset < len(raw):
            header = raw[offset:offset+8]
            size = int.from_bytes(header[4:], "big")
            if (len(header) != 8 or header[:4] not in (b"\1\0\0\0", b"\2\0\0\0")
                    or offset + 8 + size > len(raw)):
                raise ValueError("Invalid log frame")
            offset += 8
            data.extend(raw[offset:offset+size])
            offset += size
        raw = data
    text = raw.decode("utf-8", "replace")
    if "PRIVATE KEY" in text.upper():
        raise ValueError("Sensitive log material")
    rows = text.splitlines()
    selected = rows[-lines:]
    result = []
    for line in selected:
        line = re.sub(r"\x1b\[[0-9;]*[a-zA-Z]", "", line)
        line = re.sub(r"[\x00-\x1f\x7f-\x9f]", "", line)
        if re.search(r"(?i)auth|bearer|password|passwd|cookie|secret|token|api.?key|://[^/ ]+@|sk-|private key", line):
            line = "[filtered]"
        result.append(line[:200])
    return {"lines": result, "truncated": len(rows) > lines or any(len(x) > 200 for x in selected)}


def timeout(*_):
    raise TimeoutError("Docker inspection timed out")


def run(req):
    project, mode = req.get("project"), req.get("mode")
    if not re.fullmatch("[a-z0-9][a-z0-9_-]{0,62}", project):
        raise ValueError("Invalid project")
    engine = req.get("engine", "local")
    if engine not in ("local", "colima"):
        raise ValueError("Unsupported local Docker socket")
    allowed = {"project", "mode", "engine"}
    if mode in ("logs", "detail"):
        allowed.update(("service", "container"))
        if not re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}", req["service"]):
            raise ValueError("Invalid service")
        if "container" in req and not re.fullmatch("[a-f0-9]{12}", req["container"]):
            raise ValueError("Expected a 12-character container ID from status")
        if mode == "logs":
            allowed.add("lines")
            if type(req.get("lines")) is not int or not 1 <= req["lines"] <= 100:
                raise ValueError("Invalid line limit")
    elif mode != "status":
        raise ValueError("Unsupported operation")
    if set(req) - allowed:
        raise ValueError("Unexpected request fields")
    if not hasattr(signal, "SIGALRM"):
        raise ValueError("Requires POSIX")
    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(15)
    paths = [Path.home() / ".docker/run/docker.sock", Path("/var/run/docker.sock")]
    if engine == "colima":
        paths = [Path.home() / ".colima/default/docker.sock"]
    endpoint = next((p for p in paths if p.is_socket()), None)
    if not endpoint:
        raise ValueError("Local Docker socket unavailable")
    version = get(endpoint, "/version")["ApiVersion"]
    if not re.fullmatch(r"1\.[0-9]{2,3}", version):
        raise ValueError("Unsupported Docker Engine version")
    base = "/v" + version + "/containers/"
    prefix = "com.docker.compose.project"
    service = "com.docker.compose.service"
    labels = {prefix: project, prefix + ".working_dir": str(Path.cwd().resolve())}
    if mode != "status":
        labels[service] = req["service"]
    filters = {"label": [f"{k}={v}" for k, v in labels.items()]}
    items = get(endpoint, base + "json?" + urlencode({"all": 1, "filters": json.dumps(filters)}))
    def matches(attrs):
        return (isinstance(attrs, dict) and all(attrs.get(k) == v for k, v in labels.items())
                and str(attrs.get("com.docker.compose.oneoff", "false")).lower() == "false"
                and re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}", attrs.get(service, "")))

    targets = [item for item in items if matches(item.get("Labels"))
               and re.fullmatch("[0-9a-f]{64}", item["Id"])
               and item["Id"].startswith(req.get("container", ""))]
    if mode == "status":
        targets.sort(key=lambda item: (item["Labels"][service], item["Id"]))
        return {"containers": [{"id": item["Id"][:12], "service": item["Labels"][service],
                                "replica": item["Labels"].get("com.docker.compose.container-number", "")[:8],
                                "state": item["State"][:32], "status": item["Status"][:120]}
                               for item in targets[:50]], "truncated": len(targets) > 50}
    if len(targets) != 1:
        raise ValueError("Expected one matching container. Check status and specify its 12-character ID.")
    target = base + targets[0]["Id"]
    detail = get(endpoint, target + "/json")
    if detail["Id"] != targets[0]["Id"] or not matches(detail["Config"]["Labels"]):
        raise ValueError("Container identity or labels changed")
    identity = {"id": detail["Id"][:12], "service": req["service"]}
    if mode == "detail":
        state = detail["State"]
        health = state.get("Health", {}).get("Status")
        if (health not in (None, "none", "starting", "healthy", "unhealthy")
                or type(detail["RestartCount"]) is not int or type(state["OOMKilled"]) is not bool
                or type(state["ExitCode"]) is not int):
            raise ValueError("Invalid container status")
        return {**identity, "state": state["Status"][:32], "health": health,
                "restarts": detail["RestartCount"], "oomKilled": state["OOMKilled"],
                "exitCode": state["ExitCode"] if state["Status"] in ("dead", "exited") else None}
    tty = detail["Config"]["Tty"]
    if type(tty) is not bool:
        raise ValueError("Invalid TTY setting")
    n = req["lines"]
    body = get(endpoint, target + f"/logs?stdout=1&stderr=1&tail={n}&follow=0", True)
    return {**identity, **logs(body, tty, n)}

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
