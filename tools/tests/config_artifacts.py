"""Check the synthetic configuration canary at actual build and runtime boundaries."""

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREFIX = "KV47_PRIVATE_TEST_CANARY_dollar"
VALUE = PREFIX + '${KV47_UNSET} "quoted" \\path\nsecond line'


def output(*args):
    return subprocess.check_output(args, cwd=ROOT, stderr=subprocess.PIPE)


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def prepare():
    # The disposable CI job creates this input once, before the first setup.
    contents = (
        (ROOT / ".env.example")
        .read_text()
        .replace("OPENAI_API_KEY=\n", f"OPENAI_API_KEY='{VALUE}'\n")
    )
    with open(ROOT / ".env", "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
        stream.write(contents)


def verify_runtime():
    model = json.loads(output("docker", "compose", "--profile", "*", "config", "--format", "json"))
    for name, service in model["services"].items():
        allowed = name in ("backend", "translation-worker")
        require(
            (PREFIX in json.dumps(service.get("environment", {}))) == allowed,
            f"Unexpected canary scope for {name}.",
        )
        require(
            PREFIX not in json.dumps(service.get("build", {})),
            f"Private value reached a {name} build argument.",
        )
        require(
            not any(key.startswith("DOTENV_") for key in service.get("environment", {})),
            f"Key material reached {name}.",
        )
        if name == "translation-worker":
            continue
        cid = output("docker", "compose", "ps", "--all", "--quiet", name).decode().strip()
        require(bool(cid), f"Missing {name} runtime evidence.")
        fields = json.loads(output("docker", "inspect", "--format", "{{json .Config.Env}}", cid))
        require(
            (f"OPENAI_API_KEY={VALUE}" in fields) == allowed,
            f"Incorrect runtime bytes or scope for {name}.",
        )
        require(
            allowed or not any(PREFIX in field for field in fields),
            f"Private value reached {name}.",
        )
    require(
        PREFIX.encode() not in output("docker", "compose", "logs", "--no-color"),
        "Private canary appeared in service logs.",
    )
    images = output("docker", "compose", "images", "--quiet").decode().splitlines()
    require(bool(images), "No built images found.")
    for image in set(images):
        history = output("docker", "history", "--no-trunc", "--format", "{{.CreatedBy}}", image)
        require(PREFIX.encode() not in history, "Private canary appeared in image history.")


def verify_bundle():
    for section in ("static", "server"):
        directory = ROOT / "frontend/.next" / section
        require(directory.is_dir(), f"Missing production frontend {section} bundle.")
        for file in directory.rglob("*"):
            if file.is_file():
                require(
                    PREFIX.encode() not in file.read_bytes(),
                    "Private canary appeared in production frontend assets.",
                )


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in ("prepare", "check", "bundle"):
        raise SystemExit("Choose prepare, check or bundle.")
    if sys.argv[1] in ("prepare", "check"):
        require(
            os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
            "Requires an ephemeral GitHub-hosted Docker runner.",
        )
    {"prepare": prepare, "check": verify_runtime, "bundle": verify_bundle}[sys.argv[1]]()
