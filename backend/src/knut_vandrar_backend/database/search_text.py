"""Unicode comparison keys for admin search. Display text stays in its original form."""

import re
import sys
import unicodedata
from functools import cache

from sqlalchemy import ColumnElement, String, func, literal_column


@cache
def _marks() -> re.Pattern[str]:
    # Both engines use the same Unicode mark set, including marks outside U+0300–036F.
    marks = (chr(code) for code in range(sys.maxunicode + 1))
    return re.compile(
        "[" + "".join(ch for ch in marks if unicodedata.category(ch).startswith("M")) + "]+"
    )


def search_text(value: str) -> str:
    return _marks().sub("", unicodedata.normalize("NFD", value.casefold()))


def search_text_column(value: ColumnElement[str], dialect: str) -> ColumnElement[str]:
    if dialect == "sqlite":
        return func.search_text(value, type_=String)
    folded = func.casefold(value.collate("pg_unicode_fast"))
    decomposed = func.normalize(folded, literal_column("NFD"))

    return func.regexp_replace(decomposed, _marks().pattern, "", "g", type_=String)
