"""Check the synthetic configuration canary at actual build and runtime boundaries."""

import json
import os
import secrets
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
        .replace("API_WRITE_TOKEN=\n", f"API_WRITE_TOKEN={secrets.token_urlsafe(32)}\n")
        .replace(
            "POSTGRES_PASSWORD=change-this-local-only-password",
            "POSTGRES_PASSWORD='  synthetic role password  '",
        )
    )
    with open(ROOT / ".env", "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
        stream.write(contents)
    with (ROOT / "frontend/.env.development.local").open("x") as stream:
        stream.write("KV47_CONFIG_SMOKE=initial\n")


def verify_translation_profiles():
    env = os.environ | {
        "API_HOST": "0.0.0.0",
        "API_PORT": "8000",
        "DATABASE_SERVICE_HOST": "postgres",
        "DOCKER_TARGET": "production",
        "FRONTEND_HOST": "0.0.0.0",
        "FRONTEND_INTERNAL_PORT": "3000",
        "POSTGRES_INTERNAL_PORT": "5432",
        "NEXT_PUBLIC_SOURCE_REVISION": "0" * 40,
        "NODE_VERSION": (ROOT / ".nvmrc").read_text().strip(),
        "PYTHON_VERSION": (ROOT / ".python-version").read_text().strip(),
        "KV_LOCAL_PROJECT": "test-preview",
        "KV_LOCAL_TRACKS": str(ROOT / "backend/.media/tracks"),
    }
    env.pop("COMPOSE_PROFILES", None)
    profile = ("--profile", "translations")
    vps = (*profile, "-f", "docker-compose.vps.yml")
    local = ("-f", "docker-compose.yml")
    for label, flags, expected in (
        ("VPS dev", (*vps, "-f", "docker-compose.vps.dev.yml"), True),
        ("VPS prod", (*vps, "-f", "docker-compose.vps.prod.yml"), True),
        ("managed preview", (*local, "-f", "docker-compose.preview.yml"), False),
        ("local default", local, False),
        ("local opt-in", (*profile, *local), True),
    ):
        services = subprocess.check_output(
            ["docker", "compose", "--env-file", ".env.example", *flags, "config", "--services"],
            cwd=ROOT,
            env=env,
            text=True,
        ).splitlines()
        require(
            ("translation-worker" in services) == expected,
            f"{label} translation-worker presence must be {expected}.",
        )


def verify_runtime():
    output(
        "./scripts/compose.sh",
        "exec",
        "-T",
        "frontend",
        "test",
        "!",
        "-e",
        "/app/.env.development.local",
    )
    for name in ("postgres", "migrate", "backend", "frontend"):
        allowed = name == "backend"
        cid = output("./scripts/compose.sh", "ps", "--all", "--quiet", name).decode().strip()
        require(bool(cid), f"Missing {name} runtime evidence.")
        fields = json.loads(output("docker", "inspect", "--format", "{{json .Config.Env}}", cid))
        require(
            (f"OPENAI_API_KEY={VALUE}" in fields) == allowed,
            f"Incorrect runtime bytes or scope for {name}.",
        )
        require(
            not any(field.startswith("DOTENV_") for field in fields),
            "Key material reached a service.",
        )
        require(
            allowed or not any(PREFIX in field for field in fields),
            f"Private value reached {name}.",
        )
    require(
        PREFIX.encode() not in output("./scripts/compose.sh", "logs", "--no-color"),
        "Private canary appeared in service logs.",
    )
    images = output("./scripts/compose.sh", "images", "--quiet").decode().splitlines()
    require(bool(images), "No built images found.")
    for image in set(images):
        history = output("docker", "history", "--no-trunc", "--format", "{{.CreatedBy}}", image)
        require(PREFIX.encode() not in history, "Private canary appeared in image history.")


def verify_reload(service, route, source, needle, replacement):
    """Observe a code edit and its restoration through the already-running dev server."""
    port = {"backend": "8000", "frontend": "3000"}[service]
    address = output("./scripts/compose.sh", "port", service, port).decode().strip()
    endpoint = f"http://{address}{route}"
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
            "./scripts/compose.sh",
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
        "profiles": verify_translation_profiles,
        "check": verify_runtime,
        "reload": verify_mounted_reload,
    }
    if len(sys.argv) != 2 or sys.argv[1] not in checks:
        raise SystemExit("Choose prepare, profiles, check or reload.")
    require(
        os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
        "Requires an ephemeral GitHub-hosted Docker runner.",
    )
    checks[sys.argv[1]]()
