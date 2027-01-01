#!/usr/bin/env python3
"""Load one dotenvx file and launch a command with only its own settings."""

import argparse
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import quote, urlsplit

from bootstrap_tool import install
from local_storage import check_postgres_upgrade, local_docker_context, local_project, local_storage

ROOT = Path(__file__).resolve().parents[1]
OS_INPUTS = {"PATH", "HOME", "LANG", "LC_ALL", "TERM", "NO_COLOR", "TZ", "TMPDIR", "TMP", "TEMP"}
DOCKER_INPUTS = {"DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"}
PUBLIC = {"NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_SOURCE_REVISION"}
DEPLOYMENT_SECRETS = {
    "ADMIN_PASSWORD_HASH",
    "API_ACCESS_PROXY_SECRET",
    "API_WRITE_TOKEN",
    "EDITORIAL_BINDING_KEY",
    "DATABASE_URL",
    "DEV_GATE_PASSWORD_HASH",
    "GARMIN_MAPSHARE_ENCRYPTION_KEY",
    "OPENAI_API_KEY",
    "POSTGRES_PASSWORD",
}
PORTS = {"POSTGRES_PORT", "FRONTEND_PORT", "BACKEND_PORT"}
PREVIEW_LOCAL_SETTINGS = {
    "ADMIN_ORIGIN",
    "API_ACCESS_PROXY_SECRET",
    "API_WRITE_TOKEN",
    "EDITORIAL_BINDING_KEY",
    "BACKEND_PORT",
    "CORS_ORIGINS",
    "FRONTEND_PORT",
    "NEXT_PUBLIC_API_URL",
    "POSTGRES_DATABASE",
    "POSTGRES_PASSWORD",
    "POSTGRES_USER",
    "SITE_URL",
}
BACKEND = {
    "API_HOST",
    "API_PORT",
    "API_ACCESS_PROXY_SECRET",
    "API_WRITE_TOKEN",
    "EDITORIAL_BINDING_KEY",
    "CORS_ORIGINS",
    "DATABASE_URL",
    "DEPLOYMENT_ENVIRONMENT",
    "GARMIN_MAPSHARE_ENCRYPTION_KEY",
    "GARMIN_MAPSHARE_USERNAME",
    "GARMIN_POLL_SECONDS",
    "MEDIA_ROOT",
    "OPENAI_API_KEY",
    "OPENAI_REQUEST_TIMEOUT_SECONDS",
}
FRONTEND = PUBLIC | {
    "ADMIN_ORIGIN",
    "ADMIN_PASSWORD_HASH",
    "API_ACCESS_PROXY_SECRET",
    "API_WRITE_TOKEN",
    "DEPLOYMENT_ENVIRONMENT",
    "FRONTEND_HOST",
    "SITE_URL",
    "UMAMI_SCRIPT_URL",
    "UMAMI_WEBSITE_ID",
}
HOST_DEFAULTS = {
    "API_HOST": "0.0.0.0",
    "API_PORT": "8000",
    "FRONTEND_HOST": "0.0.0.0",
    "FRONTEND_INTERNAL_PORT": "3000",
    "POSTGRES_INTERNAL_PORT": "5432",
}
COMPOSE = (
    BACKEND
    | FRONTEND
    | PORTS
    | HOST_DEFAULTS.keys()
    | {
        "COMPOSE_PROFILES",
        "DEV_GATE_PASSWORD_HASH",
        "POSTGRES_DATABASE",
        "POSTGRES_PASSWORD",
        "POSTGRES_USER",
    }
)


def select(values, names):
    return {name: values[name] for name in names if name in values}


def local_admin_hash(root, values):
    preview = values.get("KV_PREVIEW") == "1"
    source = values.get("KV_LOCAL_ADMIN_CHECKOUT")
    if preview and source:
        primary = Path(source).expanduser().resolve()
    else:
        worktrees = subprocess.check_output(
            ["git", "worktree", "list", "--porcelain", "-z"], cwd=root, text=True
        )
        primary = Path(worktrees.split("\0", 1)[0].removeprefix("worktree "))

    if primary == root:
        ordinary = values
    elif (primary / ".env").exists():
        ordinary = load(primary, "local", {})
    else:
        return ""

    if ordinary.get("KV_PREVIEW") == "1" or ordinary.get("DEPLOYMENT_ENVIRONMENT", "local") not in {
        "",
        "local",
    }:
        raise ValueError("Use the .env from an ordinary LOCAL checkout for admin sign-in.")

    return ordinary.get("ADMIN_PASSWORD_HASH", "")


def ensure_local_input(root):
    path = root / ".env"
    if path.exists():
        return

    example = (root / ".env.example").read_text()
    password = secrets.token_urlsafe(32)
    try:
        descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        return

    with os.fdopen(descriptor, "w") as stream:
        stream.write(example.replace("change-this-local-only-password", password))


def deployment_key(source, target, parent):
    key_dir = Path(parent.get("DEPLOY_CONFIG_DIR", "/etc/knut-vandrar"))
    key = key_dir / (target + ".keys")
    if not key.is_file() or key.is_symlink() or key.stat().st_mode & 0o077:
        raise ValueError(f"Missing or insecure dotenvx key for {target}.")

    names = [
        line.partition("=")[0].strip()
        for line in key.read_text().splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    if names != ["DOTENV_PRIVATE_KEY_" + target.upper()]:
        raise ValueError(f"Use a key file containing only the {target} private key.")
    recipient = "DOTENV_PUBLIC_KEY_" + target.upper()
    public_keys = []
    for line in source.splitlines():
        name, _, value = line.partition("=")
        if name == recipient:
            public_keys.append(value)
        elif "# -fk" in value:
            raise ValueError(f"Unexpected dotenvx key hint in {target}.")
        elif (
            name in DEPLOYMENT_SECRETS
            and value not in ("", "''", '""')
            and not value.lstrip("\"'").startswith("encrypted:")
        ):
            raise ValueError(f"{name} must be encrypted in {target}.")
    if len(public_keys) != 1 or not re.fullmatch(
        r"([\"']?)0[23][a-f0-9]{64}\1", public_keys[0].removesuffix(f" # -fk {key.name}")
    ):
        raise ValueError(f"Missing or invalid dotenvx recipient for {target}.")

    return key.resolve()


def load(root, target, parent):
    filename = ".env"
    if target != "local":
        filename += "." + target
    source = root / filename
    if not source.is_file() or source.is_symlink():
        raise ValueError(f"Expected a regular {filename} in the checkout.")

    contents = source.read_text()
    # Dotenvx supports command substitution. Running configuration as code is unnecessary here.
    if "$(" in contents:
        raise ValueError(f"Command substitution is disabled in {filename}.")
    key = root / ".env.keys"
    if target != "local":
        key = deployment_key(contents, target, parent)

    binary = install(root, "dotenvx")
    with tempfile.TemporaryDirectory() as directory:
        if not key.is_file():
            key = Path(directory) / "empty.keys"
            key.touch(mode=0o600)

        inherited = {"PATH": os.defpath, "HOME": directory}
        if target == "local":
            inherited.update(select(parent, PORTS))
        result = subprocess.run(
            [
                str(binary),
                "get",
                "--strict",
                "--format",
                "json",
                "-f",
                str(source),
                "-fk",
                str(key),
                "--no-armor",
                "--no-native",
                "--no-1password",
                "--no-bitwarden",
            ],
            cwd=directory,
            env=inherited,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            check=False,
        )

    if result.returncode:
        raise ValueError(f"dotenvx could not read {filename} with the selected key.")
    try:
        values = json.loads(result.stdout)
    except ValueError:
        raise ValueError(f"dotenvx returned invalid settings for {filename}.") from None
    if target == "local":
        values.update(select(parent, PORTS))

    return values


def revision(root):
    return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()


def deployment_environment(root, target, values):
    env = HOST_DEFAULTS | select(values, COMPOSE)
    label = {"development": "dev", "production": "prod"}[target]
    if values.get("DEPLOYMENT_ENVIRONMENT", label) != label:
        raise ValueError("DEPLOYMENT_ENVIRONMENT disagrees with the selected deployment file.")
    if label == "dev" and not re.fullmatch(
        r"scrypt:[a-f0-9]{64}:[a-f0-9]{128}", env.get("DEV_GATE_PASSWORD_HASH", "")
    ):
        raise ValueError("Set a valid DEV_GATE_PASSWORD_HASH for the private development site.")
    if env.get("COMPOSE_PROFILES", "") not in {"", "translations"}:
        raise ValueError("The supported deployment Compose profile is translations.")
    # Deployed Postgres is always the selected Compose service and its isolated volume.
    env.pop("DATABASE_URL", None)
    env.pop("MEDIA_ROOT", None)
    env.update(
        COMPOSE_DISABLE_ENV_FILE="1",
        DEPLOYMENT_ENVIRONMENT=label,
        DATABASE_SERVICE_HOST="postgres",
        DOCKER_TARGET="production",
        NEXT_PUBLIC_SOURCE_REVISION=revision(root),
        NODE_VERSION=(root / ".nvmrc").read_text().strip(),
        PYTHON_VERSION=(root / ".python-version").read_text().strip(),
    )

    return env


def backend_environment(root, target, values):
    if target == "test":
        return {
            "DATABASE_URL": "postgresql+psycopg2://fixture:fixture@127.0.0.1:1/kv_disposable_test",
            "API_HOST": "127.0.0.1",
            "API_PORT": "8000",
            "CORS_ORIGINS": "http://127.0.0.1:1",
            "DEPLOYMENT_ENVIRONMENT": "local",
        }

    env = select(HOST_DEFAULTS, BACKEND) | select(values, BACKEND)
    if not env.get("DATABASE_URL"):
        user, password, database = (
            quote(values[key], safe="")
            for key in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE")
        )
        port = values.get("POSTGRES_PORT", "5432")
        env["DATABASE_URL"] = f"postgresql+psycopg2://{user}:{password}@localhost:{port}/{database}"
    env["MEDIA_ROOT"] = str((root / values.get("MEDIA_ROOT", "backend/.media")).resolve())

    return env


def native_test_inputs(parent):
    inputs = {}
    if parent.get("REQUIRE_NATIVE_POSTGRES_TESTS") == "1":
        inputs["REQUIRE_NATIVE_POSTGRES_TESTS"] = "1"

    target = parent.get("TEST_POSTGRES_URL")
    if target:
        try:
            loopback = ip_address(urlsplit(target).hostname or "").is_loopback
        except ValueError:
            loopback = False
        if not loopback:
            raise ValueError("TEST_POSTGRES_URL must use a loopback IP address.")
        inputs["TEST_POSTGRES_URL"] = target

    return inputs


def run_scope(root, target, scope, command, parent):
    values = {}
    if scope == "operations":
        if (root / ".env").exists():
            values = load(root, "local", parent)
    elif target != "test":
        values = load(root, target, parent)

    env = select(parent, OS_INPUTS)
    if scope == "compose":
        env.update(select(parent, DOCKER_INPUTS))
        env.update(deployment_environment(root, target, values))
    elif scope == "operations":
        env.update(select(parent, {"SSH_AUTH_SOCK", *DOCKER_INPUTS, *PORTS}))
        env.update(select(values, {"MEDIA_REMOTE_CHECKOUTS_DIR"}))
        env.update(KV_OPERATION_ROOT=str(root), PYTHONPATH=str(root / "backend/src"))
    elif scope == "backend":
        env.update(backend_environment(root, target, values))
        if target == "test":
            env.update(native_test_inputs(parent))
            with tempfile.TemporaryDirectory(prefix="kv-test-media-") as directory:
                env["MEDIA_ROOT"] = directory

                return subprocess.run(command, env=env, check=False).returncode
    else:
        for path in (root / "frontend").glob(".env*"):
            if path.name in {
                ".env",
                ".env.local",
                f".env.{target}",
                f".env.{target}.local",
                ".env.development",
                ".env.development.local",
                ".env.production",
                ".env.production.local",
            }:
                raise ValueError("Keep Next.js environment overrides outside frontend/.")
        env.update(select(values, PUBLIC))
        env["NEXT_TELEMETRY_DISABLED"] = "1"
        if target == "test":
            env["NEXT_PUBLIC_API_URL"] = "http://127.0.0.1:1"
        else:
            env["NEXT_PUBLIC_SOURCE_REVISION"] = revision(root)

    os.execvpe(command[0], command, env)


def local_compose(args):
    index = 0
    while args[index : index + 1] == ["--profile"]:
        index += 2

    if len(args) <= index or args[index].startswith("-"):
        raise ValueError("Use the checkout's Compose files and project.")
    action, *options = args[index:]
    if action == "config" and options not in (
        ["--quiet"],
        ["--services"],
        ["--volumes"],
        ["--profiles"],
    ):
        raise ValueError("Use a name-only Compose config option or --quiet.")
    if action == "down" and any(
        option.partition("=")[0] in {"-v", "--volumes"} for option in options
    ):
        raise ValueError("Use down without --volumes to preserve local data.")

    env = select(os.environ, OS_INPUTS | DOCKER_INPUTS | {"NODE_VERSION", "PYTHON_VERSION"})
    env["COMPOSE_DISABLE_ENV_FILE"] = "1"
    if action == "version":
        os.execvpe("docker", ["docker", "compose", "version", *options], env)
    if action not in {"config", "setup"}:
        local_docker_context(env)
    if action == "setup":
        ensure_local_input(ROOT)

    values = load(ROOT, "local", os.environ)
    preview = values.get("KV_PREVIEW") == "1"
    require_paths = not (preview and action in {"down", "ps"})
    if preview:
        # Use the preview's own ports and settings even when the calling shell has overrides.
        values = load(ROOT, "local", {})
        if require_paths and not (ROOT / "backend/.media/tracks").is_dir():
            raise ValueError(
                "Preview media is missing. Use the preview launcher or restore its media."
            )
        if action in {"up", "start", "restart", "run"} and not (
            (ROOT / ".env.preview-ready").is_file()
            or args == ["up", "--detach", "--wait", "postgres"]
        ):
            raise ValueError("Initialize this checkout with make dev/preview/start issue=KV-XX.")
    admin_hash = local_admin_hash(ROOT, values)
    if preview:
        values = select(values, PREVIEW_LOCAL_SETTINGS)
    storage = local_storage(ROOT, values, setup=action == "setup", require_paths=require_paths)
    env.update(select(values, COMPOSE - {"COMPOSE_PROFILES", "DATABASE_URL", "MEDIA_ROOT"}))
    env["ADMIN_PASSWORD_HASH"] = admin_hash
    env.update(storage, NEXT_PUBLIC_SOURCE_REVISION=revision(ROOT))
    env["COMPOSE_FILE"] = values.get("COMPOSE_FILE") or "docker-compose.yml"
    if preview:
        env["COMPOSE_FILE"] = "docker-compose.yml:docker-compose.preview.yml"
        env["KV_LOCAL_PROJECT"] = local_project(ROOT, preview=True)
    elif action in {"up", "run", "create"}:
        check_postgres_upgrade(env)
    if action == "setup":
        args = ["config", "--quiet"]

    os.chdir(ROOT)
    os.execvpe("docker", ["docker", "compose", *args], env)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    run = sub.add_parser("run")
    run.add_argument("target", choices=["local", "test", "development", "production"])
    run.add_argument("scope", choices=["backend", "frontend-build", "compose", "operations"])
    run.add_argument("command", nargs=argparse.REMAINDER)
    compose = sub.add_parser("local-compose")
    compose.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command
    if command[:1] == ["--"]:
        command = command[1:]

    try:
        if args.action == "local-compose":
            return local_compose(command)
        if not command:
            parser.error("a command is required")
        if args.scope == "compose" and args.target not in {"development", "production"}:
            parser.error("use scripts/compose.sh for the local Compose project")

        return run_scope(ROOT, args.target, args.scope, command, os.environ)
    except (OSError, KeyError, ValueError, subprocess.CalledProcessError) as error:
        # Avoid echoing subprocess arguments, rendered Compose settings, or secret values.
        if isinstance(error, ValueError):
            parser.exit(1, f"Configuration: {error}\n")
        parser.exit(
            1, "Configuration could not be loaded. Check the selected file and required tools.\n"
        )


if __name__ == "__main__":
    sys.exit(main())
