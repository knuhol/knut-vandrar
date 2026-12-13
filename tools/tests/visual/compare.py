"""Compare two immutable Git revisions using one real browser and independently seeded production APIs."""

import argparse
import hashlib
import io
import json
import os
import platform
import re
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

import fixture_api
from pixels import DELTA, LIMIT, compare_png

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def revision(value):
    if not re.fullmatch(r"[a-f0-9]{40}", value):
        raise argparse.ArgumentTypeError("pass a full immutable Git commit SHA")

    actual = subprocess.check_output(
        ["git", "rev-parse", "--verify", value + "^{commit}"], cwd=ROOT, text=True
    ).strip()
    if actual != value:
        raise argparse.ArgumentTypeError("a commit is required")

    return value


def extract(rev, workspace, paths):
    workspace.mkdir()
    archive = subprocess.check_output(["git", "archive", rev, "--", *paths], cwd=ROOT)
    with tarfile.open(fileobj=io.BytesIO(archive)) as source:
        source.extractall(workspace, filter="data")


def export_revision(rev, workspace):
    extract(
        rev,
        workspace,
        [
            "backend",
            "frontend",
            "maps",
            ".nvmrc",
            ".python-version",
            ".npmrc",
            "package.json",
            "package-lock.json",
        ],
    )
    node = subprocess.check_output(["node", "--version"], text=True).strip().removeprefix("v")
    if (
        node != (workspace / ".nvmrc").read_text().strip()
        or platform.python_version() != (workspace / ".python-version").read_text().strip()
    ):
        raise ValueError(f"Use the pinned runtimes for both revisions. Mismatch at {rev}.")


def build_frontend(workspace, api_origin):
    env = {
        **{
            k: os.environ[k]
            for k in ("PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TZ")
            if k in os.environ
        },
        "NEXT_TELEMETRY_DISABLED": "1",
        "NEXT_PUBLIC_API_URL": api_origin,
        "INTERNAL_API_URL": api_origin,
        "SITE_URL": "http://127.0.0.1",
        "DEPLOYMENT_ENVIRONMENT": "local",
    }
    subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=workspace, env=env, check=True)
    subprocess.run(
        ["npm", "--workspace", "frontend", "run", "build"], cwd=workspace, env=env, check=True
    )

    return sorted(
        hashlib.sha256(font.read_bytes()).hexdigest()
        for font in (workspace / "frontend/.next/static").rglob("*.woff*")
    )


def capture_revision(rev, role_dir, area, widths, matrix, key, cert, ambient):
    workspace = role_dir / "source"
    export_revision(rev, workspace)
    environment = role_dir / "env"
    subprocess.run([sys.executable, "-m", "venv", environment], check=True)
    python = environment / "bin/python"
    subprocess.run(
        [
            python,
            "-m",
            "pip",
            "install",
            "--disable-pip-version-check",
            "-c",
            "constraints.txt",
            ".[dev]",
        ],
        cwd=workspace / "backend",
        check=True,
    )
    with fixture_api.isolated_api(python, workspace, role_dir / "data") as api_origin:
        fonts = build_frontend(workspace, api_origin)
        if not fonts:
            raise RuntimeError("The production build contains no local fonts.")

        env = {
            **ambient,
            "TZ": "UTC",
            "NODE_ENV": "production",
            "NEXT_PUBLIC_API_URL": api_origin,
            "INTERNAL_API_URL": api_origin,
            "API_WRITE_TOKEN": fixture_api.TOKEN,
            "VISUAL_CERT": str(cert),
            "VISUAL_KEY": str(key),
            "NEXT_TELEMETRY_DISABLED": "1",
        }
        capture = subprocess.run(
            [
                "node",
                HERE / "capture.mjs",
                workspace,
                area,
                json.dumps(sorted(widths)),
                matrix,
                area.name,
            ],
            cwd=workspace / "frontend",
            env=env,
            timeout=120 + 90 * len(widths),
        )
        manifest = area / "capture.json"
        if capture.returncode or not manifest.is_file():
            detail = None
            if manifest.is_file():
                detail = json.loads(manifest.read_text()).get("failure")

            raise RuntimeError(f"Capture failed: {detail or capture.returncode}")

    return fonts


def breakpoint_changes(base, candidate):
    def tokens(rev):
        css = subprocess.check_output(
            ["git", "show", rev + ":frontend/src/styles/tokens.css"], cwd=ROOT, text=True
        )

        return dict(re.findall(r"--breakpoint-([a-z-]+):\s*(\d+)px", css))

    old, new = tokens(base), tokens(candidate)

    return {
        int(values[name])
        for name in old.keys() | new.keys()
        if old.get(name) != new.get(name)
        for values in (old, new)
        if name in values
    }


def timing_review(before, after):
    """Report noisy wall-clock regressions for controlled follow-up on the same runner."""
    alerts = []
    baseline = before["navigation"]["results"]
    for profile, caches in after["navigation"]["results"].items():
        for cache, routes in caches.items():
            for route, data in routes.items():
                reference = baseline[profile][cache][route]["median"]["lcpMs"]
                current = data["median"]["lcpMs"]
                if current > reference * 1.15 and current > reference + 200:
                    alerts.append(f"{profile} {cache} {route}: LCP {reference} → {current} ms")
                if any(row["cls"] > 0.1 for row in data["samples"]):
                    alerts.append(f"{profile} {cache} {route}: CLS above 0.1")

    return alerts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=revision, required=True)
    parser.add_argument("--candidate", type=revision, required=True)
    parser.add_argument(
        "--output", type=Path, required=True, help="new directory for screenshots and report"
    )
    parser.add_argument("--matrix", choices=["pr", "full"], default="pr")
    parser.add_argument(
        "--breakpoint",
        type=int,
        action="append",
        default=[],
        help="also check one CSS pixel below and above this width",
    )
    args = parser.parse_args()
    if any(not 300 <= p <= 3000 for p in args.breakpoint):
        parser.error("breakpoints must be between 300 and 3000 CSS pixels")

    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)

    if args.matrix == "pr":
        widths = {390, 1440}
    else:
        widths = {390, 700, 1024, 1440}

    widths.update(
        width + side
        for width in breakpoint_changes(args.base, args.candidate) | set(args.breakpoint)
        for side in (-1, 1)
    )
    inputs = {
        "base": args.base,
        "candidate": args.candidate,
        "widths": sorted(widths),
        "matrix": args.matrix,
        "channelDelta": DELTA,
        "regionFraction": LIMIT,
        "fixture": "juniper",
        "fixtureAssetSha256": {
            name: hashlib.sha256(data).hexdigest()
            for name, data in fixture_api.seed_images().items()
        },
        "platform": {
            "system": platform.system(),
            "machine": platform.machine(),
            "python": platform.python_version(),
        },
        "harnessSha256": hashlib.sha256(
            b"".join(
                path.read_bytes()
                for path in sorted(HERE.iterdir())
                if path.suffix in {".mjs", ".py"}
            )
        ).hexdigest(),
        "states": {},
    }
    # All extraneous user configuration, credentials and app connection settings are discarded.
    ambient = {
        key: os.environ[key]
        for key in ("HOME", "PATH", "TMPDIR", "LANG", "LC_ALL")
        if key in os.environ
    }
    os.environ.clear()
    os.environ.update(ambient, TZ="UTC", PYTHONDONTWRITEBYTECODE="1")
    report = output / "report.json"
    try:
        with tempfile.TemporaryDirectory(prefix="kv-visual-") as temporary:
            tmp = Path(temporary)
            key, cert = tmp / "localhost.key", tmp / "localhost.crt"
            subprocess.run(
                [
                    "openssl",
                    "req",
                    "-x509",
                    "-newkey",
                    "rsa:2048",
                    "-nodes",
                    "-days",
                    "1",
                    "-subj",
                    "/CN=localhost",
                    "-keyout",
                    key,
                    "-out",
                    cert,
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=True,
            )
            for role, rev in (("base", args.base), ("candidate", args.candidate)):
                area = output / role
                area.mkdir()
                role_dir = tmp / role
                role_dir.mkdir()
                inputs[role + "Source"] = {
                    "revision": rev,
                    **{
                        part + "Tree": subprocess.check_output(
                            ["git", "rev-parse", rev + ":" + part], cwd=ROOT, text=True
                        ).strip()
                        for part in ("backend", "frontend")
                    },
                }
                try:
                    inputs[role + "Fonts"] = capture_revision(
                        rev, role_dir, area, widths, args.matrix, key, cert, ambient
                    )
                except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as error:
                    raise RuntimeError(f"{role} {rev}: {error}") from error

        left, right = [
            json.loads((output / role / "capture.json").read_text())
            for role in ("base", "candidate")
        ]
        if left["browser"] != right["browser"] or left["states"].keys() != right["states"].keys():
            raise ValueError("Browser or captured states differ between revisions.")

        inputs["chromium"] = left["browser"]
        inputs["baseDetail"] = left["detail"]
        inputs["candidateDetail"] = right["detail"]
        if args.matrix == "full":
            inputs["timingReview"] = timing_review(left["detail"], right["detail"])

        failures = []
        if inputs["baseFonts"] != inputs["candidateFonts"]:
            failures.append("production font files changed")

        for key, before in left["states"].items():
            after = right["states"][key]
            # Union the two target boxes so movement or disappearance cannot reduce the reviewed area.
            a, b = before["target"], after["target"]
            target = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
            width, height = before["size"]
            regions = {
                "top": [0, 0, width, 96],
                "content": [0, 96, width, height],
                "target": target,
            }
            measured, diff = compare_png(
                output / "base" / (key + ".png"), output / "candidate" / (key + ".png"), regions
            )
            inputs["states"][key] = measured
            if any(row["ratio"] > LIMIT for row in measured.values()):
                failures.append(key)
                (output / "differences").mkdir(exist_ok=True)
                diff.save(output / "differences" / (key + ".png"))

        inputs["reviewRequired"] = failures
        if failures:
            raise ValueError(f"{len(failures)} visual comparisons require review.")

        print(f"{len(left['states'])} visual states passed; see {report}")
    except (ValueError, RuntimeError, subprocess.SubprocessError) as error:
        inputs["failure"] = str(error)
        raise SystemExit(str(error)) from None
    finally:
        report.write_text(json.dumps(inputs, indent=2) + "\n")


if __name__ == "__main__":
    main()
