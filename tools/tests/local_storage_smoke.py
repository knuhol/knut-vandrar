"""Exercise storage isolation and matched restore on an ephemeral GitHub-hosted Docker runner."""

import json
import os
import shutil
import socket
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
OVERRIDE = "docker-compose.override.yml"


def command(root, *args, expect_failure=False, input_text=None):
    result = subprocess.run(args, cwd=root, capture_output=True, text=True, input=input_text)
    if expect_failure:
        if result.returncode == 0:
            raise RuntimeError(f"Expected {args[:3]} to reject the mismatched binding")

        return result.stdout + result.stderr
    if result.returncode:
        raise RuntimeError(f"{args[:3]} failed in {root.name}: {result.stderr[-1000:]}")

    return result.stdout.strip()


def compose(root, *args, **kwargs):
    return command(root, "docker", "compose", *args, **kwargs)


def checkout(root):
    # Use the exact tracked source being tested and exclude all workstation configuration.
    command(ROOT, "git", "checkout-index", "--all", f"--prefix={root}/")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    template = (root / ".env.example").read_text()
    lines = []
    for line in template.splitlines():
        if line.startswith("POSTGRES_PORT="):
            lines.append(f"POSTGRES_PORT={port}")
        else:
            lines.append(line)

    (root / ".env").write_text("\n".join(lines) + "\n")
    command(root, "make", "setup")

    return json.loads((root / OVERRIDE).read_text())["x-knut-local-storage"]


def postgres(root, sql):
    return compose(
        root,
        "exec",
        "-T",
        "postgres",
        "sh",
        "-c",
        'exec psql -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"',
        "storage-test",
        sql,
    )


FILE_ROLES = ("gallery", "sessions", "tracks", "preview")


def source_for(root, binding, role):
    if role == "tracks":
        return binding["tracks"]
    if role == "preview":
        return str(root / "frontend/.preview")

    return binding["volumes"][role]


def file_sentinels(root, binding, contents=None):
    """Write once on a fresh synthetic store, or read the existing files as a matched set."""
    args = []
    for role in FILE_ROLES:
        if contents is not None:
            mode = "rw"
        else:
            mode = "ro"

        args += ["--volume", f"{source_for(root, binding, role)}:/stores/{role}:{mode}"]

    image = json.loads(compose(root, "config", "--format", "json"))["services"]["storage-check"][
        "image"
    ]
    probe = """
import json
import sys
from pathlib import Path
contents = json.load(sys.stdin)
observed = {}
for directory in Path('/stores').iterdir():
    path = directory / 'kv47-ci-sentinel'
    if contents is not None:
        with path.open('x') as out:
            out.write(contents[directory.name])
    observed[directory.name] = path.read_text()
print(json.dumps(observed))
"""

    return json.loads(
        command(
            root,
            "docker",
            "run",
            "--interactive",
            "--rm",
            "--network",
            "none",
            "--read-only",
            *args,
            image,
            "python",
            "-c",
            probe,
            input_text=json.dumps(contents),
        )
    )


def verify_borrowed_stores(first, binding, second):
    for role in ("postgres", *FILE_ROLES):
        source = source_for(first, binding, role)
        shared_volume = role in binding["volumes"]
        if shared_volume:
            kind, mount_source = "volume", "borrowed"
        else:
            kind, mount_source = "bind", source

        mount = {
            "type": kind,
            "source": mount_source,
            "target": f"/stores/{role}",
            "read_only": True,
        }
        override = {"services": {"storage-check": {"volumes": [mount]}}}
        if shared_volume:
            override["volumes"] = {"borrowed": {"external": True, "name": source}}
        else:
            mount["bind"] = {"create_host_path": False}

        fixture = second / "ci-borrowed-store.json"
        fixture.write_text(json.dumps(override))
        output = compose(
            second,
            "-f",
            "docker-compose.yml",
            "-f",
            OVERRIDE,
            "-f",
            fixture.name,
            "run",
            "--rm",
            "--no-deps",
            "storage-check",
            expect_failure=True,
        )
        assert f"{role} belongs to another binding." in output, f"Unexpected rejection for {role}"


def restore_fixture(first, first_binding, restored, query):
    # The source has no writers beyond this test. Capture its DB table and every file role
    # together, then restore into a third, independently bound empty checkout.
    files = file_sentinels(first, first_binding)
    dump = compose(
        first,
        "exec",
        "-T",
        "postgres",
        "sh",
        "-c",
        'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --table=kv47_ci_sentinel',
    )
    restored_binding = checkout(restored)
    start_postgres(restored)
    compose(
        restored,
        "exec",
        "-T",
        "postgres",
        "sh",
        "-c",
        'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        input_text=dump + "\n",
    )
    file_sentinels(restored, restored_binding, files)
    assert postgres(restored, query) == first.name
    assert file_sentinels(restored, restored_binding) == files
    compose(restored, "down")


def start_postgres(root):
    compose(root, "up", "--detach", "--wait", "--wait-timeout", "90", "postgres")


def fixture_files(root):
    return {role: f"{root.name}/{role}" for role in FILE_ROLES}


def verify_writer_only_override(root):
    # Keep the previously successful guard container to exercise normal Compose reuse.
    compose(root, "stop", "postgres")
    path = root / OVERRIDE
    original = path.read_bytes()
    document = json.loads(original)
    document["services"]["postgres"] = {
        "volumes": [{"type": "tmpfs", "target": "/var/lib/postgresql/18/docker"}]
    }
    modified = root / "synthetic-modified-override.json"
    modified.write_text(json.dumps(document))
    modified.replace(path)
    try:
        compose(
            root,
            "up",
            "--detach",
            "--wait",
            "--wait-timeout",
            "30",
            "postgres",
            expect_failure=True,
        )
        logs = compose(root, "logs", "--no-log-prefix", "storage-check")
        assert "Local storage override differs from its generated binding or runtime pins." in logs
        assert not compose(root, "ps", "--status", "running", "--quiet", "postgres")
    finally:
        path.write_bytes(original)


def verify_stale_configuration(root):
    # Both files are private synthetic inputs. Restore the exact byte sequences after each probe.
    for name in (".env", ".kv-local-services.json"):
        path = root / name
        original = path.read_bytes()
        compose(root, "stop", "postgres")
        try:
            path.write_bytes(original + b"\n")
            compose(
                root,
                "up",
                "--detach",
                "--wait",
                "--wait-timeout",
                "30",
                "postgres",
                expect_failure=True,
            )
            assert "Local configuration is missing or stale." in compose(
                root, "logs", "--no-log-prefix", "storage-check"
            )
            assert not compose(root, "ps", "--status", "running", "--quiet", "postgres")
        finally:
            path.write_bytes(original)

        start_postgres(root)

    compose(root, "stop", "postgres")
    projection = root / ".kv-local-services.json"
    held = root / "synthetic-held-services"
    projection.rename(held)
    try:
        # Discovery of the required extends file must fail before Docker can start a writer.
        output = compose(
            root,
            "up",
            "--detach",
            "--wait",
            "--wait-timeout",
            "30",
            "postgres",
            expect_failure=True,
        )
        assert ".kv-local-services.json" in output
    finally:
        held.rename(projection)

    assert not compose(root, "ps", "--status", "running", "--quiet", "postgres")
    start_postgres(root)


def verify_pair(first, second):
    first_binding = checkout(first)
    start_postgres(first)
    second_binding = checkout(second)
    assert first_binding["project"] != second_binding["project"]
    assert set(first_binding["volumes"].values()).isdisjoint(second_binding["volumes"].values())
    assert first_binding["tracks"] != second_binding["tracks"]
    start_postgres(second)
    read_marker = "SELECT marker FROM kv47_ci_sentinel"
    for root, binding in ((first, first_binding), (second, second_binding)):
        postgres(root, f"CREATE TABLE kv47_ci_sentinel AS SELECT '{root.name}'::text AS marker")
        assert file_sentinels(root, binding, fixture_files(root)) == fixture_files(root)
        assert "translation-worker" not in compose(root, "config", "--services").splitlines()
        assert (
            "translation-worker"
            in compose(root, "--profile", "translations", "config", "--services").splitlines()
        )

    verify_stale_configuration(second)
    assert postgres(second, read_marker) == second.name
    verify_writer_only_override(second)
    start_postgres(second)
    assert postgres(second, read_marker) == second.name
    verify_borrowed_stores(first, first_binding, second)
    restore_fixture(first, first_binding, first.parent / "restored", read_marker)

    # The second owner's cleanup must leave the first owner online. External data must also
    # survive cleanup by its own project, including the tracks bind and both named stores.
    compose(second, "down", "--volumes")
    assert postgres(first, read_marker) == first.name
    start_postgres(second)
    assert postgres(second, read_marker) == second.name
    assert file_sentinels(second, second_binding) == fixture_files(second)
    compose(second, "down")

    # A backup copy has authentic marker contents but a different physical directory.
    copied_media = second.parent / "copied-media"
    copied_tracks = copied_media / "tracks"
    copied_tracks.mkdir(parents=True)
    guard_image = json.loads(compose(second, "config", "--format", "json"))["services"][
        "storage-check"
    ]["image"]
    # Setup publishes its markers as the container user with private permissions.
    # A backup run by that same user can reproduce the marker without weakening it.
    command(
        second,
        "docker",
        "run",
        "--rm",
        "--read-only",
        "--network",
        "none",
        "--mount",
        f"type=bind,source={second_binding['tracks']},target=/source,readonly",
        "--mount",
        f"type=bind,source={copied_tracks},target=/copy",
        guard_image,
        "python",
        "-c",
        "import shutil; shutil.copytree('/source', '/copy', dirs_exist_ok=True)",
    )
    command(
        second,
        "env",
        f"MEDIA_ROOT={copied_media}",
        "docker",
        "compose",
        "up",
        "--detach",
        "--wait",
        "--wait-timeout",
        "30",
        "postgres",
        expect_failure=True,
    )
    logs = compose(second, "logs", "--no-log-prefix", "storage-check")
    assert "Configured tracks directory differs from its bound physical source." in logs
    assert not compose(second, "ps", "--status", "running", "--quiet", "postgres")
    compose(second, "down")

    # Substitute a mounted directory physically while preserving the original declared binding.
    # This additional file is a disposable fault-injection fixture for the actual checker.
    fault = second / "synthetic-copied-target.json"
    fault.write_text(
        json.dumps(
            {
                "services": {
                    "storage-check": {
                        "volumes": [
                            {
                                "type": "bind",
                                "source": str(copied_tracks),
                                "target": "/stores/tracks",
                                "read_only": True,
                                "bind": {"create_host_path": False},
                            }
                        ]
                    }
                }
            }
        )
    )
    output = compose(
        second,
        "-f",
        "docker-compose.yml",
        "-f",
        OVERRIDE,
        "-f",
        fault.name,
        "run",
        "--rm",
        "--no-deps",
        "storage-check",
        expect_failure=True,
    )
    assert "Configured tracks directory differs from its bound physical source." in output

    # Reuse a completed checker, identical project/volume names, and the original track path.
    # A raw Compose startup from the wrong checkout must fail before starting the stopped DB.
    compose(first, "stop", "postgres")
    shutil.copyfile(first / OVERRIDE, second / OVERRIDE)
    with (second / ".env").open("a") as env:
        env.write(f"\nMEDIA_ROOT={Path(first_binding['tracks']).parent}\n")

    compose(
        second, "up", "--detach", "--wait", "--wait-timeout", "30", "postgres", expect_failure=True
    )
    logs = compose(second, "logs", "--no-log-prefix", "storage-check")
    assert "Binding belongs to a different physical checkout." in logs
    assert not compose(first, "ps", "--status", "running", "--quiet", "postgres")
    start_postgres(first)
    assert postgres(first, read_marker) == first.name
    assert file_sentinels(first, first_binding) == fixture_files(first)
    compose(first, "down")


if __name__ == "__main__":
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise SystemExit("Local storage smoke requires an ephemeral GitHub-hosted runner")
    # The preceding hosted step started this exact synthetic checkout through raw Compose.
    # The Make entry must recognize all its persistent mounts and reuse its running database.
    original = compose(ROOT, "ps", "--status", "running", "--quiet", "postgres")
    assert original
    command(ROOT, "make", "up")
    assert compose(ROOT, "ps", "--status", "running", "--quiet", "postgres") == original
    with TemporaryDirectory(prefix="kv47-storage-", dir=os.environ["RUNNER_TEMP"]) as temporary:
        verify_pair(Path(temporary) / "first", Path(temporary) / "second")
