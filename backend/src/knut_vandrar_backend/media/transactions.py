"""Retain published files through the referencing database transaction."""

from pathlib import Path

from sqlalchemy import event
from sqlalchemy.orm import Session, SessionTransaction

from knut_vandrar_backend.media.storage import volume_lock


def protect_transaction(db: Session, root: Path) -> None:
    root.mkdir(exist_ok=True, parents=True)
    if "media_lock" not in db.info:
        if not db.in_transaction():
            db.begin()
        lock = volume_lock(root)
        lock.__enter__()
        db.info["media_lock"] = lock


@event.listens_for(Session, "after_transaction_end")
def release_media_lock(db: Session, transaction: SessionTransaction) -> None:
    if transaction.parent is None and (lock := db.info.pop("media_lock", None)):
        lock.__exit__(None, None, None)
