"""Check the synthetic configuration canary at actual build and runtime boundaries."""

import json
import os
import subprocess
import sys
import time
import urllib.request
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
        .replace(
            "POSTGRES_PASSWORD=change-this-local-only-password",
            "POSTGRES_PASSWORD='  synthetic role password  '",
        )
    )
    with open(ROOT / ".env", "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
        stream.write(contents)
    with (ROOT / "frontend/.env.development.local").open("x") as stream:
        stream.write("KV47_CONFIG_SMOKE=initial\n")


def verify_runtime():
    output(
        "docker",
        "compose",
        "exec",
        "-T",
        "frontend",
        "test",
        "!",
        "-e",
        "/app/.env.development.local",
    )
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


def verify_reload(service, route, source, needle, replacement):
    """Observe a code edit and its restoration through the already-running dev server."""
    status = json.loads(output("docker", "compose", "ps", "--format", "json", service))
    ports = {entry["PublishedPort"] for entry in status["Publishers"] if entry["PublishedPort"]}
    require(len(ports) == 1, f"Expected one published port for {service}.")
    endpoint = f"http://127.0.0.1:{ports.pop()}{route}"
    with urllib.request.urlopen(endpoint, timeout=30) as response:
        original_body = response.read()
    marker = b"kv47-reload-probe"
    path = ROOT / source
    before = path.read_bytes()
    require(
        before.count(needle) == 1 and marker not in original_body,
        f"Unexpected {service} fixture.",
    )

    def wait_for_response(expected):
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen(endpoint, timeout=5) as response:
                    body = response.read()
                if expected(body):
                    return
            except OSError:
                pass  # The dev server briefly stops accepting requests during a reload.
            time.sleep(0.5)
        raise SystemExit(f"The {service} dev server did not reload its mounted source.")

    try:
        path.write_bytes(before.replace(needle, replacement))
        wait_for_response(lambda body: marker in body)
    finally:
        path.write_bytes(before)
    wait_for_response(lambda body: body == original_body)


def verify_mounted_reload():
    verify_reload(
        "backend",
        "/",
        "backend/src/knut_vandrar_backend/api/health.py",
        b'"knut-vandrar API"',
        b'"kv47-reload-probe"',
    )
    with (ROOT / "frontend/.env.local").open("x") as stream:
        stream.write("KV47_CONFIG_SMOKE=later\n")
    try:
        output(
            "docker",
            "compose",
            "exec",
            "-T",
            "frontend",
            "test",
            "!",
            "-e",
            "/app/.env.local",
        )
        verify_reload(
            "frontend",
            "/robots.txt",
            "frontend/src/app/robots.txt/route.ts",
            b"new Response(robotsText",
            b"new Response('kv47-reload-probe' + robotsText",
        )
    finally:
        (ROOT / "frontend/.env.local").unlink()


if __name__ == "__main__":
    checks = {
        "prepare": prepare,
        "check": verify_runtime,
        "bundle": verify_bundle,
        "reload": verify_mounted_reload,
    }
    if len(sys.argv) != 2 or sys.argv[1] not in checks:
        raise SystemExit("Choose prepare, check, bundle or reload.")
    if sys.argv[1] != "bundle":
        require(
            os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
            "Requires an ephemeral GitHub-hosted Docker runner.",
        )
    checks[sys.argv[1]]()
