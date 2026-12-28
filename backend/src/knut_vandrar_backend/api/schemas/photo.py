from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from knut_vandrar_backend.api.schemas.pagination import Page
from knut_vandrar_backend.api.schemas.translation import TranslatedSectionRead
from knut_vandrar_backend.models.photo import FEATURED_PHOTO_LIMIT
from knut_vandrar_backend.translations.fields import source_schema


class PhotoEditorialSource(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_extra=source_schema("photo"))
    alt: str = Field(default="", max_length=1000)
    caption: str | None = Field(default=None, max_length=5000)


class PhotoWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: PhotoEditorialSource


class PhotoSource(BaseModel):
    url: str
    width: int


class PhotoRead(TranslatedSectionRead):
    id: UUID
    hike_id: UUID
    sort_order: int
    featured: bool = False
    width: int
    height: int
    thumbnail_url: str
    image_url: str
    sources: list[PhotoSource] = Field(default_factory=list)
    alt: str
    caption: str | None
    translation: dict[str, str | bool]


class PhotoGalleryPage(Page[PhotoRead]):
    featured_ids: list[UUID] = Field(default_factory=list)


class PhotoFeaturedRead(BaseModel):
    ids: list[UUID] = Field(max_length=FEATURED_PHOTO_LIMIT)


class PhotoFeaturedWrite(PhotoFeaturedRead):
    model_config = ConfigDict(extra="forbid")
    expected: list[UUID] = Field(max_length=FEATURED_PHOTO_LIMIT)


class PhotoOrder(BaseModel):
    expected: list[UUID] | None = Field(default=None, max_length=10000)
    ids: list[UUID] = Field(min_length=1, max_length=10000)


class LocationPhotoOrder(PhotoOrder):
    expected_visible: list[UUID] = Field(max_length=10000)


class PhotoCoverRead(BaseModel):
    photo_id: UUID | None


class PhotoCoverWrite(PhotoCoverRead):
    model_config = ConfigDict(extra="forbid")
    expected: UUID | None


class LocationPhotoRead(TranslatedSectionRead):
    id: UUID
    sort_order: int
    featured: bool
    visible: bool
    width: int
    height: int
    thumbnail_url: str
    image_url: str
    sources: list[PhotoSource]
    alt: str
    caption: str | None
    translation: dict[str, str]
    source_id: UUID | None = None
    hike_id: UUID | None = None
    hike_title: str | None = None
    candidate: bool = False
    available: bool = True
    pending_publication: bool = False


class LocationGallery(Page[LocationPhotoRead]):
    featured_ids: list[UUID]
    cover_id: UUID | None


class VisibilityChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    source_id: UUID | None = None
    visible: bool
    was_cover: bool = False
    was_featured: bool = False


class LocationSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    visibility: list[VisibilityChange] = Field(default_factory=list, max_length=10000)
    cover: PhotoCoverWrite | None = None
    featured: PhotoFeaturedWrite | None = None
