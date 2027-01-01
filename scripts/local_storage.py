"""Select a local Docker endpoint and checkout-owned storage."""

import hashlib
import json
import subprocess


def local_docker_context(env):
    endpoint = env.get("DOCKER_HOST")
    if not endpoint or env.get("DOCKER_CONTEXT"):
        endpoint = subprocess.check_output(
            ["docker", "context", "inspect", "--format", '{{(index .Endpoints "docker").Host}}'],
            env=env,
            text=True,
        ).strip()
    if not endpoint.startswith("unix://"):
        raise ValueError("Select a local Unix-socket Docker context for checkout storage.")


def local_project(root, *, preview=False):
    # Equal directory names in different paths must never select the same volumes.
    project = hashlib.sha256(str(root).encode()).hexdigest()[:12]
    if preview:
        return "knut-vandrar-preview-" + project

    return "knut-vandrar-local-" + project


def local_storage(root, settings, *, setup=False, require_paths=True):
    tracks = (root / settings.get("MEDIA_ROOT", "backend/.media") / "tracks").resolve()
    preview = root / "frontend/.preview"
    if not tracks.is_relative_to(root) or preview.resolve() != preview:
        raise ValueError("Local track and preview directories must belong to this checkout.")

    for path in (tracks, preview):
        if setup:
            path.mkdir(parents=True, exist_ok=True)
        if require_paths and not path.is_dir():
            raise ValueError("Local track or preview directory is missing. Run make dev/setup.")

    return {"KV_LOCAL_PROJECT": local_project(root), "KV_LOCAL_TRACKS": str(tracks)}


def check_postgres_upgrade(env):
    if env["COMPOSE_FILE"] != "docker-compose.yml":
        # Compose omits unused v18 declarations. Check the effective binding instead.
        config = subprocess.check_output(
            ["docker", "compose", "config", "--format", "json"], env=env
        )
        volume = json.loads(config)["volumes"]["postgres_data_v19"]
        if not volume.get("external") or volume["name"].endswith("_postgres_data_v18"):
            raise ValueError(
                "Bind the external PostgreSQL 19 store in the override. "
                "See docs/local-development.md#local-storage."
            )

        return

    previous = env["KV_LOCAL_PROJECT"] + "_postgres_data_v18"
    volumes = subprocess.check_output(
        ["docker", "volume", "ls", "--quiet", "--filter", f"name={previous}"], env=env, text=True
    ).splitlines()
    if previous in volumes:
        raise ValueError(
            "PostgreSQL 18 data found. Attach the migrated external volume as described in "
            "docs/local-development.md#local-storage."
        )
