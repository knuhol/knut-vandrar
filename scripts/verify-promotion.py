"""Check replayed feature history before or after a promotion."""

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
    require(type(count) is int and count > 0, "Expected a positive reviewed commit count.")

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


def check_replay(main: str, dev: str) -> None:
    for revision in (main, dev):
        require(bool(re.fullmatch(r"[a-f0-9]{40}", revision)), "Supply full 40-character SHAs.")
    bases = output("git", "merge-base", "--all", main, dev).splitlines()
    require(len(bases) == 1, "Expected one common base for main and dev.")
    base = bases[0]
    count = int(output("git", "rev-list", "--count", f"{base}..{main}"))
    dev_range = f"{base}..{dev}"
    dev_commits = output("git", "rev-list", "--first-parent", "--reverse", dev_range).splitlines()
    require(0 < count < len(dev_commits), "Expected new dev commits after the replayed history.")
    require(
        not output("git", "rev-list", "--merges", "-1", dev_range),
        "Expected linear feature commits on dev.",
    )
    require(
        feature_history(dev_commits[count - 1], count) == feature_history(main, count),
        "main does not match the already-promoted dev commits.",
    )


def check_tips(remote: str, source: str, result: str) -> bool:
    lines = output("git", "ls-remote", "--refs", remote, "refs/heads/dev", "refs/heads/main")
    tips = {ref: sha for sha, ref in (line.split() for line in lines.splitlines())}
    dev = tips.get("refs/heads/dev")
    main = tips.get("refs/heads/main")
    print(f"Observed dev={dev or 'missing'} main={main or 'missing'}", flush=True)
    require(main == result, "main has moved from the reviewed result.")
    require(dev in {source, result}, "dev has advanced or diverged. Reconcile it by review.")

    return dev == result


def verify(remote: str, pr_number: int, source: str, result: str, count: int) -> str:
    try:
        subprocess.run(
            [
                "git",
                "fetch",
                "--no-tags",
                "--no-write-fetch-head",
                remote,
                "refs/heads/main",
                "refs/heads/dev",
                f"refs/pull/{pr_number}/head",
            ],
            check=True,
        )
        require(
            feature_history(source, count) == feature_history(result, count),
            "The promoted feature history differs. Review the base, commit messages and trees.",
        )
    finally:
        # Observe both tips after the walk, even if a ref disappeared during the fetch.
        synchronized = check_tips(remote, source, result)
    if synchronized:
        return "Already synchronized."

    return "Verified promotion. dev still identifies the reviewed source."


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    if sys.argv[1:2] == ["--check-replay"]:
        parser.add_argument("--check-replay", nargs=2, metavar=("MAIN", "DEV"), required=True)
        check_replay(*parser.parse_args().check_replay)

        return

    parser.add_argument("--repo", required=True, help="GitHub owner/repository")
    parser.add_argument("--pr", required=True, type=int)
    parser.add_argument("--source", required=True, help="Reviewed dev SHA")
    parser.add_argument("--result", required=True, help="Rebase-and-merge result on main")
    args = parser.parse_args()
    require(bool(re.fullmatch(r"[\w.-]+/[\w.-]+", args.repo)), "Invalid repository.")
    require(args.pr > 0, "Invalid pull request number.")
    for sha in [args.source, args.result]:
        require(bool(re.fullmatch(r"[a-f0-9]{40}", sha)), "Supply full 40-character SHAs.")
    repository = json.loads(output("gh", "api", f"repos/{args.repo}"))
    pr = json.loads(output("gh", "api", f"repos/{args.repo}/pulls/{args.pr}"))
    count = promotion_length(pr, repository["full_name"], args.source, args.result)
    # Read evidence from the verified repository even if local origin is a fork.
    print(verify(repository["clone_url"], args.pr, args.source, args.result, count))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Promotion verification failed: {error}")
