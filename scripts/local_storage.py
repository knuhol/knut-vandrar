#!/usr/bin/env python3
"""Bind one local Compose checkout to its PostgreSQL, media, tracks, session and preview stores."""

import argparse
import fcntl
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path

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
DATABASE_CLIENTS = ("backend", "migrate", "translation-worker")
RECOVERY_GUIDANCE = "Use matched recovery into a separately verified target."


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args: str) -> str:
    result = subprocess.run(
        args,
        text=True,
        capture_output=True,
        stdin=subprocess.DEVNULL,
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


def binding_from(root, *, ready=True, refresh_runtimes=False, fresh_only=False):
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
        # Reject the requested mode before replacing pins or preparing local services.
        require(
            not fresh_only or not binding["recovery_set"],
            "This checkout is already bound to established storage.",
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
        with open(staged, "x", opener=lambda name, flags: os.open(name, flags, 0o600)) as out:
            out.write(json.dumps(document, indent=2) + "\n")
            out.flush()
            os.fsync(out.fileno())
        if first:
            os.link(staged, root / OVERRIDE)
        else:
            os.replace(staged, root / OVERRIDE)


def override(binding, root):
    return generated_override(
        binding,
        (root / ".python-version").read_text().strip(),
        (root / ".nvmrc").read_text().strip(),
    )


def generated_override(binding, python, node):
    root = Path(binding["checkout"])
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
                    },
                    {
                        "type": "bind",
                        "source": binding["tracks"],
                        "target": "/bound-tracks",
                        "read_only": True,
                        "bind": {"create_host_path": False},
                    },
                ],
            },
            "backend": args,
            "migrate": args,
            "translation-worker": args,
            "frontend": {"build": {"args": {"NODE_VERSION": node}}},
        },
    }


def host_targets(config, root, *, established=False):
    backend = config["services"]["backend"]
    mount = next(v for v in backend["volumes"] if v["target"] == "/media/tracks")
    require(mount["type"] == "bind", "Local tracks must be an identified host directory.")
    tracks = Path(mount["source"]).resolve()
    if not established:
        require(
            Path(mount["source"]) == tracks == root / "backend/.media/tracks",
            "Fresh tracks must use this checkout's nonsymlinked backend/.media/tracks directory.",
        )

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
    for service in DATABASE_CLIENTS:
        env = services[service]["environment"]
        require(
            not env.get("DATABASE_URL")
            and env["POSTGRES_DATABASE"] == database
            and env["DATABASE_SERVICE_HOST"] == "postgres",
            f"{service} must connect to the bound local PostgreSQL service and database.",
        )

    for service, protected in persistent_mounts(root, str(tracks), VOLUMES).items():
        definition = config["services"][service]
        mounts = []
        for mount in definition["volumes"]:
            source = None
            if not mount.get("volume", {}).get("subpath"):
                source = mount.get("source")

            mounts.append((mount["target"], mount["type"], source))

        mounts.extend((p.split(":", 1)[0], "tmpfs", None) for p in definition.get("tmpfs", []))
        check_mounts(root, service, mounts, protected)

    return str(tracks), database


def marker_value(binding, role):
    return f"{binding['owner']} {role}\n"


def verify_stores(binding, roots, claim=False, *, bound_tracks=None):
    """Validate the entire set before creating any marker. An exclusive marker prevents double adoption."""
    missing = []
    if binding["recovery_set"] and "postgres" in roots:
        postgres = roots["postgres"]
        pgdata = postgres / "18/docker"
        control = pgdata / "global/pg_control"
        version = pgdata / "PG_VERSION"
        require(
            {
                p
                for p in (postgres / "PG_VERSION", *postgres.glob("*/docker/PG_VERSION"))
                if p.exists()
            }
            == {version}
            and version.resolve() == version
            and version.is_file()
            and version.read_bytes() == b"18\n"
            and control.resolve() == control
            and control.is_file()
            and control.stat().st_size == 8192,
            "Adoption requires the original PostgreSQL 18 cluster and control file at 18/docker.",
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
            # A killed claim can leave its private staging directory. Its name is unique to
            # this binding and role. All other entries retain the normal nonempty-store check.
            staging = directory / f".kv-claim-{binding['owner']}-{role}"
            require(
                not staging.is_symlink() and (not staging.exists() or staging.is_dir()),
                f"Unsafe {role} claim directory.",
            )
            require(
                binding["recovery_set"] or all(p == staging for p in directory.iterdir()),
                f"Nonempty unowned {role} store. Preserve it for explicit adoption.",
            )
            missing.append((role, marker, staging))
    if bound_tracks is not None:
        require(
            roots["tracks"].samefile(bound_tracks),
            "Configured tracks directory differs from its bound physical source.",
        )

    for role, marker, staging in missing:
        staging.mkdir(exist_ok=True, mode=0o700)
        with tempfile.NamedTemporaryFile(mode="w", dir=staging) as out:
            out.write(marker_value(binding, role))
            out.flush()
            os.fsync(out.fileno())
            # Publish complete bytes without replacing an existing owner's marker.
            os.link(out.name, marker)
        if not any(staging.iterdir()):
            staging.rmdir()


def check_checkout(current, bound):
    require(current.samefile(bound), "Binding belongs to a different physical checkout.")


def mounted_check(claim):
    document = json.loads(Path("/binding.json").read_text())
    binding = document[BINDING]
    expected = generated_override(
        binding,
        Path("/runtime/python").read_text().strip(),
        Path("/runtime/node").read_text().strip(),
    )
    require(
        document == expected,
        "Local storage override differs from its generated binding or runtime pins. Run make setup or review the existing file.",
    )
    require(claim or binding["ready"], "Incomplete storage setup. No writer may start.")
    check_checkout(Path("/current-checkout"), Path("/bound-checkout"))
    require(
        os.environ["LOCAL_PROJECT"] == binding["project"]
        and os.environ["LOCAL_DATABASE"] == binding["database"],
        "Project or database differs from its stored binding.",
    )
    for name in ("source", "services"):
        require(
            hashlib.sha256(Path("/runtime", name).read_bytes()).hexdigest()
            == binding.get("configuration", {}).get(name),
            "Local configuration is missing or stale. Run make setup before starting.",
        )

    requested = os.environ.get("REQUESTED_MEDIA_ROOT", "")
    if requested and not requested.startswith("encrypted:"):
        require(
            os.path.normpath(os.path.join(binding["checkout"], requested, "tracks"))
            == binding["tracks"],
            "Configured tracks directory differs from its bound physical source.",
        )

    verify_stores(
        binding,
        {role: Path("/stores") / role for role in ROLES},
        claim,
        bound_tracks=Path("/bound-tracks"),
    )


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


def check_legacy_cluster(image, volume):
    # The pinned PostgreSQL tool reads the control file with the same format as the server.
    # A CRC/format warning, unclean stop or missing control file disqualifies in-place adoption.
    result = subprocess.run(
        [
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            "--read-only",
            "--env",
            "LC_ALL=C",
            "--mount",
            f"type=volume,source={volume},target=/var/lib/postgresql,readonly,volume-nocopy",
            "--entrypoint",
            "pg_controldata",
            image,
            "/var/lib/postgresql/18/docker",
        ],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        check=False,
    )
    require(
        result.returncode == 0
        and not result.stderr.strip()
        and re.search(r"^Database cluster state:\s+shut down$", result.stdout, re.MULTILINE),
        f"PostgreSQL 18 control verification requires a cleanly stopped original cluster. {RECOVERY_GUIDANCE}",
    )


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

        volume_root = Path(info["Mountpoint"]).resolve()
        require(
            all(
                not overlaps(volume_root, host)
                for host in (
                    Path(binding["tracks"]),
                    Path(binding["checkout"]) / "frontend/.preview",
                )
            ),
            f"Local host stores overlap the physical {role} volume.",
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


def check_database_container(cid, service, database):
    if service == "postgres":
        key = "POSTGRES_DB"
    else:
        key = "POSTGRES_DATABASE"
    # Output only the selected logical DB name. Never dump unfiltered service environments.
    template = (
        '{{range .Config.Env}}{{if eq (index (split . "=") 0) "'
        + key
        + '"}}{{println .}}{{end}}{{end}}'
    )
    require(
        run("docker", "inspect", "--format", template, cid) == key + "=" + database,
        f"Existing {service} container selects a different PostgreSQL database.",
    )
    if service in DATABASE_CLIENTS:
        # Print only flags. The historical container might contain a credentialed URL.
        target = (
            '{{range .Config.Env}}{{if eq . "DATABASE_SERVICE_HOST=postgres"}}local-host{{end}}'
            '{{if and (eq (index (split . "=") 0) "DATABASE_URL") (ne . "DATABASE_URL=")}}'
            "url-override{{end}}{{end}}"
        )
        require(
            run("docker", "inspect", "--format", target, cid) == "local-host",
            f"Existing {service} container must connect to the bound local PostgreSQL service.",
        )


def check_original_container(cid, service, labels):
    require(
        labels.get("com.docker.compose.oneoff", "").lower() == "false"
        and run("docker", "inspect", "--format", "{{.State.Status}}", cid) == "exited",
        f"Adoption requires the original stopped {service} container. {RECOVERY_GUIDANCE}",
    )
    if service == "postgres":
        data_path = '{{range .Config.Env}}{{if eq . "PGDATA=/var/lib/postgresql/18/docker"}}confirmed{{end}}{{end}}'
        require(
            run("docker", "inspect", "--format", data_path, cid) == "confirmed",
            f"The original PostgreSQL container must select the 18/docker cluster. {RECOVERY_GUIDANCE}",
        )
    if service == "frontend":
        paths = (
            "{{.Config.WorkingDir}}{{range .Config.Env}}"
            '{{if eq . "ADMIN_SESSION_DATABASE=/admin-data/sessions.sqlite"}} session{{end}}'
            '{{if and (eq (index (split . "=") 0) "DEV_GATE_DATABASE") '
            '(ne . "DEV_GATE_DATABASE=") (ne . "DEV_GATE_DATABASE=/app/.preview/attempts.sqlite")}} other-preview{{end}}{{end}}'
        )
        require(
            run("docker", "inspect", "--format", paths, cid) == "/app session",
            f"Original admin session and preview locations must match. {RECOVERY_GUIDANCE}",
        )


def overlaps(first, second):
    return first.is_relative_to(second) or second.is_relative_to(first)


def persistent_mounts(root, tracks, volumes):
    stores = {
        "postgres": ("volume", volumes["postgres"]),
        "gallery": ("volume", volumes["gallery"]),
        "tracks": ("bind", tracks),
        "sessions": ("volume", volumes["sessions"]),
        "preview": ("bind", str(root / "frontend/.preview")),
    }
    media = {"/media": stores["gallery"], "/media/tracks": stores["tracks"]}

    return {
        "postgres": {"/var/lib/postgresql": stores["postgres"]},
        "backend": media,
        "migrate": media,
        "frontend": {"/admin-data": stores["sessions"], "/app/.preview": stores["preview"]},
        "storage-check": {"/stores/" + role: source for role, source in stores.items()},
    }


def check_mounts(root, service, mounts, expected, *, legacy_preview=False):
    """Match complete protected subtrees, including legitimate parent and nested mounts."""
    required = set(expected)
    if service == "frontend" and legacy_preview:
        required.discard("/app/.preview")
        required.add("/app")

    require(
        required <= {target for target, _, _ in mounts},
        f"{service} lacks a required persistent mount.",
    )
    for target, kind, source in mounts:
        if service == "frontend" and target == "/app":
            intended = ("bind", str(root / "frontend"))
        elif target in expected:
            intended = expected[target]
        else:
            require(
                not any(overlaps(Path(target), Path(protected)) for protected in expected),
                f"{service} has an unexpected mount masking protected storage at {target}.",
            )
            continue

        require((kind, source) == intended, f"{service} uses a different {target} mount.")


def host_source(value):
    # Docker Desktop can expose native Darwin binds via its host filesystem prefix.
    if sys.platform == "darwin" and value.startswith("/host_mnt/"):
        return value.removeprefix("/host_mnt")

    return value


def container_mounts(cid):
    # --tmpfs mounts can be present in HostConfig.Tmpfs instead of Mounts.
    mounts, tmpfs, options = run(
        "docker",
        "inspect",
        "--format",
        "{{json .Mounts}}{{println}}{{json .HostConfig.Tmpfs}}{{println}}{{json .HostConfig.Mounts}}",
        cid,
    ).splitlines()
    result = json.loads(mounts) or []
    for entry in json.loads(options) or []:
        if (entry.get("VolumeOptions") or {}).get("Subpath"):
            result.append({"Destination": entry["Target"], "Type": "volume-subpath"})

    return result + [{"Destination": target, "Type": "tmpfs"} for target in json.loads(tmpfs) or {}]


def check_host_isolation(root, tracks, *, fresh):
    hosts = (Path(tracks), root / "frontend/.preview")
    docker_root = Path(run("docker", "info", "--format", "{{.DockerRootDir}}"))
    require(docker_root.is_absolute(), "Cannot identify Docker's volume storage.")
    protected = {docker_root.resolve() / "volumes"}
    if fresh:
        expected = persistent_mounts(root, tracks, VOLUMES)
        # Only the previous application's project can supply historical store locations.
        for cid in run(
            "docker", "ps", "-aq", "--filter", "label=com.docker.compose.project=knut-vandrar"
        ).splitlines():
            service = run(
                "docker",
                "inspect",
                "--format",
                '{{index .Config.Labels "com.docker.compose.service"}}',
                cid,
            )
            if service not in expected:
                continue

            for mount in container_mounts(cid):
                source = mount.get("Source")
                if not source:
                    continue

                target = Path(mount["Destination"])
                physical = Path(host_source(source)).resolve()
                for location in map(Path, expected[service]):
                    if target.is_relative_to(location):
                        protected.add(physical)
                    elif location.is_relative_to(target):
                        protected.add(physical / location.relative_to(target))

    require(
        not any(overlaps(path, previous) for path in hosts for previous in protected),
        "Local host stores overlap Docker volume storage or an established application store.",
    )


def live_mounts(root, binding, *, adopting=False):
    witnessed = set()
    expected = persistent_mounts(root, binding["tracks"], binding["volumes"])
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
        if service in expected:
            actual = []
            for mount in container_mounts(cid):
                if mount["Type"] == "volume":
                    source = mount.get("Name")
                else:
                    source = host_source(mount.get("Source", ""))

                actual.append((mount["Destination"], mount["Type"], source))

            check_mounts(
                root,
                service,
                actual,
                expected[service],
                legacy_preview=adopting or bool(binding["recovery_set"]),
            )
        if service in ("postgres", *DATABASE_CLIENTS):
            check_database_container(cid, service, binding["database"])
        if adopting and service in ("postgres", "backend", "frontend"):
            check_original_container(cid, service, labels)
            witnessed.add(service)
    if adopting:
        require(
            witnessed == {"postgres", "backend", "frontend"},
            f"The original stopped PostgreSQL, backend and frontend containers are required for adoption. {RECOVERY_GUIDANCE}",
        )


def checked_config(root, binding):
    config = json.loads(compose(root, "--profile", "*", "config", "--format", "json"))
    require(
        config["name"] == binding["project"],
        "Compose project override conflicts with local storage binding.",
    )
    require(
        host_targets(config, root, established=bool(binding["recovery_set"]))
        == (binding["tracks"], binding["database"]),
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


def setup_binding(root, args):
    if not (root / OVERRIDE).exists():
        return None

    binding = binding_from(root, ready=False, refresh_runtimes=True, fresh_only=args.new)
    require(
        not args.verified_recovery_set or args.verified_recovery_set == binding["recovery_set"],
        "Existing binding has a different recovery identity.",
    )

    return binding


def setup(root, args, configuration=None):
    binding = setup_binding(root, args)
    existing = binding is not None
    if not existing:
        config = json.loads(
            compose(root, "--profile", "*", "config", "--format", "json", bound=False)
        )
        tracks, database = host_targets(config, root, established=bool(args.verified_recovery_set))
        historical = {role: f"knut-vandrar_{logical}" for role, logical in VOLUMES.items()}
        if args.verified_recovery_set:
            require(
                all(volume_details(name) for name in historical.values()),
                "Complete matched legacy volume set required for adoption.",
            )
            require(
                Path(tracks).is_dir() and (root / "frontend/.preview").is_dir(),
                f"Both established tracks and preview directories must exist. {RECOVERY_GUIDANCE}",
            )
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
            "configuration": configuration,
        }
        check_host_isolation(root, tracks, fresh=not binding["recovery_set"])
        live_mounts(root, binding, adopting=bool(binding["recovery_set"]))
        require(not (root / WITNESS).is_symlink(), "Cannot bind a symlinked checkout identity.")
        (root / WITNESS).mkdir(exist_ok=True)
        publish_override(root, override(binding, root), first=True)

    config = checked_config(root, binding)
    live_mounts(root, binding, adopting=bool(binding["recovery_set"]) and not binding["ready"])
    if configuration is not None and binding.get("configuration") != configuration:
        binding["configuration"] = configuration
        publish_override(root, override(binding, root))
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
    if existing:
        check_host_isolation(root, binding["tracks"], fresh=not binding["recovery_set"])

    check_volumes(binding, initialize=True)
    tracks = Path(binding["tracks"])
    preview = root / "frontend/.preview"
    if binding["recovery_set"]:
        require(
            tracks.is_dir() and preview.is_dir(),
            f"Both established tracks and preview directories must exist. {RECOVERY_GUIDANCE}",
        )
        check_legacy_cluster(
            config["services"]["postgres"]["image"], binding["volumes"]["postgres"]
        )
    else:
        tracks.mkdir(parents=True, exist_ok=True)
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
        (tracks, "/bound-tracks", ",readonly"),
        (preview, "/stores/preview", ""),
        (root / ".env", "/runtime/source", ",readonly"),
        (root / ".kv-local-services.json", "/runtime/services", ",readonly"),
        (root / ".python-version", "/runtime/python", ",readonly"),
        (root / ".nvmrc", "/runtime/node", ",readonly"),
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
    subprocess.run(cmd, stdin=subprocess.DEVNULL, check=True)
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
        # Operator commands can carry database/media bytes on stdin. The guard has no input.
        stdin=subprocess.DEVNULL,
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

        return

    # The mounted guard runs at /check.py, outside the host repository layout.
    root = Path(__file__).resolve().parents[1]
    local_docker_context()
    if args.command == "setup":
        with (root / "scripts/local_storage.py").open() as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            from config import prepare_local

            binding = setup_binding(root, args)
            configuration = prepare_local(root, os.environ, binding)
            setup(root, args, configuration)
    else:
        binding = binding_from(root)
        checked_config(root, binding)
        check_volumes(binding)
        live_mounts(root, binding)
        mounted_preflight(root)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"Local storage: {error}")
