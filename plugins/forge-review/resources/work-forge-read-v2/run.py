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
                          stderr=subprocess.DEVNULL, env=env, start_new_session=True,
                          cwd=Path.home()) as proc, selectors.DefaultSelector() as selector:
        try:
            selector.register(proc.stdout, selectors.EVENT_READ)
            data = bytearray()
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not selector.select(remaining):
                    raise TimeoutError("Operation timed out")
                chunk = os.read(proc.stdout.fileno(), 8192)
                if not chunk:
                    break
                data.extend(chunk)
                if len(data) > cap:
                    raise ValueError("Response too large")
            if proc.wait(timeout=max(0, deadline-time.monotonic())):
                raise ValueError("Remote check failed. Verify target, trust, access and CLI setup.")
            return data.decode("utf-8")
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("Operation timed out") from exc
        finally:
            if proc.returncode is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass


def api(github, path):
    program, domain = ("gh", "github.com") if github else ("glab", "gitlab.com")
    env = {key: value for key, value in os.environ.items()
           if key in {"HOME", "PATH", "XDG_CONFIG_HOME", "LANG"}
           or key in ({"GH_TOKEN", "GITHUB_TOKEN", "GH_CONFIG_DIR"} if github
                       else {"GITLAB_TOKEN", "GLAB_TOKEN", "GLAB_CONFIG_DIR"})}
    env.update(GH_PROMPT_DISABLED="1", GH_NO_UPDATE_NOTIFIER="1", NO_COLOR="1", GLAB_CHECK_UPDATE="false")
    args = [program, "api", "--hostname", domain, "--method", "GET", path]
    result = json.loads(command(args, env, 1048576))
    if not isinstance(result, dict):
        raise ValueError("Expected an API object")
    return result


def short(value):
    if not isinstance(value, str):
        raise ValueError("Missing text in response")
    return re.sub(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]", " ", value)[:240]


def count(value):
    if type(value) is not int or value < 0:
        raise ValueError("Invalid result count")
    return value


def change_version(data, github):
    if github:
        return (data["number"], data["head"]["sha"], data["head"].get("ref"),
                data["base"]["ref"], data["base"].get("sha"))
    return (data["iid"], data["sha"], data.get("source_branch"), data["target_branch"],
            (data.get("diff_refs") or {}).get("base_sha"))


def run(req):
    if set(req) - {"sha"} != {"platform", "repo", "kind", "number"}:
        raise ValueError("Invalid parameters")
    github = req["platform"] == "github"
    repo, number = req["repo"], req["number"]
    change = req["kind"] == "change"
    if "sha" in req and (not change or not re.fullmatch("[a-f0-9]{40}|[a-f0-9]{64}", req["sha"])):
        raise ValueError("Expected a full change commit id")
    parts = repo.split("/")
    if ((not github and req["platform"] != "gitlab") or (not change and req["kind"] != "issue")
            or type(number) is not int or not 1 <= number <= 2147483647
            or not 2 <= len(parts) <= (2 if github else 8)
            or any(not re.fullmatch("[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}", p) or p.endswith(".") for p in parts)):
        raise ValueError("Invalid target")
    base = "repos/" + repo if github else "projects/" + repo.replace("/", "%2F")
    kind = ("pulls" if github else "merge_requests") if change else "issues"
    path = f"{base}/{kind}/{number}"
    data = api(github, path)
    if data["number" if github else "iid"] != number or (not change and "pull_request" in data):
        raise ValueError("Check the target type and number")
    result = {**req, "title": short(data["title"]), "state": short(data["state"])}
    if not change:
        return result
    revision = change_version(data, github)
    _, sha, source, target, _ = revision
    if not re.fullmatch("[a-f0-9]{40}|[a-f0-9]{64}", sha):
        raise ValueError("Unexpected commit id")
    if req.get("sha", sha) != sha:
        raise ValueError("Head commit differs from the requested revision. Review the new commit first.")
    result.update(sha=sha, source=short(source) if source else None, target=short(target))
    if github:
        summary = api(True, base + "/commits/" + sha + "/status")
        if summary["sha"] != sha:
            raise ValueError("CI commit changed")
        result["commitStatus"] = short(summary["state"]) if count(summary["total_count"]) else None
        checks = api(True, base + "/commits/" + sha + "/check-runs?per_page=30")
        rows = checks["check_runs"]
        if (not isinstance(rows, list) or count(checks["total_count"]) < len(rows)
                or any(row["head_sha"] != sha for row in rows)):
            raise ValueError("Unexpected check runs")
        result["checks"] = [{"name": short(row["name"]), "status": short(row["status"]),
                             "conclusion": short(row["conclusion"]) if row["conclusion"] else None}
                            for row in rows[:30]]
        result["truncated"] = checks["total_count"] > len(result["checks"])
        result["visibleChecks"] = len(result["checks"])
        result["reportedChecks"] = checks["total_count"]
    current = api(github, path)
    if change_version(current, github) != revision:
        raise ValueError("Commit or branch changed during review. Discard these results and verify again.")
    result.update(title=short(current["title"]), state=short(current["state"]),
                  draft=current.get("draft") if type(current.get("draft")) is bool else None,
                  merged=bool(current.get("merged_at")))
    if github:
        for key in ("additions", "deletions", "changed_files"):
            if key in current:
                result[key] = count(current[key])
    else:
        pipeline = current.get("head_pipeline") or {}
        result["pipeline"] = short(pipeline["status"]) if pipeline.get("sha") == sha else None
        result["pipelineRevision"] = ("matching" if result["pipeline"] else
                                      "different" if pipeline else "unavailable")
    return result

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
