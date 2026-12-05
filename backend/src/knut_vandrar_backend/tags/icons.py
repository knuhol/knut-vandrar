"""Supported Tabler outline icon identifiers from the pinned frontend package."""

from importlib.resources import files
from typing import Annotated

from pydantic import AfterValidator, Field

SUPPORTED_ICONS = frozenset(files(__package__).joinpath("icons.txt").read_text().splitlines())


def supported_icon(value: str) -> str:
    if value not in SUPPORTED_ICONS:
        raise ValueError("Choose a supported icon.")
    return value


IconReference = Annotated[str, Field(min_length=1, max_length=80), AfterValidator(supported_icon)]
