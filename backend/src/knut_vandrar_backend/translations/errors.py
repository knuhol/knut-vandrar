"""Translation editing failures shared by the API and non-HTTP callers."""


class TranslationError(Exception):
    """The proposed translation edit cannot be applied."""


class TranslationContextChanged(TranslationError):
    def __init__(self, field: str):
        super().__init__(f"The saved context changed for {field}")
        self.field = field


class TranslationConflict(TranslationError):
    def __init__(self, reason: str | dict[str, object]):
        super().__init__(reason)
        self.reason = reason


class InvalidTranslation(TranslationError):
    """The proposed text or editorial action is invalid for this field."""
