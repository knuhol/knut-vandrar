"""Verify CI evidence, issue signed feature receipts and check a release without storing pixels."""

import base64
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import urlencode

CHECK = "Visual acceptance"
MARKER = "<!-- kv-visual-v1 "
WORKFLOW = ".github/workflows/ci.yml"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def api(path, body=None, *, token=None, binary=False):
    command = ["gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}"]
    data = None
    if body is not None:
        command.extend(["--input", "-"])
        data = json.dumps(body).encode()

    env = os.environ.copy()
    if token:
        env["GH_TOKEN"] = token

    result = subprocess.check_output(command, input=data, env=env)
    if binary:
        return result

    return json.loads(result)


def pages(path):
    separator = "?"
    if "?" in path:
        separator = "&"

    page = 1
    while True:
        rows = api(f"{path}{separator}per_page=100&page={page}")
        yield from rows
        if len(rows) < 100:
            return

        page += 1


def digest(data):
    return hashlib.sha256(data).hexdigest()


def capture_states(archive, side, report):
    capture = json.loads(archive.read(f"{side}/capture.json"))
    require("failure" not in capture and capture["browser"] == report["chromium"], "Bad capture")
    states = capture["states"]
    images = {
        name for name in archive.namelist() if name.startswith(side + "/") and name.endswith(".png")
    }
    require(images == {f"{side}/{key}.png" for key in states}, "Screenshot inventory mismatch")
    require(states.keys() == report["states"].keys(), "Missing comparison state")

    return states


def evidence(archive, base, candidate, paired):
    """Read data only. Never unpack PR files or run an artifact."""
    # The publisher runs on a separate runner without image libraries or PR artifacts.
    from PIL import Image
    from tools.tests.visual.pixels import DELTA, LIMIT, compare_png, state_regions

    report = json.loads(archive.read("report.json"))
    require("failure" not in report and report["candidate"] == candidate, "Failed or stale capture")
    require(report["matrix"] == "pr" and {390, 1440} <= set(report["widths"]), "Wrong matrix")
    require(
        report["channelDelta"] == DELTA and report["regionFraction"] == LIMIT, "Changed budgets"
    )
    require(report["candidateFonts"] and report["chromium"], "Missing browser or fonts")
    if not paired:
        require(report["base"] is None and report["reviewRequired"] == [], "Unexpected comparison")
        return {"changes": [], "pairs": {}}

    require(report["base"] == base and report["states"] and report["baseFonts"], "Missing baseline")
    left = capture_states(archive, "base", report)
    right = capture_states(archive, "candidate", report)
    changes = []
    pairs = {}
    if report["baseFonts"] != report["candidateFonts"]:
        changes.append("fonts")

    pairs["fonts"] = [
        digest(json.dumps(report[key]).encode()) for key in ("baseFonts", "candidateFonts")
    ]
    for key, claimed in report["states"].items():
        require(re.fullmatch(r"[a-z0-9-]+", key) and key != "fonts", "Invalid capture name")
        before = archive.read(f"base/{key}.png")
        after = archive.read(f"candidate/{key}.png")
        measured, diff = compare_png(
            io.BytesIO(before),
            io.BytesIO(after),
            state_regions(left[key], right[key]),
            expected_size=left[key]["size"],
        )
        require(measured == claimed, f"Reported pixels disagree with screenshots for {key}")
        if any(row["ratio"] > LIMIT for row in measured.values()):
            changes.append(key)

        pairs[key] = [digest(before), digest(after)]
        if key in changes or "fonts" in changes:
            data = archive.read(f"differences/{key}.png")
            with Image.open(io.BytesIO(data), formats=["PNG"]) as highlighted:
                require(
                    highlighted.size == diff.size
                    and highlighted.mode == diff.mode
                    and highlighted.tobytes() == diff.tobytes(),
                    f"Incorrect highlighted difference for {key}",
                )

    require(changes == report["reviewRequired"], "Inconsistent review request")

    return {"changes": changes, "pairs": pairs, "widths": report["widths"]}


def comparison(run, attempt, base, candidate):
    name = f"visual-{run}-{attempt}"
    (item,) = api(f"actions/runs/{run}/artifacts?name={name}")["artifacts"]
    require(not item["expired"] and item["name"] == name, "Missing visual artifact")
    data = api(f"actions/artifacts/{item['id']}/zip", binary=True)
    require(item["digest"] == "sha256:" + digest(data), "Artifact digest mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = archive.infolist()
        require(len(files) == len(set(archive.namelist())), "Duplicate evidence")
        require(sum(entry.file_size for entry in files) <= 128 * 1024**2, "Oversized evidence")
        result = evidence(archive, base, candidate, runtime_changed(base, candidate))

    return result | {"artifact": item["id"], "digest": item["digest"]}


def runtime_changed(base, candidate):
    return bool(
        git(
            "diff",
            "--name-only",
            base,
            candidate,
            "--",
            "frontend/src",
            "frontend/public",
            "frontend/next.config.mjs",
            "frontend/package.json",
            "frontend/tsconfig.json",
            "backend/src",
            "backend/alembic",
            "backend/pyproject.toml",
            "backend/constraints.txt",
            "maps",
            ".nvmrc",
            ".python-version",
            ".npmrc",
            "package.json",
            "package-lock.json",
            ":(exclude,glob)**/AGENTS.md",
            ":(exclude,glob)frontend/src/**/*.md",
            ":(exclude,glob)backend/**/*.md",
            ":(exclude,glob)maps/**/*.md",
        )
    )


def feature_pr(run):
    require(run["event"] == "pull_request" and run["path"] == WORKFLOW, "Unexpected CI source")
    require(run["conclusion"] == "success", "CI must pass first")
    source = run["head_repository"]
    query = urlencode(
        {
            "state": "open",
            "base": "dev",
            "head": source["owner"]["login"] + ":" + run["head_branch"],
        }
    )
    matches = [
        pr
        for pr in api("pulls?" + query)
        if pr["head"]["sha"] == run["head_sha"] and pr["head"]["repo"]["id"] == source["id"]
    ]
    (pr,) = matches
    require(pr["base"]["sha"] == api("git/ref/heads/dev")["object"]["sha"], "Base moved")

    return pr


def inspect(run):
    pr = feature_pr(run)
    base = pr["base"]["sha"]
    head = pr["head"]["sha"]
    merge = pr["merge_commit_sha"]
    # Fetch objects for comparisons only. The checkout and verifier stay on main.
    subprocess.run(
        ["git", "fetch", "--no-tags", "origin", f"refs/pull/{pr['number']}/merge"], check=True
    )
    require(git("rev-parse", "FETCH_HEAD") == merge, "PR merge changed")
    require(git("show", "-s", "--format=%P", merge) == f"{base} {head}", "Unexpected merge parents")
    workflow = git("rev-parse", f"{merge}:{WORKFLOW}")
    allowed = {git("rev-parse", f"HEAD:{WORKFLOW}"), os.environ.get("REVIEWED_CI_BLOB")}
    require(
        workflow in allowed, "Owner must verify the changed CI workflow before it can run the gate"
    )
    result = comparison(run["id"], run["run_attempt"], base, merge)
    record = {
        "repo": os.environ["GITHUB_REPOSITORY"],
        "pr": pr["number"],
        "base": base,
        "head": head,
        "merge": merge,
        "before": git("rev-parse", base + "^{tree}"),
        "after": git("rev-parse", merge + "^{tree}"),
        "ci": run["id"],
        "attempt": run["run_attempt"],
        "review": int(os.environ["GITHUB_RUN_ID"]),
        **result,
    }
    link = f"https://github.com/{record['repo']}/actions/runs/{run['id']}/artifacts/{result['artifact']}"
    with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as summary:
        print(
            f"## PR #{pr['number']}\n\nBase `{base}` → head `{head}` (tested `{merge}`)\n",
            file=summary,
        )
        print("Changed states and fonts —", ", ".join(result["changes"]) or "none", file=summary)
        print(f"\n[Download before, after, differences and report]({link})", file=summary)

    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as outputs:
        print("record=" + json.dumps(record, separators=(",", ":")), file=outputs)
        print("review=" + str(bool(result["changes"])).lower(), file=outputs)
        print("link=" + link, file=outputs)


def signed_message(record):
    return json.dumps(record, sort_keys=True, separators=(",", ":")).encode()


def signature(record, key, verify=None):
    """Use a separate Ed25519 key. No App credentials are involved in record storage."""
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        (root / "key").write_bytes(base64.b64decode(key, validate=True))
        (root / "message").write_bytes(signed_message(record))
        command = ["openssl", "pkeyutl", "-rawin", "-inkey", "key", "-in", "message"]
        if verify is None:
            data = subprocess.check_output([*command, "-sign"], cwd=root)
            return base64.b64encode(data).decode()

        (root / "signature").write_bytes(base64.b64decode(verify, validate=True))
        result = subprocess.run(
            [*command, "-verify", "-pubin", "-sigfile", "signature"],
            cwd=root,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )

        return result.returncode == 0


def authentic(record, proof):
    return any(signature(record, key, proof) for key in os.environ["VISUAL_PUBLIC_KEYS"].split())


def owner_review(reviews, owner):
    return any(
        item["state"] == "approved"
        and item["user"]["id"] == owner
        and any(env["name"] == "visual-review" for env in item["environments"])
        for item in reviews
    )


def publish(run, owner):
    record = json.loads(os.environ["RECORD"])
    pr = feature_pr(run)
    require(
        record["repo"] == os.environ["GITHUB_REPOSITORY"]
        and record["ci"] == run["id"]
        and record["review"] == int(os.environ["GITHUB_RUN_ID"])
        and record["pr"] == pr["number"]
        and record["base"] == pr["base"]["sha"]
        and record["head"] == pr["head"]["sha"]
        and record["merge"] == pr["merge_commit_sha"],
        "Stale PR or tested revision",
    )
    current = api(f"actions/runs/{run['id']}")
    require(
        current["run_attempt"] == record["attempt"] and current["conclusion"] == "success",
        "CI changed",
    )
    if record["changes"]:
        require(
            owner_review(api(f"actions/runs/{record['review']}/approvals"), owner),
            "Missing owner review",
        )
        record["owner"] = owner

    proof = signature(record, os.environ["VISUAL_SIGNING_KEY"])
    require(authentic(record, proof), "Signing key does not match the repository public keys")
    envelope = json.dumps([record, proof], separators=(",", ":"))
    summary = "Browser checks passed with no visual differences requiring review."
    if record["changes"]:
        summary = "Owner accepted " + ", ".join(record["changes"]) + "."

    url = f"https://github.com/{record['repo']}/actions/runs/{record['review']}"
    body = (
        f"**[Visual acceptance]({url})** for {record['head']}. {summary}\n\n{MARKER}{envelope} -->"
    )
    api(f"issues/{pr['number']}/comments", {"body": body})
    api(
        "check-runs",
        {
            "name": CHECK,
            "head_sha": record["merge"],
            "conclusion": "success",
            "details_url": url,
            "output": {"title": CHECK, "summary": summary},
        },
        token=os.environ["CHECK_TOKEN"],
    )


def receipt(pr, before, after, owner):
    for comment in pages(f"issues/{pr['number']}/comments"):
        author = comment["user"]
        if author["login"] != "github-actions[bot]" and author["id"] != owner:
            continue

        if MARKER not in comment["body"]:
            continue

        payload = comment["body"].split(MARKER, 1)[1].removesuffix(" -->")
        record, proof = json.loads(payload)
        if (
            record["repo"] == os.environ["GITHUB_REPOSITORY"]
            and record["pr"] == pr["number"]
            and record["base"] == pr["base"]["sha"]
            and record["head"] == pr["head"]["sha"]
            and record["before"] == before
            and record["after"] == after
            and (not record["changes"] or record.get("owner") == owner)
            and authentic(record, proof)
        ):
            return record

    raise ValueError(f"No valid visual receipt for PR #{pr['number']}")


def merged_pulls(branch):
    for pr in pages(f"pulls?state=closed&base={branch}&sort=updated&direction=desc"):
        if pr["merged_at"] and pr["base"]["ref"] == branch:
            yield pr


def released_head(event, candidate, base):
    if "pull_request" in event:
        pr = api(f"pulls/{event['number']}")
        require(
            pr["state"] == "open"
            and pr["base"]["ref"] == "main"
            and pr["base"]["sha"] == base
            and pr["head"]["sha"] == event["pull_request"]["head"]["sha"]
            and pr["merge_commit_sha"] == candidate,
            "Stale promotion",
        )
    else:
        require(event["ref"] == "refs/heads/main", "Expected a main push")
        pr = next(p for p in merged_pulls("main") if p["merge_commit_sha"] == candidate)
        require(pr["base"]["sha"] == base, "Unexpected pre-release revision")

    require(
        pr["head"]["ref"] == "dev"
        and pr["head"]["repo"]["full_name"] == os.environ["GITHUB_REPOSITORY"],
        "Expected a same-repository dev promotion",
    )
    head = pr["head"]["sha"]
    source = api(f"git/commits/{head}")
    require(
        source["tree"]["sha"] == git("rev-parse", candidate + "^{tree}"), "Promotion tree changed"
    )

    return head


def synchronized_feature(commit, pulls):
    # A reset can rebase a later squash after the previous promotion. Only the sync bot
    # rewrites dev. Match the original squash and still verify both trees in the receipt.
    require(
        commit["committer"]["email"] == "41898282+github-actions[bot]@users.noreply.github.com",
        "Expected an original squash or a dev synchronization commit",
    )
    for pr in pulls:
        original = api(f"git/commits/{pr['merge_commit_sha']}")
        if (
            original["tree"]["sha"] == commit["tree"]["sha"]
            and original["author"] == commit["author"]
            and original["message"] == commit["message"]
        ):
            return pr

    raise ValueError("Missing original squash for synchronized feature")


def feature_records(base, head, owner):
    # Walk the original dev history, including after GitHub has rebased the release onto main.
    commits = []
    while head != base:
        commit = api(f"git/commits/{head}")
        (parent,) = commit["parents"]
        commits.append((head, commit))
        head = parent["sha"]

    pending = set(dict(commits))
    features = {}
    for pr in merged_pulls("dev"):
        sha = pr["merge_commit_sha"]
        features[sha] = pr
        pending.discard(sha)

        if not pending:
            break

    before = git("rev-parse", base + "^{tree}")
    for sha, commit in reversed(commits):
        pr = features.get(sha)
        if not pr:
            pr = synchronized_feature(commit, features.values())

        after = commit["tree"]["sha"]
        yield receipt(pr, before, after, owner)
        before = after


def verify_changes(result, records):
    """Only carry changes through a continuous chain of reviewed renderings."""
    for key in result["changes"]:
        expected, final = result["pairs"][key]
        screen = re.fullmatch(r"(?:admin|public-(?:en|cs))-(\d+)-[a-z-]+", key)
        reviewed = False
        for record in records:
            if not record["pairs"]:
                continue

            if key not in record["pairs"]:
                # A later feature can introduce a new breakpoint. Earlier receipts cannot
                # advance its hash. The next observed image must still match exactly.
                require(
                    screen and int(screen[1]) not in {390, 1440, *record["widths"]},
                    f"Missing required capture for {key}",
                )
                continue

            before, after = record["pairs"][key]
            require(expected == before, f"Unmatched before image or fonts for {key}")
            expected = after
            if key in record["changes"]:
                reviewed = True

        require(reviewed and expected == final, f"Unaccepted release difference for {key}")


def release(event, owner):
    base = event.get("before")
    if "pull_request" in event:
        base = event["pull_request"]["base"]["sha"]

    candidate = os.environ["GITHUB_SHA"]
    head = released_head(event, candidate, base)
    result = comparison(
        os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"], base, candidate
    )
    if result["changes"]:
        verify_changes(result, list(feature_records(base, head, owner)))

    print("Release trees and visual changes verified.")


def main():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    owner = event["repository"]["owner"]["id"]
    action = sys.argv[1]
    if action == "release":
        release(event, owner)
        return

    require(os.environ["GITHUB_RUN_ATTEMPT"] == "1", "Re-run the full source CI instead")
    run = event["workflow_run"]
    if action == "inspect":
        inspect(run)
    elif action == "publish":
        publish(run, owner)
    else:
        raise ValueError("Unexpected action")


if __name__ == "__main__":
    # With -I, allow imports only from the checked-out verifier and installed libraries.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    main()
