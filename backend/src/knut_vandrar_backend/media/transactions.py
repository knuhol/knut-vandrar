"""Retain published files through the referencing database transaction."""

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import Connection, Engine, event, text
from sqlalchemy.orm import Session, SessionTransaction

from knut_vandrar_backend.media.storage import volume_lock

# Database-local advisory lock, shared by every publisher on the active database.
MEDIA_LOCK = 0x4B565F4D45444941


def lock_publication(db: Connection, *, exclusive: bool = False) -> None:
    if db.dialect.name == "postgresql":
        if exclusive:
            function = "pg_advisory_xact_lock"
        else:
            function = "pg_advisory_xact_lock_shared"

        db.execute(text(f"SELECT {function}(:key)"), {"key": MEDIA_LOCK})


@contextmanager
def publication_barrier(engine: Engine) -> Iterator[None]:
    """Drain server-side commit/rollback before opening a fresh inventory snapshot."""
    with engine.begin() as db:
        lock_publication(db, exclusive=True)
        yield


def protect_transaction(db: Session, root: Path) -> None:
    root.mkdir(exist_ok=True, parents=True)
    if "media_lock" not in db.info:
        if not db.in_transaction():
            db.begin()

        lock = volume_lock(root)
        lock.__enter__()
        db.info["media_lock"] = lock
        lock_publication(db.connection())


@event.listens_for(Session, "after_transaction_end")
def release_media_lock(db: Session, transaction: SessionTransaction) -> None:
    if transaction.parent is None and (lock := db.info.pop("media_lock", None)):
        lock.__exit__(None, None, None)
