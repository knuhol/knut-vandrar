"""Exercise a production build, optionally comparing it with a base revision."""

import argparse
import hashlib
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import fixture_api
from pixels import DELTA, LIMIT, compare_png
from sources import comparison_sources, export_revision

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CANARY = "KV47_PRIVATE_TEST_CANARY_dollar"


def revision(value):
    if not re.fullmatch(r"[a-f0-9]{40}", value):
        raise argparse.ArgumentTypeError("pass a full immutable Git commit SHA")

    actual = subprocess.check_output(
        ["git", "rev-parse", "--verify", value + "^{commit}"], cwd=ROOT, text=True
    ).strip()
    if actual != value:
        raise argparse.ArgumentTypeError("a commit is required")

    return value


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
        "OPENAI_API_KEY": CANARY,
    }
    subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=workspace, env=env, check=True)
    subprocess.run(
        ["npm", "--workspace", "frontend", "run", "build"],
        cwd=workspace,
        env=env,
        check=True,
    )

    frontend = workspace / "frontend"

    return sorted(
        hashlib.sha256(font.read_bytes()).hexdigest()
        for directory in (frontend / ".next/static", frontend / "public/fonts")
        for font in directory.rglob("*.woff*")
    )


def capture_revision(source, role_dir, area, widths, matrix, key, cert, ambient):
    workspace = role_dir / "source"
    export_revision(source, workspace)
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

        if area.name == "candidate":
            frontend = workspace / "frontend"
            subprocess.run(["node", ROOT / "tools/check_compiler.mjs", frontend], check=True)
            for section in ("static", "server"):
                for path in (frontend / ".next" / section).rglob("*"):
                    if path.is_file() and CANARY.encode() in path.read_bytes():
                        raise RuntimeError(f"Synthetic private value leaked in {path.name}")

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
            check=False,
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
            ["git", "show", rev + ":frontend/src/styles/tokens.css"],
            cwd=ROOT,
            text=True,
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


def compare_states(output, left, right, report):
    changes = []
    fonts_changed = report["baseFonts"] != report["candidateFonts"]
    if fonts_changed:
        changes.append("fonts")

    for key, before in left["states"].items():
        after = right["states"][key]
        # Union the two target boxes so movement cannot reduce the reviewed area.
        a, b = before["target"], after["target"]
        width, height = before["size"]
        regions = {
            "top": [0, 0, width, 96],
            "content": [0, 96, width, height],
            "target": [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])],
        }
        measured, diff = compare_png(
            output / "base" / (key + ".png"),
            output / "candidate" / (key + ".png"),
            regions,
        )
        report["states"][key] = measured
        changed = any(row["ratio"] > LIMIT for row in measured.values())
        if changed:
            changes.append(key)

        if changed or fonts_changed:
            (output / "differences").mkdir(exist_ok=True)
            diff.save(output / "differences" / (key + ".png"))

    report["reviewRequired"] = changes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=revision, help="compare screenshots against this revision")
    parser.add_argument("--candidate", type=revision, required=True)
    parser.add_argument("--report-only", action="store_true", help="defer visual review to CI")
    parser.add_argument(
        "--output",
        type=Path,
        required=True,
        help="new directory for screenshots and report",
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

    changed = set(args.breakpoint)
    if args.base:
        changed.update(breakpoint_changes(args.base, args.candidate))
    widths.update(width + side for width in changed for side in (-1, 1))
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
            for role, source in comparison_sources(args.base, args.candidate).items():
                area = output / role
                area.mkdir()
                role_dir = tmp / role
                role_dir.mkdir()
                inputs[role + "Source"] = source
                try:
                    inputs[role + "Fonts"] = capture_revision(
                        source, role_dir, area, widths, args.matrix, key, cert, ambient
                    )
                except (
                    ValueError,
                    RuntimeError,
                    OSError,
                    subprocess.SubprocessError,
                ) as error:
                    raise RuntimeError(f"{role} {source['revision']}: {error}") from error

        right = json.loads((output / "candidate/capture.json").read_text())
        inputs["chromium"] = right["browser"]
        inputs["candidateDetail"] = right["detail"]
        if right.get("failure") or not right["states"]:
            raise ValueError("Incomplete candidate capture.")

        if not args.base:
            inputs["reviewRequired"] = []
            print(f"{len(right['states'])} production browser states passed; see {report}")

            return

        left = json.loads((output / "base/capture.json").read_text())
        if (
            left.get("failure")
            or left["browser"] != right["browser"]
            or left["states"].keys() != right["states"].keys()
        ):
            raise ValueError("Browser or captured states differ between revisions.")

        inputs["baseDetail"] = left["detail"]
        if args.matrix == "full":
            inputs["timingReview"] = timing_review(left["detail"], right["detail"])

        compare_states(output, left, right, inputs)
        if inputs["reviewRequired"]:
            print("Visual review required for", ", ".join(inputs["reviewRequired"]))
            if not args.report_only:
                raise SystemExit(1)

            return

        print(f"{len(left['states'])} visual states passed; see {report}")
    except (ValueError, RuntimeError, subprocess.SubprocessError) as error:
        inputs["failure"] = str(error)
        raise SystemExit(str(error)) from None
    finally:
        report.write_text(json.dumps(inputs, indent=2) + "\n")


if __name__ == "__main__":
    main()
