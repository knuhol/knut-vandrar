"""Run native backend tests against one newly allocated PostgreSQL, held entirely in tmpfs."""

import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

import yaml
from local_storage import local_docker_context

ROOT = Path(__file__).resolve().parents[1]


def main():
    local_docker_context()
    image = yaml.safe_load((ROOT / "docker-compose.yml").read_text())["services"]["postgres"][
        "image"
    ]
    password = secrets.token_hex(24)
    name = "kv-native-test-" + secrets.token_hex(12)
    subprocess.run(
        [
            "docker",
            "run",
            "--detach",
            "--rm",
            "--name",
            name,
            "--publish",
            "127.0.0.1::5432",
            "--tmpfs",
            "/var/lib/postgresql",
            "--env",
            "POSTGRES_PASSWORD",
            "--env",
            "POSTGRES_INITDB_ARGS=--locale=C --encoding=UTF8",
            image,
        ],
        env={**os.environ, "POSTGRES_PASSWORD": password},
        check=True,
        stdout=subprocess.DEVNULL,
    )
    try:
        deadline = time.monotonic() + 90
        while subprocess.run(
            ["docker", "exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ).returncode:
            if time.monotonic() >= deadline:
                raise SystemExit("The disposable native-test database did not become ready.")
            time.sleep(0.5)
        address = subprocess.check_output(["docker", "port", name, "5432/tcp"], text=True).strip()
        host, port = address.rsplit(":", 1)
        if host != "127.0.0.1" or not port.isdecimal():
            raise SystemExit("The disposable test database lacks a loopback-only publication.")
        url = f"postgresql+psycopg2://postgres:{password}@127.0.0.1:{port}/postgres"
        # Current native suites consume five issue-specific names; all point at this one test cluster.
        env = {**os.environ, "DATABASE_URL": url, "REQUIRE_NATIVE_POSTGRES_TESTS": "1"}
        env.update({f"KV{issue}_TEST_POSTGRES_URL": url for issue in (45, 48, 54, 55, 56)})
        return subprocess.run(
            [sys.executable, "-m", "pytest", "--no-cov"], cwd=ROOT / "backend", env=env
        ).returncode
    finally:
        subprocess.run(
            ["docker", "stop", "--time", "3", name],
            check=True,
            stdout=subprocess.DEVNULL,
        )


if __name__ == "__main__":
    raise SystemExit(main())
