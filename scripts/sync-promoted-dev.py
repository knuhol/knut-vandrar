"""Verify a merged promotion and optionally synchronize dev to its reviewed result."""

import argparse
import json
import re
import subprocess
import sys


def output(*args: str) -> str:
    return subprocess.check_output(args, text=True).rstrip("\n")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def promotion_length(pr: dict, repository: str, source: str, result: str) -> int:
    require(
        pr["merged"] is True
        and pr["base"]["ref"] == "main"
        and pr["head"]["ref"] == "dev"
        and all(pr[side]["repo"]["full_name"] == repository for side in ("base", "head")),
        "Expected a merged dev → main PR from the same repository.",
    )
    require(
        pr["head"]["sha"] == source and pr["merge_commit_sha"] == result,
        "Source or result differs from the exact reviewed promotion.",
    )
    count = pr["commits"]
    require(isinstance(count, int) and count > 0, "Missing reviewed commit count.")
    return count


def feature_history(tip: str, count: int) -> list[str]:
    # A GitHub rebase may replace committer details and SHAs. Every complete tree
    # and feature-level commit message must still match in the same order.
    history = []
    revision = tip
    for _ in range(count):
        parents = output("git", "show", "-s", "--format=%P", revision).split()
        require(len(parents) == 1, "Promotion history must contain linear feature commits.")
        history.append(output("git", "show", "-s", "--format=%T%n%an <%ae>%n%B", revision))
        revision = parents[0]
    history.append(output("git", "rev-parse", f"{revision}^{{tree}}"))
    return history


def check_tips(remote: str, source: str, result: str) -> bool:
    lines = output("git", "ls-remote", "--refs", remote, "refs/heads/dev", "refs/heads/main")
    tips = {ref: sha for sha, ref in (line.split() for line in lines.splitlines())}
    require(tips.get("refs/heads/main") == result, "main has moved from the reviewed result.")
    dev = tips.get("refs/heads/dev")
    require(dev in {source, result}, "dev has advanced or diverged. Reconcile it by review.")
    return dev == result


def synchronize(remote: str, source: str, result: str, count: int, *, apply: bool) -> str:
    require(
        feature_history(source, count) == feature_history(result, count),
        "The promoted feature history differs. Review the base, commit messages and trees.",
    )
    if check_tips(remote, source, result):
        return "Already synchronized."
    if not apply:
        return "Verified. The owner can synchronize these exact revisions with --apply."
    # The explicit lease also covers a concurrent advance after the read above.
    subprocess.run(
        [
            "git",
            "push",
            "--no-follow-tags",
            f"--force-with-lease=refs/heads/dev:{source}",
            remote,
            f"{result}:refs/heads/dev",
        ],
        check=True,
    )
    return "Synchronized the reviewed promotion."


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, help="GitHub owner/repository")
    parser.add_argument("--pr", required=True, type=int)
    parser.add_argument("--source", required=True, help="Reviewed dev SHA")
    parser.add_argument("--result", required=True, help="Rebase-and-merge result on main")
    parser.add_argument("--apply", action="store_true", help="Owner only. Update dev with a lease.")
    args = parser.parse_args()
    require(bool(re.fullmatch(r"[\w.-]+/[\w.-]+", args.repo)), "Invalid repository.")
    require(args.pr > 0, "Invalid pull request number.")
    for sha in [args.source, args.result]:
        require(bool(re.fullmatch(r"[a-f0-9]{40}", sha)), "Supply full 40-character SHAs.")
    repository = json.loads(output("gh", "api", f"repos/{args.repo}"))
    pr = json.loads(output("gh", "api", f"repos/{args.repo}/pulls/{args.pr}"))
    count = promotion_length(pr, repository["full_name"], args.source, args.result)
    # Use the verified repository URL for both the fetch and push, even if a local
    # origin or its push URL points at a different fork.
    remote = repository["clone_url"]
    subprocess.run(
        [
            "git",
            "fetch",
            "--no-tags",
            "--no-write-fetch-head",
            remote,
            "refs/heads/main",
            "refs/heads/dev",
            f"refs/pull/{args.pr}/head",
        ],
        check=True,
    )
    print(synchronize(remote, args.source, args.result, count, apply=args.apply))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Promotion verification failed: {error}")
