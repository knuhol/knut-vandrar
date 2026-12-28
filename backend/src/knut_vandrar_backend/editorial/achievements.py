"""Editorial operations on achievements owned by a single hike."""

from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.editorial.operations import (
    Condition,
    Db,
    hike_record,
    lock_hike,
    mutate,
    read_item,
)
from knut_vandrar_backend.editorial.schemas import AchievementItem, AchievementPage, DeliveryReceipt
from knut_vandrar_backend.editorial.text import TextChange, change_text, text_item, translation_mode
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikeAchievement
from knut_vandrar_backend.tags.icons import IconReference
from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, present
from knut_vandrar_backend.translations.lifecycle import retire_units

router = APIRouter(prefix="/hikes/{hike_id}/achievements")


class AchievementChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    icon: IconReference | None = None
    sort_order: int | None = Field(default=None, ge=0, le=2147483647)
    title: TextChange | None = None
    description: TextChange | None = None


class AchievementAdd(AchievementChange):
    title: TextChange
    icon: IconReference


def owned(db: Session, hike: Hike, item_id: UUID) -> HikeAchievement:
    row = db.scalar(
        select(HikeAchievement).where(
            HikeAchievement.hike_id == hike.id, HikeAchievement.id == item_id
        )
    )
    if row is None:
        raise HTTPException(404, "Achievement not found in this hike.")

    return row


def detail(db: Session, row: HikeAchievement) -> dict[str, Any]:
    return dict(
        id=row.id,
        icon=row.icon,
        sort_order=row.sort_order,
        title=text_item(db, "achievement", row.id, "title"),
        description=text_item(db, "achievement", row.id, "description"),
    )


def members(db: Session, hike: Hike) -> dict[str, Any]:
    ids = db.scalars(
        select(HikeAchievement.id)
        .where(HikeAchievement.hike_id == hike.id)
        .order_by(HikeAchievement.sort_order, HikeAchievement.id)
    )
    configuration = {
        field.name: translation_mode(db, field) for field in FIELDS_BY_OWNER["achievement"]
    }

    return {"ids": list(ids), "configuration": configuration}


@router.get("", response_model=AchievementPage)
def list_achievements(
    db: Db,
    hike_id: UUID,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    state = read_item(response, hike, members(db, hike))

    return dict(
        items=[
            detail(db, owned(db, hike, identity))
            for identity in state["ids"][offset : offset + limit]
        ],
        configuration=state["configuration"],
        total=len(state["ids"]),
        offset=offset,
        limit=limit,
    )


@router.get("/{item_id}", response_model=AchievementItem)
def read_achievement(db: Db, hike_id: UUID, item_id: UUID, response: Response) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    return read_item(response, hike, detail(db, owned(db, hike, item_id)))


def apply_change(db: Session, row: HikeAchievement, body: AchievementChange) -> UUID:
    if not body.model_fields_set or any(
        getattr(body, key) is None for key in body.model_fields_set
    ):
        raise HTTPException(422, "Supply the achievement fields to change.")
    if body.icon is not None:
        row.icon = body.icon
    if body.sort_order is not None:
        row.sort_order = body.sort_order
    if body.title:
        change_text(db, "achievement", row, "title", body.title)
    if body.description:
        change_text(db, "achievement", row, "description", body.description)

    return row.id


def locales(body: AchievementChange) -> tuple[str, ...]:
    return tuple(
        sorted(
            {
                locale
                for changes in (body.title, body.description)
                if changes
                for locale in changes.values
            }
        )
    )


@router.post("", status_code=201, response_model=DeliveryReceipt)
def add_achievement(
    db: Db, hike_id: UUID, body: AchievementAdd, condition: Condition
) -> dict[str, Any]:
    def apply(hike: Hike) -> UUID:
        if not present(body.title.values.get("cs")):
            raise HTTPException(422, "A new achievement needs a Czech title.")
        row = HikeAchievement(
            id=uuid4(), hike_id=hike.id, icon=body.icon, sort_order=body.sort_order or 0
        )
        db.add(row)
        db.flush()

        return apply_change(db, row, body)

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="add_achievement",
        payload=body,
        inspect=lambda hike: members(db, hike),
        apply=apply,
        locales=locales(body),
    )


@router.patch("/{item_id}", response_model=DeliveryReceipt)
def edit_achievement(
    db: Db, hike_id: UUID, item_id: UUID, body: AchievementChange, condition: Condition
) -> dict[str, Any]:
    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="update_achievement",
        payload=body,
        inspect=lambda hike: detail(db, owned(db, hike, item_id)),
        apply=lambda hike: apply_change(db, owned(db, hike, item_id), body),
        child=HikeAchievement,
        item_id=item_id,
        locales=locales(body),
    )


@router.delete("/{item_id}", response_model=DeliveryReceipt)
def delete_achievement(
    db: Db, hike_id: UUID, item_id: UUID, condition: Condition
) -> dict[str, Any]:
    def apply(hike: Hike) -> None:
        row = owned(db, hike, item_id)
        retire_units(db, "achievement", [row.id])
        db.delete(row)

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="delete_achievement",
        payload=None,
        inspect=lambda hike: detail(db, owned(db, hike, item_id)),
        apply=apply,
        child=HikeAchievement,
        item_id=item_id,
    )
