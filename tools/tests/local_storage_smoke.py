"""Exercise the running disposable CI stack through the same commands developers use."""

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


def main():
    if os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise SystemExit("Storage smoke requires a disposable GitHub-hosted Docker runner.")

    query = "SELECT marker FROM kv_ci_storage_smoke"
    postgres("CREATE TABLE kv_ci_storage_smoke AS SELECT 'stored before restart'::text AS marker")
    run("make", "down")
    run("make", "up")
    assert postgres(query) == "stored before restart"

    with TemporaryDirectory(prefix="kv-storage-smoke-") as temporary:
        database = str(Path(temporary) / "database.zip")
        media = str(Path(temporary) / "media.zip")
        run("./scripts/db-dump.sh", "--from", "local", "--to", database)
        run("./scripts/media-export.sh", "--from", "local", "--snapshot", database, "--to", media)
        run("./scripts/media-import.sh", "--from", media, "--to", "local")
        run("./scripts/db-restore.sh", "--from", database, "--to", "local", "--dry-run")
        postgres("UPDATE kv_ci_storage_smoke SET marker = 'changed after backup'")
        run(
            "./scripts/db-restore.sh",
            "--from",
            database,
            "--to",
            "local",
            input_text="restore local knut_vandrar\n",
        )
        assert postgres(query) == "stored before restart"


if __name__ == "__main__":
    main()
