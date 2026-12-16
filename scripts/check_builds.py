"""Build both production images with synthetic public settings and verify repeatable extension ZIPs."""

import argparse
import filecmp
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from config import DOCKER_INPUTS, HOST_DEFAULTS, OS_INPUTS, select
from local_storage import local_docker_context

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python-dependency-report", type=Path)
    parser.add_argument(
        "--backend-only", action="store_true", help="Build just the API for dependency submission."
    )
    args = parser.parse_args()
    report = args.python_dependency_report

    # Only the public build settings and pinned runtimes enter the image build commands.
    child_env = select(os.environ, OS_INPUTS | DOCKER_INPUTS)
    os.environ.clear()
    os.environ.update(child_env)
    local_docker_context(child_env)
    builds = {
        "backend": select(HOST_DEFAULTS, {"API_PORT", "API_HOST"})
        | {"PYTHON_VERSION": (ROOT / ".python-version").read_text().strip()},
        "frontend": select(HOST_DEFAULTS, {"FRONTEND_INTERNAL_PORT", "FRONTEND_HOST"})
        | {
            "NODE_VERSION": (ROOT / ".nvmrc").read_text().strip(),
            "NEXT_PUBLIC_API_URL": "http://127.0.0.1:1",
            "NEXT_PUBLIC_SOURCE_REVISION": "synthetic",
        },
    }
    with tempfile.TemporaryDirectory(prefix="kv-builds-") as directory:
        image_id = Path(directory) / "backend-image"
        for component, arguments in builds.items():
            if args.backend_only and component == "frontend":
                continue

            cmd = [
                "docker",
                "build",
                "--target",
                "production",
                "-f",
                f"{component}/Dockerfile",
            ]
            for key, value in arguments.items():
                cmd.extend(["--build-arg", f"{key}={value}"])
            if component == "backend" and report is not None:
                cmd.extend(
                    [
                        "--build-arg",
                        "REPORT_PYTHON_DEPENDENCIES=1",
                        "--iidfile",
                        str(image_id),
                    ]
                )
            subprocess.run([*cmd, "."], cwd=ROOT, check=True)

        if report is not None:
            report.write_bytes(
                subprocess.check_output(
                    [
                        "docker",
                        "run",
                        "--rm",
                        "--network",
                        "none",
                        "--entrypoint",
                        "cat",
                        image_id.read_text().strip(),
                        "/opt/python-dependencies.json",
                    ]
                )
            )

        if args.backend_only:
            return

        first, second = (Path(directory) / name for name in ("first", "second"))
        for output in (first, second):
            subprocess.run(
                [
                    sys.executable,
                    ROOT / "tools/build-downloader.py",
                    "garmin-connect-extension",
                    "plotaroute-extension",
                    "--output",
                    output,
                ],
                check=True,
            )
        archives = sorted(first.glob("*.zip"))
        if len(archives) != 2 or not all(
            filecmp.cmp(path, second / path.name, shallow=False) for path in archives
        ):
            raise SystemExit("Extension archives differ between builds.")


if __name__ == "__main__":
    main()
