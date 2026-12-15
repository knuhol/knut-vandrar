"""Run functional browser checks against HEAD with disposable production containers."""

import base64
import hashlib
import io
import os
import secrets
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
from contextlib import ExitStack, contextmanager
from http.client import HTTPConnection, HTTPException
from pathlib import Path

import fixture_api

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]

CANARY = "KV47_PRIVATE_TEST_CANARY_dollar"


def docker(*args, **kwargs):
    return subprocess.check_output(["docker", *args], text=True, **kwargs).strip()


def build(workspace, component, name, arguments):
    options = []
    for key, value in arguments.items():
        options.extend(["--build-arg", f"{key}={value}"])
    docker(
        "build",
        "--target",
        "production",
        "-f",
        f"{component}/Dockerfile",
        "--tag",
        name,
        *options,
        ".",
        cwd=workspace,
        env={**os.environ, "OPENAI_API_KEY": CANARY},
    )


def start(stack, name, network, port, settings, *, fixture=None):
    options = []
    for key, value in settings.items():
        options.extend(["--env", f"{key}={value}"])
    # The backend fixture owns SQLite, media and the request barriers. Leave the frontend
    # entrypoint and command exactly as built, including changes made in the proposed PR.
    command = []
    route = "/"
    if fixture:
        options.extend(["--network-alias", "backend-internal", "--entrypoint", "python"])
        command = ["-I", "/fixture/fixture_api.py"]
        route = "/browser-ready"
    container = docker(
        "create",
        "--network",
        network,
        "--publish",
        f"127.0.0.1::{port}",
        *options,
        name,
        *command,
    )
    stack.callback(docker, "rm", "--force", "--volumes", container)
    if fixture:
        docker("cp", fixture, container + ":/fixture")
    docker("start", container)
    endpoint = docker("port", container, str(port))
    url = "http://" + endpoint
    until = time.monotonic() + 60
    while time.monotonic() < until:
        connection = HTTPConnection(endpoint, timeout=3)
        try:
            connection.request("GET", route)
            if connection.getresponse().status in {200, 307, 308}:
                return container, url
        except (HTTPException, OSError):
            pass
        finally:
            connection.close()

        if docker("inspect", "-f", "{{.State.Running}}", container) != "true":
            break
        time.sleep(0.25)

    raise RuntimeError(
        f"Production service {name} failed to start: {docker('logs', container)[-800:]}"
    )


def inspect_bundle(container, output):
    frontend = output / "bundle"
    (frontend / ".next").mkdir(parents=True)
    for section in ("static", "server"):
        docker("cp", f"{container}:/app/.next/{section}", frontend / ".next")
    # Never follow a link supplied by the built image into the runner filesystem.
    for path in frontend.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise RuntimeError("Unexpected file in production bundle.")

    subprocess.run(["node", ROOT / "tools/check_compiler.mjs", frontend], check=True)
    for path in (frontend / ".next").rglob("*"):
        if path.is_file() and CANARY.encode() in path.read_bytes():
            raise RuntimeError(f"Synthetic private value leaked in {path.name}")


@contextmanager
def services(workspace, revision):
    sys.path.insert(0, str(ROOT / "scripts"))
    from local_storage import local_docker_context

    sys.path.pop(0)
    local_docker_context(os.environ)
    network = "kv-browser-" + secrets.token_hex(8)
    api, web = network + "-api", network + "-web"
    fixture = workspace.parent / "fixture"
    fixture.mkdir()
    (fixture / "fixture_api.py").write_bytes((HERE / "fixture_api.py").read_bytes())
    with ExitStack() as stack:
        docker("network", "create", network)
        stack.callback(docker, "network", "rm", network)
        build(
            workspace,
            "backend",
            api,
            {
                "API_PORT": "8000",
                "API_HOST": "0.0.0.0",
                "PYTHON_VERSION": (workspace / ".python-version").read_text().strip(),
            },
        )
        stack.callback(docker, "image", "rm", api)
        _, public_api = start(stack, api, network, 8000, {}, fixture=fixture)
        build(
            workspace,
            "frontend",
            web,
            {
                "FRONTEND_INTERNAL_PORT": "3000",
                "FRONTEND_HOST": "0.0.0.0",
                "NODE_VERSION": (workspace / ".nvmrc").read_text().strip(),
                "NEXT_PUBLIC_API_URL": public_api,
                "NEXT_PUBLIC_SOURCE_REVISION": revision,
            },
        )
        stack.callback(docker, "image", "rm", web)
        password, salt = secrets.token_hex(32), secrets.token_hex(16)
        hashed = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1)
        clock = base64.b64encode((HERE / "clock.mjs").read_bytes()).decode()
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            origin = f"https://127.0.0.1:{listener.getsockname()[1]}"
            container, upstream = start(
                stack,
                web,
                network,
                3000,
                {
                    "PORT": "3000",
                    "SITE_URL": origin,
                    "ADMIN_ORIGIN": origin,
                    "INTERNAL_API_URL": "http://backend-internal:8000",
                    "ADMIN_PASSWORD_HASH": f"scrypt:{salt}:{hashed.hex()}",
                    "ADMIN_SESSION_DATABASE": "/tmp/sessions.sqlite",
                    "DEV_GATE_DATABASE": "/tmp/preview.sqlite",
                    "API_WRITE_TOKEN": fixture_api.TOKEN,
                    "API_ACCESS_PROXY_SECRET": fixture_api.PROXY_PROOF,
                    "NODE_OPTIONS": "--import=data:text/javascript;base64," + clock,
                    "NEXT_TELEMETRY_DISABLED": "1",
                    "TZ": "UTC",
                },
            )
            inspect_bundle(container, workspace.parent)

        yield {
            "BROWSER_ORIGIN": origin,
            "BROWSER_UPSTREAM": upstream,
            "BROWSER_PASSWORD": password,
            "INTERNAL_API_URL": public_api,
        }


def main():
    allowed = ("HOME", "PATH", "TMPDIR", "LANG", "LC_ALL")
    ambient = {key: os.environ[key] for key in allowed if key in os.environ}
    docker_keys = ("DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG")
    docker_env = {key: os.environ[key] for key in docker_keys if key in os.environ}
    os.environ.clear()
    os.environ.update(ambient, **docker_env, TZ="UTC")
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    with tempfile.TemporaryDirectory(prefix="kv-browser-") as directory:
        tmp = Path(directory)
        # Exclude ignored local credentials and data from the Docker build context.
        source = subprocess.check_output(["git", "archive", revision], cwd=ROOT)
        with tarfile.open(fileobj=io.BytesIO(source)) as files:
            files.extractall(tmp / "source", filter="data")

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
            stderr=subprocess.DEVNULL,
            check=True,
        )
        with services(tmp / "source", revision) as settings:
            subprocess.run(
                ["node", HERE / "check.mjs"],
                cwd=ROOT,
                env={**ambient, **settings, "TZ": "UTC", "BROWSER_CERT": cert, "BROWSER_KEY": key},
                timeout=420,
                check=True,
            )


if __name__ == "__main__":
    main()
