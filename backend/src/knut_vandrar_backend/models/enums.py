"""Fixed database-backed enum values."""

from enum import StrEnum


class HikeStatus(StrEnum):
    PLANNED = "planned"
    ONGOING = "ongoing"
    COMPLETED = "completed"
    ABORTED = "aborted"


class RouteDirection(StrEnum):
    FORWARD = "forward"
    BACKWARD = "backward"


class LocationKind(StrEnum):
    TRAIL = "trail"
    AREA = "area"


class InformationStatus(StrEnum):
    UNKNOWN = "unknown"
    KNOWN = "known"


class AccommodationType(StrEnum):
    TENT = "tent"
    SHELTER = "shelter"
    WILDERNESS_HUT = "wilderness_hut"
    RENTAL_WILDERNESS_HUT = "rental_wilderness_hut"
    MOUNTAIN_HUT = "mountain_hut"
    OTHER_PAID_ACCOMMODATION = "other_paid_accommodation"


class WaterSourceType(StrEnum):
    TAP = "tap"
    SHOP = "shop"
    NATURAL = "natural"


class RestrictionType(StrEnum):
    CAMPING_RESTRICTED = "camping_restricted"
    ADVANCE_BOOKING_REQUIRED = "advance_booking_required"
    FEES_APPLY = "fees_apply"


class PageKey(StrEnum):
    ABOUT = "about"
    CZECH_TRANSLATION_NOTES = "czech-translation-notes"
    PRIVACY_POLICY = "privacy-policy"


class PageTemplate(StrEnum):
    ABOUT = "about"
    STANDARD = "standard"
