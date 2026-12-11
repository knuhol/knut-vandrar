"""Scan candidate source with the approved Gitleaks CLI and report only safe finding locations."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from bootstrap_tool import install

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def scan(binary, command, target, *options):
    args = [
        str(binary),
        command,
        "--redact=100",
        "--no-color",
        "--no-banner",
        "--log-level",
        "error",
        "--config",
        str(ROOT / "tools/gitleaks.toml"),
        "--report-format",
        "json",
        "--report-path",
        "-",
        *options,
        "." if command == "dir" else str(target),
    ]
    completed = subprocess.run(args, cwd=target if command == "dir" else ROOT, capture_output=True)
    if completed.returncode not in (0, 1):
        raise ValueError(
            f"Gitleaks could not complete its {command} scan (exit {completed.returncode})."
        )
    if completed.returncode == 0:
        return set()
    # Do not echo scanner stdout/stderr. Even diagnostic output can quote source text.
    reports = json.loads(completed.stdout)
    if not reports:
        raise ValueError("Gitleaks failed without providing a findings report.")
    return {(r["File"], r["StartLine"], r["RuleID"]) for r in reports}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--base", help="Reviewed commit or branch to compare with HEAD.")
    modes.add_argument(
        "--full-history", action="store_true", help="Review every reachable Git ref."
    )
    options = parser.parse_args()
    binary = install(ROOT, "gitleaks")
    findings = set()
    if options.base or options.full_history:
        log_range = "--all"
        if options.base:
            tip = (
                git("rev-parse", "--verify", "--end-of-options", options.base + "^{commit}")
                .decode()
                .strip()
            )
            base = git("merge-base", "HEAD", tip).decode().strip()
            log_range = f"{base}..HEAD"
        findings.update(scan(binary, "git", ROOT, "--log-opts", log_range))
    findings.update(scan(binary, "git", ROOT, "--pre-commit", "--staged"))
    # Include modified and new unignored files without reading the local .env, private stores
    # or untracked symlink destinations. Git can also have a staged and a different working version.
    names = git("ls-files", "-m", "-o", "--exclude-standard", "-z").split(b"\0")
    with tempfile.TemporaryDirectory() as working:
        changed = Path(working)
        for raw in filter(None, names):
            name = Path(os.fsdecode(raw))
            source = ROOT / name
            destination = changed / name
            if source.is_symlink() or not source.is_file():
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, destination)
        if any(changed.iterdir()):
            findings.update(scan(binary, "dir", changed))
    for name, line, rule in sorted(findings):
        print(f"{name}:{line}: {rule}", file=sys.stderr)
    print(f"Gitleaks reported {len(findings)} finding(s).")
    return int(bool(findings))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Secret scan could not complete: {error}")
