"""Opt-in local Colima check. Only creates the named throwaway app and image."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid

# Linux arm64 fixture. With an extra argument, stay alive for the health check.
PROGRAM = r"""
.text
.global _start
_start:
  mov x0, #1
  adr x1, message
  mov x2, #length
  mov x8, #64
  svc #0
  ldr x3, [sp]
  cmp x3, #1
  b.eq done
  adr x0, duration
  mov x1, #0
  mov x8, #101
  svc #0
done:
  mov x0, #0
  mov x8, #93
  svc #0
message:
  .ascii "ready\ntoken=sample\ntotal=104\n"
.equ length, . - message
.balign 8
duration:
  .quad 60, 0
"""


def verify(folder, script):
    name = "rpiqa" + uuid.uuid4().hex[:16]
    socket = Path.home() / ".colima/default/docker.sock"
    if not socket.is_socket():
        raise RuntimeError("Start a local arm64 Colima default profile before this optional check")
    env = {"PATH": os.environ["PATH"], "HOME": str(Path.home()), "DOCKER_HOST": "unix://" + str(socket),
           "DOCKER_CONFIG": str(folder / "config"), "TMPDIR": str(folder)}
    (folder / "config").mkdir()

    def run(*args, data=None, check=True):
        return subprocess.run(args, input=data, cwd=folder, env=env, capture_output=True,
                              check=check, timeout=45)

    def skill(mode, success=True, **args):
        request = {"mode": mode, "engine": "colima", "project": name, **args}
        result = run(sys.executable, "-I", script, data=json.dumps(request).encode(), check=False)
        assert result.returncode == (0 if success else 1), result.stderr[:300]
        return json.loads(result.stdout if success else result.stderr)

    arch = run("docker", "version", "--format", "{{.Server.Arch}}").stdout.strip()
    if arch != b"arm64":
        raise RuntimeError("This fixture needs a Linux arm64 engine")
    (folder / "sample.s").write_text(PROGRAM)
    run("clang", "--target=aarch64-linux-gnu", "-c", "sample.s", "-o", "sample.o")
    run("ld.lld", "-static", "-e", "_start", "sample.o", "-o", "sample")
    with tarfile.open(folder / "fixture.tar", "w") as archive:
        archive.add(folder / "sample", arcname="sample")
    image = name + ":only"
    service = {"image": image, "command": ["/sample"], "network_mode": "none",
               "read_only": True, "user": "65534:65534", "cap_drop": ["ALL"], "pull_policy": "never"}
    tty = {**service, "tty": True, "command": ["/sample", "run"],
           "healthcheck": {"test": ["CMD", "/sample"], "interval": "1s", "timeout": "2s", "retries": 3}}
    (folder / "compose.yaml").write_text(json.dumps({"services": {"worker": service, "tty": tty}}))
    compose = ("docker-compose", "--project-name", name, "--file", "compose.yaml")
    query = ("docker", "ps", "-aq", "--filter", f"label=com.docker.compose.project={name}")
    if run(*query).stdout.strip() or run("docker", "image", "ls", "-q", image).stdout.strip():
        raise RuntimeError("Test resource name already in use")
    print("Creating disposable local Compose project", name, flush=True)
    run("docker", "import", "-", image, data=(folder / "fixture.tar").read_bytes())
    try:
        try:
            run(*compose, "up", "--no-build", "--pull", "never", "--scale", "worker=2", "-d")
            ids = run(*query).stdout.decode().splitlines()
            assert len(ids) == 3, ids
            workers = run(*query, "--filter", "label=com.docker.compose.service=worker").stdout.decode().splitlines()
            assert len(workers) == 2 and run("docker", "wait", *workers).stdout.split() == [b"0"] * 2
            status = skill("status")
            assert not status["truncated"] and len(status["containers"]) == 3, status
            workers = [c for c in status["containers"] if c["service"] == "worker"]
            assert {c["replica"] for c in workers} == {"1", "2"}, workers
            assert "Expected one" in skill("logs", False, service="worker", lines=3)["error"]
            for container in status["containers"]:
                target = {"service": container["service"], "container": container["id"]}
                detail = skill("detail", **target)
                if container["service"] == "tty":
                    deadline = time.monotonic() + 12
                    while detail["health"] == "starting" and time.monotonic() < deadline:
                        time.sleep(0.5)
                        detail = skill("detail", **target)
                    assert detail["state"] == "running" and detail["exitCode"] is None, detail
                    assert detail["health"] == "healthy" and detail["restarts"] == 0, detail
                else:
                    assert detail["state"] == "exited" and detail["exitCode"] == 0 and detail["health"] is None
                logs = skill("logs", lines=3, **target)
                assert logs["lines"] == ["ready", "[filtered]", "total=104"], logs
            assert "error" in skill("detail", False, service="tty", container=workers[0]["id"])
            another = folder / "different"
            another.mkdir()
            wrong = subprocess.run([sys.executable, "-I", script], env=env, cwd=another,
                                   input=json.dumps(dict(mode="status", engine="colima", project=name)),
                                   capture_output=True, text=True, check=True, timeout=20)
            assert not json.loads(wrong.stdout)["containers"]
            print("Verified Compose labels, directory, replicas, health, exit codes and both log formats")
        finally:
            run(*compose, "down", "--timeout", "2")
            assert not run(*query).stdout.strip()
    finally:
        run("docker", "image", "rm", image)
        assert not run("docker", "image", "ls", "-q", image).stdout.strip()
        print("Removed fixture image", image)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--script", type=Path, default=Path(__file__).resolve().parents[2] /
                        "plugins/docker-manager/resources/work-compose-read-v2/run.py")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix="workrpi-compose-", dir="/tmp") as directory:
            verify(Path(directory).resolve(), args.script.resolve(strict=True))
    except subprocess.CalledProcessError as error:
        print(error.stderr[:800], file=sys.stderr)
        raise
