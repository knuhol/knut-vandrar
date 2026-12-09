"""Public and administrative overnight accommodation contracts."""

from datetime import UTC, date, datetime, timedelta
from typing import Self
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

from knut_vandrar_backend.api.editing import FieldProblem
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.overnights.location import LocationStatus


class OvernightDetails(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    name: str | None = Field(default=None, max_length=300)
    accommodation_type: AccommodationType
    arrival_at: AwareDatetime | None = None
    departure_at: AwareDatetime | None = None


class OvernightStayWrite(OvernightDetails):
    overnight_dates: list[date] = Field(min_length=1, max_length=3660)

    @model_validator(mode="after")
    def validate_stay(self) -> Self:
        if self.arrival_at and self.departure_at and self.departure_at < self.arrival_at:
            raise FieldProblem("departure_at", "Departure must be on or after arrival")
        self.overnight_dates.sort()
        if any(
            following - previous != timedelta(days=1)
            for previous, following in zip(
                self.overnight_dates, self.overnight_dates[1:], strict=False
            )
        ):
            raise FieldProblem("overnight_dates", "Overnight dates must be unique and consecutive")
        return self


class OvernightPoiRead(BaseModel):
    latitude: float
    longitude: float
    name: str | None
    accommodation_type: AccommodationType
    distance_metres: float
    location_status: LocationStatus


class OvernightStayRead(OvernightDetails):
    id: UUID | None
    overnight_dates: list[date]
    night_count: int
    provisional_date: date | None = None
    stationary_since: datetime | None = None
    manual: bool = False
    automation: dict[str, dict[str, object]] = Field(default_factory=dict)
    location_status: LocationStatus = "unverified"

    @field_validator("arrival_at", "departure_at", "stationary_since", mode="before")
    @classmethod
    def normalize_stored_timestamp(cls, value: object) -> object:
        if isinstance(value, datetime) and value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value
