"""Hike edit failures shared by the editor and operational lifecycle."""


class HikeEditError(Exception):
    def __init__(self, detail: str | dict[str, str]):
        super().__init__(detail)
        self.detail = detail


class HikeMissing(HikeEditError):
    pass


class HikeConflict(HikeEditError):
    pass


class HikeContextChanged(HikeEditError):
    def __init__(self) -> None:
        super().__init__({"code": "context_changed"})


class InvalidHikeEdit(HikeEditError):
    pass


class HikeFieldError(InvalidHikeEdit):
    def __init__(self, field: str, message: str):
        super().__init__(message)
        self.field = field


class OversizedHikeFile(HikeFieldError):
    pass
