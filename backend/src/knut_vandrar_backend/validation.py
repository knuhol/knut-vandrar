"""Named fields and identity text shared by editable values."""

from typing import Annotated

from pydantic import AfterValidator

from knut_vandrar_backend.translations.fields import nonblank

IdentityText = Annotated[str, AfterValidator(nonblank)]


class FieldProblem(ValueError):
    """Point a cross-field constraint at the control that can resolve it."""

    def __init__(self, field: str, message: str):
        super().__init__(message)
        self.field = field
