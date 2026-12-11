#!/usr/bin/env python3
"""Bind one local Compose checkout to its PostgreSQL, media, tracks, session and preview stores."""

import argparse
import fcntl
import json
import os
import re
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OVERRIDE = "docker-compose.override.yml"
BINDING = "x-knut-local-storage"
MARKER = ".knut-vandrar-storage"
WITNESS = ".kv-storage-checkout"
LABEL = "se.knut.vandrar.storage"
VOLUMES = {
    "postgres": "postgres_data_v18",
    "gallery": "gallery_media",
    "sessions": "admin_sessions",
}
ROLES = (*VOLUMES, "tracks", "preview")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args: str) -> str:
    result = subprocess.run(
        args,
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode:
        # Compose config and Docker inspection can contain credentials. Report only the operation.
        raise ValueError(
            f"{args[0]} {args[1]} failed (exit {result.returncode}). Check the local Docker context and configuration."
        )
    return result.stdout.strip()


def compose(root, *args, bound=True):
    files = ["-f", str(root / "docker-compose.yml")]
    if bound:
        files += ["-f", str(root / OVERRIDE)]
    return run("docker", "compose", "--project-directory", str(root), *files, *args)


def binding_from(root, *, ready=True, refresh_runtimes=False):
    path = root / OVERRIDE
    require(
        path.is_file() and not path.is_symlink(), "Local storage has no binding. Run make setup."
    )
    try:
        document = json.loads(path.read_text())
        binding = document[BINDING]
        require(
            binding["checkout"] == str(root), "Storage binding belongs to a different checkout."
        )
        expected = override(binding, root)
        if refresh_runtimes and document != expected:
            # Runtime pins are derived. Replace only those fields, never a user's custom override.
            for name in ("backend", "migrate", "translation-worker", "frontend"):
                document["services"][name]["build"]["args"] = {
                    **document["services"][name]["build"]["args"],
                    **expected["services"][name]["build"]["args"],
                }
            document["services"]["storage-check"]["image"] = expected["services"]["storage-check"][
                "image"
            ]
            require(
                document == expected, "Local storage override differs from its generated binding."
            )
            publish_override(root, expected)
        require(
            document == expected,
            "Local overrides or runtime pins have changed. Run make setup or review the existing file.",
        )
        require(
            (root / WITNESS).is_dir() and not (root / WITNESS).is_symlink(),
            "Missing or aliased checkout identity.",
        )
        require(
            not ready or binding["ready"],
            "Storage setup is incomplete. Resume make setup before starting.",
        )
        return binding
    except (KeyError, TypeError, json.JSONDecodeError) as exc:
        raise ValueError(
            "Existing Compose override is not a managed storage binding. Preserve it for owner review."
        ) from exc


def publish_override(root: Path, document: dict, *, first=False):
    # Readers see either the complete previous binding or the complete new one.
    # link() also refuses to overwrite a user-supplied override on first setup.
    with tempfile.TemporaryDirectory(dir=root, prefix=".kv-binding-") as temporary:
        staged = Path(temporary) / OVERRIDE
        with staged.open("x") as out:
            out.write(json.dumps(document, indent=2) + "\n")
            out.flush()
            os.fsync(out.fileno())
        if first:
            os.link(staged, root / OVERRIDE)
        else:
            os.replace(staged, root / OVERRIDE)


def override(binding, root):
    python = (root / ".python-version").read_text().strip()
    node = (root / ".nvmrc").read_text().strip()
    args = {"build": {"args": {"PYTHON_VERSION": python}}}
    return {
        BINDING: binding,
        "name": binding["project"],
        "volumes": {
            key: {"external": True, "name": binding["volumes"][role]}
            for role, key in VOLUMES.items()
        },
        "services": {
            "storage-check": {
                "image": f"python:{python}-slim",
                "volumes": [
                    {
                        "type": "bind",
                        "source": str(root / WITNESS),
                        "target": "/bound-checkout",
                        "read_only": True,
                        "bind": {"create_host_path": False},
                    }
                ],
            },
            "backend": args,
            "migrate": args,
            "translation-worker": args,
            "frontend": {"build": {"args": {"NODE_VERSION": node}}},
        },
    }


def host_targets(config, root):
    backend = config["services"]["backend"]
    mount = next(v for v in backend["volumes"] if v["target"] == "/media/tracks")
    require(mount["type"] == "bind", "Local tracks must be an identified host directory.")
    tracks = Path(mount["source"]).resolve()
    require(
        tracks.name == "tracks" and tracks != root and not root.is_relative_to(tracks),
        "Tracks cannot overlap the checkout root or its ancestors.",
    )
    require(
        not any((p / MARKER).exists() for p in tracks.parents),
        "Track path is nested in an owned storage root.",
    )
    preview = (root / "frontend/.preview").resolve()
    require(
        preview == root / "frontend/.preview"
        and not tracks.is_relative_to(preview)
        and not preview.is_relative_to(tracks),
        "Local preview and track stores overlap or are aliased.",
    )
    database = config["services"]["postgres"]["environment"]["POSTGRES_DB"]
    require(
        database and database not in ("template0", "template1", "postgres"),
        "Select a dedicated local application database.",
    )
    services = config["services"]
    postgres_hosts = {"postgres", *services["postgres"]["networks"]["default"]["aliases"]}
    postgres_hosts.difference_update(name for name in services if name != "postgres")
    for service in ("backend", "migrate"):
        env = config["services"][service]["environment"]
        require(
            not env.get("DATABASE_URL")
            and env["POSTGRES_DATABASE"] == database
            and env["DATABASE_SERVICE_HOST"] in postgres_hosts,
            f"{service} must connect to the bound local PostgreSQL service and database.",
        )
    return str(tracks), database


def marker_value(binding, role):
    return f"{binding['owner']} {role}\n"


def verify_stores(binding, roots, claim=False):
    """Validate the entire set before creating any marker. An exclusive marker prevents double adoption."""
    missing = []
    if binding["recovery_set"] and "postgres" in roots:
        postgres = roots["postgres"]
        clusters = [
            version
            for version in (postgres / "PG_VERSION", *postgres.glob("*/docker/PG_VERSION"))
            if version.is_file() and (version.parent / "global/pg_control").is_file()
        ]
        require(
            len(clusters) == 1,
            "Adoption requires one initialized PostgreSQL cluster in its matched volume.",
        )
    for role, directory in roots.items():
        marker = directory / MARKER
        require(directory.is_dir(), f"Missing {role} store.")
        if marker.is_symlink():
            raise ValueError(f"Unsafe {role} ownership marker.")
        if marker.exists():
            require(
                marker.is_file() and marker.read_text() == marker_value(binding, role),
                f"{role} belongs to another binding.",
            )
        else:
            require(claim, f"Unclaimed {role} store. Run setup before starting.")
            require(
                binding["recovery_set"] or next(directory.iterdir(), None) is None,
                f"Nonempty unowned {role} store. Preserve it for explicit adoption.",
            )
            missing.append((role, marker))
    for role, marker in missing:
        with marker.open("x") as out:
            out.write(marker_value(binding, role))


def check_checkout(current, bound):
    require(current.samefile(bound), "Binding belongs to a different physical checkout.")


def mounted_check(claim):
    document = json.loads(Path("/binding.json").read_text())
    binding = document[BINDING]
    if not claim:
        for service, key, file in [
            ("frontend", "NODE_VERSION", "/runtime/node"),
            ("migrate", "PYTHON_VERSION", "/runtime/python"),
        ]:
            require(
                document["services"][service]["build"]["args"][key]
                == Path(file).read_text().strip(),
                "Runtime pins changed. Run make setup before starting.",
            )
    require(claim or binding["ready"], "Incomplete storage setup. No writer may start.")
    check_checkout(Path("/current-checkout"), Path("/bound-checkout"))
    require(
        os.environ["LOCAL_PROJECT"] == binding["project"]
        and os.environ["LOCAL_DATABASE"] == binding["database"],
        "Project or database differs from its stored binding.",
    )
    verify_stores(binding, {role: Path("/stores") / role for role in ROLES}, claim)


def volume_details(name):
    if not run(
        "docker", "volume", "ls", "--filter", f"name=^{re.escape(name)}$", "--format", "{{.Name}}"
    ):
        return None
    info = json.loads(run("docker", "volume", "inspect", name))[0]
    require(
        info["Name"] == name and info["Driver"] == "local" and not info.get("Options"),
        f"Volume {name} has a nonlocal or aliased storage driver. Review its binding.",
    )
    return info


def check_volumes(binding, initialize=False):
    missing = []
    adopted = bool(binding["recovery_set"])
    for role, name in binding["volumes"].items():
        info = volume_details(name)
        if not info:
            require(initialize and not adopted, f"Missing bound {role} volume.")
            missing.append((role, name))
            continue
        labels = info.get("Labels") or {}
        if adopted:
            require(
                labels.get("com.docker.compose.project") == binding["project"]
                and labels.get("com.docker.compose.volume") == VOLUMES[role],
                f"Existing {role} volume does not have the expected project and role.",
            )
        else:
            require(
                labels.get(LABEL) == marker_value(binding, role).strip(),
                f"Unexpected owner of {role} volume.",
            )
    for role, name in missing:
        run(
            "docker",
            "volume",
            "create",
            "--label",
            f"{LABEL}={marker_value(binding, role).strip()}",
            name,
        )
    if missing:
        check_volumes(binding)


def live_mounts(root, binding):
    expected = {
        "/var/lib/postgresql": binding["volumes"]["postgres"],
        "/media": binding["volumes"]["gallery"],
        "/media/tracks": binding["tracks"],
        "/admin-data": binding["volumes"]["sessions"],
        "/app/.preview": str(root / "frontend/.preview"),
    }
    for cid in run(
        "docker", "ps", "-aq", "--filter", f"label=com.docker.compose.project={binding['project']}"
    ).splitlines():
        # Format output narrowly. Container inspection includes secrets in Config.Env.
        labels = json.loads(run("docker", "inspect", "--format", "{{json .Config.Labels}}", cid))
        checkout = labels.get("com.docker.compose.project.working_dir", "")
        require(
            checkout and Path(checkout).resolve() == root,
            "Compose project already belongs to a different checkout.",
        )
        service = labels.get("com.docker.compose.service")
        required_mounts = {
            "postgres": {"/var/lib/postgresql"},
            "backend": {"/media", "/media/tracks"},
            "migrate": {"/media", "/media/tracks"},
            "frontend": {"/admin-data"},
        }
        actual_mounts = json.loads(run("docker", "inspect", "--format", "{{json .Mounts}}", cid))
        require(
            required_mounts.get(service, set()) <= {m["Destination"] for m in actual_mounts},
            f"Existing {service} container lacks a required persistent mount.",
        )
        for mount in actual_mounts:
            target = mount["Destination"]
            if target not in expected:
                continue
            actual = mount.get("Name") if mount["Type"] == "volume" else mount["Source"]
            # Docker Desktop can expose native Darwin binds via its host filesystem prefix.
            if (
                mount["Type"] == "bind"
                and sys.platform == "darwin"
                and actual.startswith("/host_mnt/")
            ):
                actual = actual.removeprefix("/host_mnt")
            require(
                actual == expected[target], f"Existing container uses a different {target} mount."
            )
        if service in ("postgres", "migrate", "backend"):
            key = "POSTGRES_DB" if service == "postgres" else "POSTGRES_DATABASE"
            # Output only the selected logical DB name. Never dump unfiltered service environments.
            template = (
                '{{range .Config.Env}}{{if eq (index (split . "=") 0) "'
                + key
                + '"}}{{println .}}{{end}}{{end}}'
            )
            require(
                run("docker", "inspect", "--format", template, cid)
                == key + "=" + binding["database"],
                f"Existing {service} container selects a different PostgreSQL database.",
            )


def checked_config(root, binding):
    config = json.loads(compose(root, "config", "--format", "json"))
    require(
        config["name"] == binding["project"],
        "Compose project override conflicts with local storage binding.",
    )
    require(
        host_targets(config, root) == (binding["tracks"], binding["database"]),
        "Track path or database selection changed since setup.",
    )
    for role, logical in VOLUMES.items():
        volume = config["volumes"][logical]
        require(
            volume["name"] == binding["volumes"][role] and volume.get("external"),
            f"Unexpected {role} volume binding.",
        )
    return config


def local_docker_context():
    # Never provision local-development stores on a remote engine selected by an ambient context.
    endpoint = os.environ.get("DOCKER_HOST")
    if not endpoint or os.environ.get("DOCKER_CONTEXT"):
        endpoint = run(
            "docker", "context", "inspect", "--format", '{{(index .Endpoints "docker").Host}}'
        )
    require(
        endpoint.startswith("unix://"),
        "Select a local Unix-socket Docker context for checkout storage.",
    )


def setup(root, args):
    if not (root / ".env").exists():
        with (root / ".env").open("x") as env:
            env.write((root / ".env.example").read_text())
    existing = (root / OVERRIDE).exists()
    if existing:
        binding = binding_from(root, ready=False, refresh_runtimes=True)
        require(
            not args.new or not binding["recovery_set"],
            "This checkout is already bound to established storage.",
        )
        require(
            not args.verified_recovery_set or args.verified_recovery_set == binding["recovery_set"],
            "Existing binding has a different recovery identity.",
        )
    else:
        config = json.loads(compose(root, "config", "--format", "json", bound=False))
        tracks, database = host_targets(config, root)
        historical = {role: f"knut-vandrar_{logical}" for role, logical in VOLUMES.items()}
        if args.verified_recovery_set:
            require(
                all(volume_details(name) for name in historical.values()),
                "Complete matched legacy volume set required for adoption.",
            )
            require(Path(tracks).is_dir(), "Missing established track directory.")
            project, volumes = "knut-vandrar", historical
            require(
                not run(
                    "docker", "ps", "-q", "--filter", f"label=com.docker.compose.project={project}"
                ),
                "Stop established writers before adoption.",
            )
        else:
            if not args.new and any(volume_details(name) for name in historical.values()):
                raise ValueError(
                    "Established local volumes exist. Select --new for separate empty storage, or adopt after matched recovery verification."
                )
            require(
                not Path(tracks).exists() or next(Path(tracks).iterdir(), None) is None,
                "Fresh setup requires an empty, unowned track directory.",
            )
            preview = root / "frontend/.preview"
            require(
                not preview.exists() or next(preview.iterdir(), None) is None,
                "Fresh setup requires an empty, unowned preview directory.",
            )
            project = "kv-local-" + uuid.uuid4().hex[:16]
            volumes = {role: f"{project}_{logical}" for role, logical in VOLUMES.items()}
        binding = {
            "checkout": str(root),
            "owner": uuid.uuid4().hex,
            "project": project,
            "database": database,
            "volumes": volumes,
            "tracks": tracks,
            "recovery_set": args.verified_recovery_set,
            "ready": False,
        }
        live_mounts(root, binding)
        require(not (root / WITNESS).is_symlink(), "Cannot bind a symlinked checkout identity.")
        (root / WITNESS).mkdir(exist_ok=True)
        publish_override(root, override(binding, root), first=True)
    config = checked_config(root, binding)
    live_mounts(root, binding)
    if binding["ready"]:
        check_volumes(binding)
        mounted_preflight(root)
        print(f"Local storage verified for {binding['project']}.")
        return
    if binding["recovery_set"]:
        for volume in binding["volumes"].values():
            require(
                not run("docker", "ps", "-q", "--filter", f"volume={volume}"),
                "A writer still has an established volume mounted. Stop it before adoption.",
            )
        require(
            args.verified_recovery_set == binding["recovery_set"],
            "Resume adoption with the verified recovery set ID.",
        )
        require(
            not run(
                "docker",
                "ps",
                "-q",
                "--filter",
                f"label=com.docker.compose.project={binding['project']}",
            ),
            "Stop established writers before adoption.",
        )
    check_volumes(binding, initialize=True)
    tracks = Path(binding["tracks"])
    tracks.mkdir(parents=True, exist_ok=True)
    preview = root / "frontend/.preview"
    preview.mkdir(parents=True, exist_ok=True)
    # Use exactly the stored physical names and no credentials, network or Docker socket.
    cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        "none",
        "--read-only",
        "--env",
        "LOCAL_PROJECT=" + binding["project"],
        "--env",
        "LOCAL_DATABASE=" + binding["database"],
    ]
    for role, name in binding["volumes"].items():
        cmd += ["--mount", f"type=volume,source={name},target=/stores/{role},volume-nocopy"]
    for source, target, mode in [
        (tracks, "/stores/tracks", ""),
        (preview, "/stores/preview", ""),
        (root / OVERRIDE, "/binding.json", ",readonly"),
        (root / "scripts/local_storage.py", "/check.py", ",readonly"),
        (root / WITNESS, "/current-checkout", ",readonly"),
        (root / WITNESS, "/bound-checkout", ",readonly"),
    ]:
        cmd += ["--mount", f"type=bind,source={source},target={target}{mode}"]
    cmd += [
        config["services"]["storage-check"]["image"],
        "python",
        "-B",
        "/check.py",
        "claim-mounted",
    ]
    subprocess.run(cmd, check=True)
    # Publish readiness only after every role is claimed. A failed/interrupted setup is retryable.
    binding["ready"] = True
    publish_override(root, override(binding, root))
    print(f"Local storage ready for {binding['project']}.")


def mounted_preflight(root):
    subprocess.run(
        [
            "docker",
            "compose",
            "-f",
            "docker-compose.yml",
            "-f",
            OVERRIDE,
            "run",
            "--rm",
            "--no-deps",
            "storage-check",
        ],
        cwd=root,
        check=True,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    options = sub.add_parser("setup").add_mutually_exclusive_group()
    options.add_argument(
        "--new",
        action="store_true",
        help="Create separate fresh storage alongside an existing installation",
    )
    options.add_argument(
        "--verified-recovery-set",
        metavar="ID",
        help="Owner-only adoption of stopped historical stores following verified matched restore",
    )
    for name in ("check", "check-mounted", "claim-mounted"):
        sub.add_parser(name)
    args = parser.parse_args()
    if args.command.endswith("-mounted"):
        mounted_check(args.command == "claim-mounted")
    elif args.command == "setup":
        local_docker_context()
        with (ROOT / "scripts/local_storage.py").open() as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            setup(ROOT, args)
    else:
        local_docker_context()
        binding = binding_from(ROOT)
        checked_config(ROOT, binding)
        check_volumes(binding)
        live_mounts(ROOT, binding)
        mounted_preflight(ROOT)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Local storage: {error}")
