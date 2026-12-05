from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from knut_vandrar_backend.api.schemas.translation import TranslatedSectionRead
from knut_vandrar_backend.translations.fields import source_schema


class PhotoEnglish(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_extra=source_schema("photo"))
    alt: str = Field(default="", max_length=1000)
    caption: str | None = Field(default=None, max_length=5000)


class PhotoWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    english: PhotoEnglish


class PhotoRead(TranslatedSectionRead):
    id: UUID
    hike_id: UUID
    sort_order: int
    width: int
    height: int
    thumbnail_url: str
    image_url: str
    alt: str
    caption: str | None
    translation: dict[str, str | bool]


class PhotoOrder(BaseModel):
    expected: list[UUID] | None = Field(default=None, max_length=10000)
    ids: list[UUID] = Field(min_length=1, max_length=10000)


class PhotoCoverRead(BaseModel):
    photo_id: UUID | None


class PhotoCoverWrite(PhotoCoverRead):
    model_config = ConfigDict(extra="forbid")
    expected: UUID | None
