"""Select a local Docker endpoint and checkout-owned storage."""

import hashlib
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
