"""Run native backend tests against one newly allocated PostgreSQL, held entirely in tmpfs."""

import os
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import yaml
from local_storage import local_docker_context

ROOT = Path(__file__).resolve().parents[1]


def main():
    local_docker_context(os.environ)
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
            "POSTGRES_DB=kv_test",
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
            check=False,
        ).returncode:
            if time.monotonic() >= deadline:
                raise SystemExit("The disposable native-test database did not become ready.")
            time.sleep(0.5)
        address = subprocess.check_output(["docker", "port", name, "5432/tcp"], text=True).strip()
        host, port = address.rsplit(":", 1)
        if host != "127.0.0.1" or not port.isdecimal():
            raise SystemExit("The disposable test database lacks a loopback-only publication.")
        url = f"postgresql+psycopg2://postgres:{password}@127.0.0.1:{port}/kv_test"
        env = {
            **os.environ,
            "TEST_POSTGRES_URL": url,
            "REQUIRE_NATIVE_POSTGRES_TESTS": "1",
        }
        # Restore tests stream archives over stdin/stdout. Use this same disposable
        # server's matching clients even when the host has an older PostgreSQL install.
        with tempfile.TemporaryDirectory(prefix="kv-test-pg-clients-") as directory:
            for tool in ("pg_dump", "pg_restore", "createdb", "dropdb", "psql"):
                wrapper = Path(directory) / tool
                wrapper.write_text(
                    "#!/bin/sh\n"
                    "exec docker exec -i --env PGHOST=127.0.0.1 --env PGPORT=5432 "
                    f'--env PGUSER --env PGPASSWORD {name} {tool} "$@"\n'
                )
                wrapper.chmod(0o700)
            env["PATH"] = directory + os.pathsep + env["PATH"]

            return subprocess.run(
                [sys.executable, "-I", "-m", "pytest", "--no-cov", *sys.argv[1:]],
                cwd=ROOT / "backend",
                env=env,
                check=False,
            ).returncode
    finally:
        subprocess.run(
            ["docker", "stop", "--time", "3", name],
            check=True,
            stdout=subprocess.DEVNULL,
        )


if __name__ == "__main__":
    raise SystemExit(main())
