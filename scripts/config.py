#!/usr/bin/env python3
"""Resolve one explicit dotenvx input and launch a process with its own configuration."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import quote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
LOCAL_SERVICES = ".kv-local-services.json"
TARGETS = {"local": "local", "test": "local", "development": "dev", "production": "prod"}
DB = {"POSTGRES_DATABASE", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_INTERNAL_PORT"}
LISTEN = {"API_HOST", "API_PORT", "CORS_ORIGINS"}
GARMIN = {"GARMIN_MAPSHARE_USERNAME", "GARMIN_MAPSHARE_ENCRYPTION_KEY", "GARMIN_POLL_SECONDS"}
PROVIDER = {"OPENAI_API_KEY", "OPENAI_REQUEST_TIMEOUT_SECONDS"}
PUBLIC = {"NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_SOURCE_REVISION"}
WEB = PUBLIC | {
    "INTERNAL_API_URL",
    "FRONTEND_HOST",
    "SITE_URL",
    "ADMIN_ORIGIN",
    "ADMIN_PASSWORD_HASH",
    "API_WRITE_TOKEN",
    "DEPLOYMENT_ENVIRONMENT",
    "UMAMI_SCRIPT_URL",
    "UMAMI_WEBSITE_ID",
}
API = LISTEN | GARMIN | PROVIDER | {"API_WRITE_TOKEN", "DEPLOYMENT_ENVIRONMENT", "MEDIA_ROOT"}
PORTS = {"POSTGRES_PORT", "BACKEND_PORT", "FRONTEND_PORT"}
SENSITIVE = {
    "POSTGRES_PASSWORD",
    "DATABASE_URL",
    "API_WRITE_TOKEN",
    "OPENAI_API_KEY",
    "GARMIN_MAPSHARE_ENCRYPTION_KEY",
    "ADMIN_PASSWORD_HASH",
    "DEV_GATE_PASSWORD_HASH",
}
CONFIG = (
    {"COMPOSE_PROFILES"}
    | DB
    | LISTEN
    | GARMIN
    | PROVIDER
    | WEB
    | PORTS
    | SENSITIVE
    | {
        "DOCKER_TARGET",
        "DATABASE_SERVICE_HOST",
        "FRONTEND_INTERNAL_PORT",
        "MEDIA_ROOT",
        "MEDIA_REMOTE_CHECKOUTS_DIR",
    }
)
# In particular, credential variables, COMPOSE_FILE/PROFILES and loader-control variables never pass through.
OS_INPUTS = {"PATH", "HOME", "LANG", "LC_ALL", "TERM", "NO_COLOR", "TZ", "TMPDIR", "TMP", "TEMP"}
DOCKER_INPUTS = {"DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"}
SCOPES = ("compose", "backend", "frontend", "frontend-build", "operations")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def select(values, names):
    return {k: values[k] for k in sorted(names) if k in values}


def source_file(root, target):
    return root / ({"test": ".env.example", "local": ".env"}.get(target, ".env." + target))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def ensure_local_input(root):
    path = root / ".env"
    if not path.exists():
        import secrets

        text = (
            (root / ".env.example")
            .read_text()
            .replace(
                "POSTGRES_PASSWORD=change-this-local-only-password",
                "POSTGRES_PASSWORD=" + secrets.token_urlsafe(32),
            )
        )
        with open(path, "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
            stream.write(text)


def load(root, target, parent, *, binary=None):
    source = source_file(root, target)
    require(
        source.is_file() and not source.is_symlink(),
        f"Missing or aliased configuration for {target}.",
    )
    deployment = target in ("development", "production")
    if target != "test":
        forbidden = CONFIG & parent.keys()
        if target == "local":
            forbidden -= PORTS

        forbidden |= {
            k
            for k in parent
            if k.startswith("DOTENV_") or k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES")
        }
        require(
            not forbidden, "Conflicting inherited configuration: " + ", ".join(sorted(forbidden))
        )

    text = source.read_text()
    require("$(" not in text, "Shell command substitution is not supported in configuration.")
    keys = root / ".env.keys"
    public_key = "DOTENV_PUBLIC_KEY"
    if deployment:
        public_key += "_" + target.upper()
        require(
            not text.startswith("# Awaiting owner provisioning"),
            f"{target} configuration awaits owner provisioning.",
        )
        keys = Path(parent.get("DEPLOY_CONFIG_DIR", "/etc/knut-vandrar")) / (target + ".keys")
        require(
            keys.is_file() and not keys.is_symlink() and (keys.stat().st_mode & 0o077) == 0,
            f"Missing or insecure key file for {target}.",
        )
        # dotenvx records an explicit -fk filename on the recipient line only.
        recipients = [
            line.removeprefix(public_key + "=").rstrip().removesuffix(f" # -fk {keys.name}")
            for line in text.splitlines()
            if line.startswith(public_key + "=")
        ]
        require(
            len(recipients) == 1 and re.fullmatch(r"([\"']?)0[23][a-f0-9]{64}\1", recipients[0]),
            f"Missing {target} ciphertext recipient.",
        )
        key_names = [
            line.split("=", 1)[0].strip()
            for line in keys.read_text().splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        ]
        require(
            key_names == ["DOTENV_PRIVATE_KEY_" + target.upper()],
            f"Key file must contain only the selected {target} private key.",
        )
        seen = set()
        for line in text.splitlines():
            if not line.strip() or line.lstrip().startswith("#"):
                continue

            name, sep, value = line.partition("=")
            require(
                sep and name in (CONFIG | {public_key}),
                f"Unexpected configuration entry in {target}.",
            )
            require(name not in seen, f"Duplicate configuration entry in {target}.")
            seen.add(name)
            if name != public_key:
                require(not re.search(r"#[ \t]*-fk\b", value), f"Unexpected key hint in {target}.")
            if name in SENSITIVE:
                require(
                    value in ("", "''", '""') or value.lstrip("\"'").startswith("encrypted:"),
                    f"{name} must be encrypted.",
                )
    if binary is None:
        binary = subprocess.check_output(
            [sys.executable, str(root / "scripts/bootstrap_tool.py"), "dotenvx"],
            env=select(parent, OS_INPUTS),
            text=True,
        ).strip()
    # A separate empty working directory contains no discovery files or adjacent private keys.
    with tempfile.TemporaryDirectory() as temporary:
        if target != "test" and keys.is_file():
            key_file = keys
        else:
            key_file = Path(temporary) / "empty.keys"
        if not key_file.exists():
            key_file.touch(mode=0o600)

        isolated = {"PATH": os.defpath, "HOME": temporary}
        if target == "local":
            isolated.update(select(parent, PORTS))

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
                str(key_file),
                "--no-armor",
                "--no-native",
                "--no-1password",
                "--no-bitwarden",
            ],
            env=isolated,
            cwd=temporary,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            check=False,
        )

    require(
        result.returncode == 0, f"dotenvx could not resolve the selected {target} file and key."
    )
    values = decoded_settings(result.stdout, target, public_key)
    if target == "local":
        values.update(select(parent, PORTS))

    return validate(values, target)


def decoded_settings(output, target, public_key):
    """Report unknown setting names without exposing the values returned by dotenvx."""
    try:
        values = json.loads(output)
    except (UnicodeError, ValueError):
        raise ValueError("dotenvx returned invalid configuration.") from None

    require(
        isinstance(values, dict) and all(isinstance(v, str) for v in values.values()),
        "Invalid configuration values.",
    )
    unexpected = values.keys() - CONFIG - {public_key}
    if unexpected:
        message = "Unexpected configuration names: " + ", ".join(sorted(unexpected))
        if target == "local" and "MAPS_OPENFREEMAP_PERMISSION_CONFIRMED" in unexpected:
            message += (
                ". Remove MAPS_OPENFREEMAP_PERMISSION_CONFIRMED from the ignored root .env. "
                "There is no replacement. Preserve other settings and retry the same command."
            )

        raise ValueError(message)

    values.pop(public_key, None)

    return values


def validate(values, target):
    env = dict(values)

    def default(key, value):
        if not env.get(key):
            env[key] = value

    profiles = env.get("COMPOSE_PROFILES", "")
    require(
        profiles in ("", "translations")
        and (not profiles or target in ("development", "production")),
        "Select local translation workers explicitly; only the translations deployment profile is supported.",
    )
    expected = TARGETS[target]
    default("DEPLOYMENT_ENVIRONMENT", expected)
    require(
        env["DEPLOYMENT_ENVIRONMENT"] == expected,
        "DEPLOYMENT_ENVIRONMENT disagrees with the selected file.",
    )

    docker_target = "production"
    if expected == "local":
        docker_target = "development"

    for key, value in {
        "API_PORT": "8000",
        "FRONTEND_INTERNAL_PORT": "3000",
        "POSTGRES_INTERNAL_PORT": "5432",
        "API_HOST": "0.0.0.0",
        "FRONTEND_HOST": "0.0.0.0",
        "DATABASE_SERVICE_HOST": "postgres",
        "MEDIA_ROOT": "./backend/.media",
        "OPENAI_REQUEST_TIMEOUT_SECONDS": "600",
        "GARMIN_POLL_SECONDS": "120",
        "DOCKER_TARGET": docker_target,
    }.items():
        default(key, value)

    for key, peer in (
        ("FRONTEND_PORT", "FRONTEND_INTERNAL_PORT"),
        ("BACKEND_PORT", "API_PORT"),
        ("POSTGRES_PORT", "POSTGRES_INTERNAL_PORT"),
    ):
        default(key, env[peer])

    for key in PORTS | {"API_PORT", "FRONTEND_INTERNAL_PORT", "POSTGRES_INTERNAL_PORT"}:
        require(
            bool(re.fullmatch(r"[0-9]+", env[key])) and 1 <= int(env[key]) <= 65535,
            f"Invalid {key}.",
        )

    require(env["DATABASE_SERVICE_HOST"] == "postgres", "Compose database host must be postgres.")
    require(
        env["DOCKER_TARGET"] == docker_target,
        "DOCKER_TARGET disagrees with the selected environment.",
    )
    for name in ("POSTGRES_DATABASE", "POSTGRES_USER", "POSTGRES_PASSWORD"):
        require(env.get(name), f"Missing {name}.")

    for name in ("API_HOST", "FRONTEND_HOST"):
        require(re.fullmatch(r"[a-zA-Z0-9.:-]+", env[name]), f"Invalid {name}.")
    if not env.get("DATABASE_URL"):
        user, password, db = (
            quote(env[key], safe="")
            for key in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE")
        )
        env["DATABASE_URL"] = (
            f"postgresql+psycopg2://{user}:{password}@localhost:{env['POSTGRES_PORT']}/{db}"
        )

    try:
        dburl = urlsplit(env["DATABASE_URL"])
        require(
            dburl.scheme in ("postgresql", "postgresql+psycopg2")
            and dburl.hostname
            and dburl.path.strip("/")
            and dburl.port != 0,
            "Invalid DATABASE_URL.",
        )
    except ValueError:
        raise ValueError("Invalid DATABASE_URL.") from None

    for name in (
        "SITE_URL",
        "ADMIN_ORIGIN",
        "NEXT_PUBLIC_API_URL",
        "INTERNAL_API_URL",
        "CORS_ORIGINS",
    ):
        require(env.get(name), f"Missing {name}.")
        urls = [env[name]]
        if name == "CORS_ORIGINS":
            urls = env[name].split(",")

        for value in urls:
            try:
                url = urlsplit(value.strip())
                require(
                    url.scheme in ("https", "http")
                    and url.hostname
                    and not url.username
                    and not url.password
                    and url.port != 0
                    and not url.query
                    and not url.fragment,
                    f"Invalid {name}.",
                )
                if name in ("CORS_ORIGINS", "SITE_URL", "ADMIN_ORIGIN"):
                    require(
                        url.path in ("", "/") and (expected == "local" or url.scheme == "https"),
                        f"Invalid {name}.",
                    )
            except ValueError:
                raise ValueError(f"Invalid {name}.") from None

    for key, minimum in (("OPENAI_REQUEST_TIMEOUT_SECONDS", 1), ("GARMIN_POLL_SECONDS", 60)):
        require(env[key].isdecimal() and int(env[key]) >= minimum, f"Invalid {key}.")
    if env.get("API_WRITE_TOKEN"):
        require(
            re.fullmatch(r"[A-Za-z0-9_-]{43,128}", env["API_WRITE_TOKEN"]),
            "Invalid API_WRITE_TOKEN.",
        )
    if env.get("GARMIN_MAPSHARE_ENCRYPTION_KEY"):
        require(
            re.fullmatch(r"[A-Za-z0-9_-]{43}=", env["GARMIN_MAPSHARE_ENCRYPTION_KEY"]),
            "Invalid Garmin domain key.",
        )

    for name in ("ADMIN_PASSWORD_HASH", "DEV_GATE_PASSWORD_HASH"):
        if env.get(name):
            if name == "DEV_GATE_PASSWORD_HASH":
                salt = r"[a-f0-9]{64}"
            else:
                salt = r"[^:\n]+"

            require(re.fullmatch(rf"scrypt:{salt}:[a-f0-9]{{128}}", env[name]), f"Invalid {name}.")
    if expected == "dev":
        require(
            env.get("DEV_GATE_PASSWORD_HASH"),
            "Private development preview requires DEV_GATE_PASSWORD_HASH.",
        )
    if env.get("UMAMI_WEBSITE_ID"):
        require(
            re.fullmatch(
                r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}", env["UMAMI_WEBSITE_ID"]
            ),
            "Invalid UMAMI_WEBSITE_ID.",
        )
        url = urlsplit(env.get("UMAMI_SCRIPT_URL", ""))
        require(
            url.scheme == "https"
            and url.hostname
            and not url.username
            and not url.password
            and not url.query
            and not url.fragment,
            "Invalid UMAMI_SCRIPT_URL.",
        )
    if target == "test":
        env["DATABASE_URL"] = "postgresql+psycopg2://fixture:fixture@127.0.0.1:1/kv_disposable_test"
        for name in (
            "NEXT_PUBLIC_API_URL",
            "INTERNAL_API_URL",
            "SITE_URL",
            "ADMIN_ORIGIN",
            "CORS_ORIGINS",
        ):
            env[name] = "http://127.0.0.1:1"

    return env


def local_services(root, values):
    """Project validated inputs into Compose's explicit per-service runtime environments."""
    v = values
    database = select(v, DB | LISTEN) | {"DATABASE_SERVICE_HOST": "postgres", "DATABASE_URL": ""}
    frontend = select(v, WEB) | {
        "INTERNAL_API_URL": "http://backend:" + v["API_PORT"],
        "PORT": v["FRONTEND_INTERNAL_PORT"],
        "ADMIN_SESSION_DATABASE": "/admin-data/sessions.sqlite",
        "DEV_GATE_DATABASE": "/app/.preview/attempts.sqlite",
    }
    revision = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "HEAD"],
        capture_output=True,
        env={"PATH": os.defpath},
        text=True,
    )
    if revision.returncode == 0:
        frontend["NEXT_PUBLIC_SOURCE_REVISION"] = revision.stdout.strip()

    tracks = str((root / v["MEDIA_ROOT"] / "tracks").absolute())

    def tracks_mount(target, read_only=False):
        return {
            "type": "bind",
            "source": tracks,
            "target": target,
            "read_only": read_only,
            "bind": {"create_host_path": False},
        }

    build = {"target": "development", "args": select(v, {"API_HOST", "API_PORT"})}
    services = {
        "storage-check": {
            "environment": {"LOCAL_DATABASE": v["POSTGRES_DATABASE"]},
            "volumes": [tracks_mount("/stores/tracks", True)],
        },
        "postgres": {
            "command": ["postgres", "-p", v["POSTGRES_INTERNAL_PORT"]],
            "ports": [f"{v['POSTGRES_PORT']}:{v['POSTGRES_INTERNAL_PORT']}"],
            "environment": {
                "POSTGRES_DB": v["POSTGRES_DATABASE"],
                "POSTGRES_USER": v["POSTGRES_USER"],
                "POSTGRES_PASSWORD": v["POSTGRES_PASSWORD"],
                "PGPORT": v["POSTGRES_INTERNAL_PORT"],
            },
        },
        "migrate": {
            "build": build,
            "environment": database
            | select(v, {"GARMIN_MAPSHARE_ENCRYPTION_KEY"})
            | {"MEDIA_ROOT": "/media"},
            "volumes": [tracks_mount("/media/tracks")],
        },
        "backend": {
            "build": build,
            "environment": database | select(v, API) | {"MEDIA_ROOT": "/media"},
            "volumes": [tracks_mount("/media/tracks")],
            "ports": [f"{v['BACKEND_PORT']}:{v['API_PORT']}"],
        },
        "translation-worker": {"build": build, "environment": database | select(v, PROVIDER)},
        "frontend": {
            "build": {
                "target": "development",
                "args": select(frontend, PUBLIC)
                | select(v, {"FRONTEND_INTERNAL_PORT", "FRONTEND_HOST"}),
            },
            "environment": frontend,
            "ports": [f"{v['FRONTEND_PORT']}:{v['FRONTEND_INTERNAL_PORT']}"],
        },
    }
    # Compose interpolates all strings in its input, including a literal dollar in a password.
    return (json.dumps({"services": services}, indent=2).replace("$", "$$") + "\n").encode()


def prepare_local(root, parent, binding=None):
    ensure_local_input(root)
    source = source_file(root, "local")
    before = digest(source)
    values = load(root, "local", parent)
    if binding:
        tracks = (root / values["MEDIA_ROOT"] / "tracks").resolve()
        require(
            str(tracks) == binding["tracks"] and values["POSTGRES_DATABASE"] == binding["database"],
            "Track path or database selection changed since setup. Preserve the existing binding.",
        )

    payload = local_services(root, values)
    require(before == digest(source), "Local configuration changed during setup; retry.")
    path = root / LOCAL_SERVICES
    require(not path.is_symlink(), "Generated local service file cannot be symlinked.")
    with tempfile.NamedTemporaryFile(dir=root, prefix=".kv-config-", delete=False) as file:
        tmp = Path(file.name)
        try:
            file.write(payload)
            file.flush()
            os.fsync(file.fileno())
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)

    return {"source": before, "services": hashlib.sha256(payload).hexdigest()}


def run_scope(root, target, scope, command, parent):
    if scope in ("frontend", "frontend-build"):
        require(
            not any(
                (root / "frontend" / n).exists()
                for n in (
                    ".env",
                    ".env.local",
                    ".env.development",
                    ".env.development.local",
                    ".env.production",
                    ".env.production.local",
                    ".env.test",
                    ".env.test.local",
                )
            ),
            "Remove or relocate framework-local environment overrides before using the scoped frontend launcher.",
        )

    values = load(root, target, parent)
    env = select(parent, OS_INPUTS)
    if scope == "compose":
        env.update(select(parent, DOCKER_INPUTS))
        env["COMPOSE_DISABLE_ENV_FILE"] = "1"
        if target != "local":
            env.update(
                select(
                    values,
                    CONFIG
                    - {
                        "DATABASE_URL",
                        "MEDIA_REMOTE_CHECKOUTS_DIR",
                        "MEDIA_ROOT",
                        "INTERNAL_API_URL",
                    },
                )
            )
            env["NODE_VERSION"] = (root / ".nvmrc").read_text().strip()
            env["PYTHON_VERSION"] = (root / ".python-version").read_text().strip()
    elif scope == "backend":
        env.update(select(values, API | {"DATABASE_URL"}))
        if target != "test":
            env["MEDIA_ROOT"] = str((root / values["MEDIA_ROOT"]).resolve())
        if target == "test":
            native = parent.get("TEST_POSTGRES_URL")
            if native:
                try:
                    loopback = ip_address(urlsplit(native).hostname or "").is_loopback
                except ValueError:
                    loopback = False

                require(
                    loopback,
                    "TEST_POSTGRES_URL must select a disposable loopback PostgreSQL instance.",
                )
                env["TEST_POSTGRES_URL"] = native
            if parent.get("REQUIRE_NATIVE_POSTGRES_TESTS") == "1":
                env["REQUIRE_NATIVE_POSTGRES_TESTS"] = "1"
    elif scope in ("frontend", "frontend-build"):
        if scope == "frontend-build":
            env.update(select(values, PUBLIC))
        else:
            names = set(WEB)
            if target == "development":
                names.add("DEV_GATE_PASSWORD_HASH")

            env.update(select(values, names))
            env["PORT"] = values["FRONTEND_INTERNAL_PORT"]
    elif scope == "operations":
        env.update(select(values, {"MEDIA_REMOTE_CHECKOUTS_DIR"}))
        env.update(select(parent, {"SSH_AUTH_SOCK"}))
        env.update(KV_OPERATION_ROOT=str(root), PYTHONPATH=str(root / "backend/src"))
    if target != "test" and (
        scope in ("frontend", "frontend-build") or (scope == "compose" and target != "local")
    ):
        rev = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "HEAD"],
            capture_output=True,
            env=select(parent, OS_INPUTS),
            text=True,
        )
        if rev.returncode == 0:
            env["NEXT_PUBLIC_SOURCE_REVISION"] = rev.stdout.strip()
    if target == "test" and scope in ("backend", "frontend"):
        with tempfile.TemporaryDirectory(prefix="kv-test-") as work:
            if scope == "backend":
                env["MEDIA_ROOT"] = str(Path(work) / "media")
            else:
                env["ADMIN_SESSION_DATABASE"] = str(Path(work) / "sessions.sqlite")
                env["DEV_GATE_DATABASE"] = str(Path(work) / "preview.sqlite")

            return subprocess.run(command, env=env, check=False).returncode

    os.execvpe(command[0], command, env)


def local_compose(args):
    # The wrapper and plain Compose consume the identical generated service projection.
    env = select(os.environ, OS_INPUTS | DOCKER_INPUTS) | {"COMPOSE_DISABLE_ENV_FILE": "1"}
    forbidden = (CONFIG - PORTS) & os.environ.keys()
    forbidden |= {
        k
        for k in os.environ
        if k.startswith("DOTENV_") or k in ("COMPOSE_FILE", "COMPOSE_ENV_FILES")
    }
    require(not forbidden, "Conflicting inherited configuration: " + ", ".join(sorted(forbidden)))
    index = 0
    while args[index : index + 1] == ["--profile"]:
        require(len(args) > index + 1, "A Compose profile name is required.")
        index += 2

    require(
        len(args) > index and not args[index].startswith("-"),
        "Use the checkout-bound Compose project and files.",
    )
    action = args[index]
    if action != "version":
        from local_storage import binding_from

        binding = binding_from(ROOT)
        identity = binding.get("configuration", {})
        require(
            identity.get("source") == digest(ROOT / ".env")
            and identity.get("services") == digest(ROOT / LOCAL_SERVICES),
            "Local configuration is stale. Run make setup.",
        )
        projection = json.loads((ROOT / LOCAL_SERVICES).read_bytes())["services"]
        for key, service in (
            ("POSTGRES_PORT", "postgres"),
            ("BACKEND_PORT", "backend"),
            ("FRONTEND_PORT", "frontend"),
        ):
            if key in os.environ:
                require(
                    projection[service]["ports"][0].split(":")[0] == os.environ[key],
                    "Port override differs from setup. Run make setup with the selected local ports.",
                )
    if action == "config":
        require(
            args[index + 1 :] in (["--services"], ["--volumes"], ["--quiet"], ["--profiles"]),
            "Use a name-only Compose config option.",
        )
    if action not in ("config", "version", "build"):
        subprocess.run(
            [sys.executable, str(ROOT / "scripts/local_storage.py"), "check"],
            env=env,
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            check=True,
        )

    os.chdir(ROOT)
    os.execvpe(
        "docker",
        [
            "docker",
            "compose",
            "-f",
            "docker-compose.yml",
            "-f",
            "docker-compose.override.yml",
            *args,
        ],
        env,
    )


def main():
    if sys.argv[1:2] == ["local-compose"]:
        local_compose(sys.argv[2:])

        return

    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    run = sub.add_parser("run")
    run.add_argument("target", choices=TARGETS)
    run.add_argument("scope", choices=SCOPES)
    run.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()

    if args.command[:1] == ["--"]:
        command = args.command[1:]
    else:
        command = args.command
    if not command:
        parser.error("Choose a command to run.")

    sys.exit(run_scope(ROOT, args.target, args.scope, command, os.environ))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Configuration: {error}")
