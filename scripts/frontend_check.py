"""Run generated Next checks in a disposable copy of the current frontend source."""

import argparse
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"


def environment_path(relative: Path) -> bool:
    return any(part in {".env", ".envrc"} or part.startswith(".env.") for part in relative.parts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("check", choices=["lint", "typecheck", "browser"])
    args = parser.parse_args()
    modules = next(
        (
            base / "node_modules"
            for base in (FRONTEND, ROOT)
            if (base / "node_modules/.bin/next").is_file()
        ),
        None,
    )
    if modules is None:
        parser.exit(1, "Install the pinned workspace dependencies with make host-tools.\n")
    # Keep both the disposable source and the pinned modules inside Next's normal tracing root.
    with tempfile.TemporaryDirectory(prefix=".kv-frontend-", dir=ROOT) as directory:
        project = Path(directory)
        (project / "node_modules").symlink_to(modules, target_is_directory=True)
        # Include current edits and new source. Git's ignores keep local caches and data out.
        files = subprocess.check_output(
            [
                "git",
                "ls-files",
                "-cz",
                "--others",
                "--exclude-standard",
                "--",
                "frontend",
            ],
            cwd=ROOT,
        ).split(b"\0")
        for raw in filter(None, files):
            source = ROOT / os.fsdecode(raw)
            relative = source.relative_to(FRONTEND)
            if environment_path(relative):
                parser.exit(
                    1, f"Keep environment inputs outside the checked frontend: {relative}\n"
                )
            if not source.is_file():
                continue
            if source.is_symlink():
                parser.exit(
                    1,
                    f"Review the frontend source symlink before copying it: {relative}\n",
                )
            target = project / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        env = {**os.environ, "NEXT_TELEMETRY_DISABLED": "1"}

        def run(*argv):
            subprocess.run(argv, cwd=project, env=env, check=True)

        if args.check == "browser":
            run("npm", "--workspaces=false", "run", "build")
            run("node", str(ROOT / "tools/check_compiler.mjs"), str(project))
            run("node", str(ROOT / "tools/tests/production_browser.mjs"), str(project))
        else:
            run("npm", "--workspaces=false", "run", args.check)


if __name__ == "__main__":
    main()
