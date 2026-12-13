"""Scan candidate source with the approved Gitleaks CLI and report only safe finding locations."""

import argparse
import errno
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from contextlib import ExitStack
from pathlib import Path

from bootstrap_tool import install

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def snapshot_file(root, name, snapshot):
    """Read only regular files in this checkout, without following a renamed or linked parent."""
    directory_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    with ExitStack() as opened:
        directory = os.open(root, directory_flags)
        opened.callback(os.close, directory)
        try:
            for part in name.parts[:-1]:
                directory = os.open(part, directory_flags, dir_fd=directory)
                opened.callback(os.close, directory)

            fd = os.open(name.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        except OSError as error:
            if error.errno in (errno.ENOENT, errno.ELOOP, errno.ENOTDIR):
                return

            raise

        opened.callback(os.close, fd)
        if stat.S_ISREG(os.fstat(fd).st_mode):
            output = snapshot / name
            output.parent.mkdir(parents=True, exist_ok=True)
            with os.fdopen(fd, "rb", closefd=False) as source, output.open("wb") as target:
                shutil.copyfileobj(source, target)


def scan(binary, command, target, *options):
    if command == "dir":
        cwd = target
        location = "."
    else:
        cwd = ROOT
        location = str(target)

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
        location,
    ]
    completed = subprocess.run(args, cwd=cwd, capture_output=True)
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

        findings.update(
            scan(binary, "git", ROOT, "--log-opts", f"--diff-merges=first-parent {log_range}")
        )

    findings.update(scan(binary, "git", ROOT, "--pre-commit", "--staged"))
    # Include modified and new unignored files without reading the local .env, private stores
    # or untracked symlink destinations. Git can also have a staged and a different working version.
    names = git("ls-files", "-m", "-o", "--exclude-standard", "-z").split(b"\0")
    with tempfile.TemporaryDirectory() as working:
        changed = Path(working)
        for raw in filter(None, names):
            snapshot_file(ROOT, Path(os.fsdecode(raw)), changed)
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
