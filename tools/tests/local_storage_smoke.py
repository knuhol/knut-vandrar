"""Exercise the running disposable CI stack through the same commands developers use."""

import json
import os
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]


def run(*args, input_text=None):
    return subprocess.check_output(args, cwd=ROOT, input=input_text, text=True).strip()


def postgres(sql):
    return run(
        "./scripts/compose.sh",
        "exec",
        "-T",
        "postgres",
        "sh",
        "-c",
        'exec psql -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "storage-smoke",
        sql,
    )


def backend_python(source, *arguments):
    return run(
        "./scripts/compose.sh",
        "exec",
        "-T",
        "backend",
        "python",
        "-",
        *arguments,
        input_text=source,
    )


def upload_photo():
    return backend_python(
        """
import hashlib
import io
import json
import os
from urllib.request import Request, urlopen
from uuid import uuid4

from PIL import Image

def post(path, body, content_type="application/json"):
    request = Request(
        "http://127.0.0.1:8000" + path,
        data=body,
        headers={
            "Authorization": "Bearer " + os.environ["API_WRITE_TOKEN"],
            "Content-Type": content_type,
        },
    )
    with urlopen(request, timeout=30) as response:
        return json.load(response)

place = post("/api/locations", json.dumps({
    "kind": "area", "source": {"name": "Testovací oblast"}, "country_codes": ["SE"],
}).encode())
hike = post("/api/hike-imports", json.dumps({
    "request_id": str(uuid4()), "location_id": place["id"],
}).encode())
image = io.BytesIO()
Image.new("RGB", (32, 24), color="#4d619a").save(image, format="PNG")
raw = image.getvalue()
photo = post(f"/api/hikes/{hike['id']}/photos", raw, "image/png")
print(photo["id"], hashlib.sha256(raw).hexdigest())
"""
    ).split()


def storage_mounts():
    paths = {
        "postgres": {"/var/lib/postgresql"},
        "backend": {"/media", "/media/tracks"},
        "frontend": {"/admin-data"},
    }
    sources = {}
    for service, destinations in paths.items():
        container = run("./scripts/compose.sh", "ps", "--quiet", service)
        mounts = json.loads(run("docker", "inspect", "--format", "{{json .Mounts}}", container))
        for mount in mounts:
            if mount["Destination"] in destinations:
                sources[mount["Destination"]] = mount.get("Name") or mount["Source"]

    return sources


def main():
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise SystemExit("Storage smoke requires a disposable GitHub-hosted Docker runner.")

    query = "SELECT marker FROM kv_ci_storage_smoke"
    postgres("CREATE TABLE kv_ci_storage_smoke AS SELECT 'stored before restart'::text AS marker")
    mounts = storage_mounts()
    assert "/media/tracks" in mounts
    run("make", "dev/stop")

    # Use a different project to prove that the declared external names select the same volumes.
    override = {
        "name": "kv-storage-smoke",
        "volumes": {
            "postgres_data_v19": {"external": True, "name": mounts["/var/lib/postgresql"]},
            "gallery_media": {"external": True, "name": mounts["/media"]},
            "admin_sessions": {"external": True, "name": mounts["/admin-data"]},
        },
    }
    override_path = ROOT / "compose.local.override.yaml"
    with (ROOT / ".env").open("a") as configuration:
        configuration.write("\nCOMPOSE_FILE=docker-compose.yml:compose.local.override.yaml\n")

    # Real Compose prunes the unused old key. Never pair an empty database with this gallery.
    override_path.write_text(json.dumps(override).replace("postgres_data_v19", "postgres_data_v18"))
    legacy = subprocess.run(
        ["./scripts/compose.sh", "up", "--no-start"], cwd=ROOT, text=True, capture_output=True
    )
    assert legacy.returncode and "docs/local-development.md#local-storage" in legacy.stderr
    override_path.write_text(json.dumps(override))
    run("make", "dev/setup")
    run("make", "dev/start")
    container = run("./scripts/compose.sh", "ps", "--quiet", "postgres")
    project = run(
        "docker",
        "inspect",
        "--format",
        '{{index .Config.Labels "com.docker.compose.project"}}',
        container,
    )
    assert project == "kv-storage-smoke"
    assert storage_mounts() == mounts
    assert postgres(query) == "stored before restart"

    photo, digest = upload_photo()
    # Keep the backend container available for maintenance execs while the app is stopped.
    run("./scripts/compose.sh", "stop", "frontend")
    override["services"] = {
        "backend": {"command": ["sleep", "infinity"], "healthcheck": {"test": ["NONE"]}},
    }
    override_path.write_text(json.dumps(override))
    run("./scripts/compose.sh", "up", "--detach", "--no-deps", "--wait", "backend")

    with TemporaryDirectory(prefix="kv-storage-smoke-") as temporary:
        database = str(Path(temporary) / "database.zip")
        media = str(Path(temporary) / "media.zip")
        run("./scripts/db-dump.sh", "--from", "local", "--to", database)
        run("./scripts/media-export.sh", "--from", "local", "--snapshot", database, "--to", media)
        backend_python(
            """
import hashlib
import sys

from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.settings import settings

digest = sys.argv[1]
original = media_path(settings.media_root, file_key(digest))
assert hashlib.sha256(original.read_bytes()).hexdigest() == digest
original.unlink()
""",
            digest,
        )
        run("./scripts/media-import.sh", "--from", media, "--to", "local")
        run("./scripts/db-restore.sh", "--from", database, "--to", "local", "--dry-run")
        postgres("UPDATE kv_ci_storage_smoke SET marker = 'changed after backup'")
        try:
            run(
                "./scripts/db-restore.sh",
                "--from",
                database,
                "--to",
                "local",
                input_text="restore local knut_vandrar\n",
            )
        except subprocess.CalledProcessError:
            print(run("./scripts/compose.sh", "logs", "--no-color", "--tail", "30", "postgres"))
            raise
        assert postgres(query) == "stored before restart"

    del override["services"]
    override_path.write_text(json.dumps(override))
    run("make", "dev/start")
    backend_python(
        """
import hashlib
import os
import sys
from urllib.request import Request, urlopen

photo, digest = sys.argv[1:]
request = Request(
    f"http://127.0.0.1:8000/api/photos/{photo}/original",
    headers={"Authorization": "Bearer " + os.environ["API_WRITE_TOKEN"]},
)
with urlopen(request, timeout=30) as response:
    assert hashlib.sha256(response.read()).hexdigest() == digest, "Restore returned the wrong photo"
""",
        photo,
        digest,
    )


if __name__ == "__main__":
    main()
