"""Validate self-contained, static SVG artwork for database-backed location logos."""

import re
import xml.etree.ElementTree as ET
from typing import Never

SVG_NAMESPACE = "http://www.w3.org/2000/svg"
XLINK_HREF = "{http://www.w3.org/1999/xlink}href"
PRESENTATION = frozenset(
    [
        "clip-path",
        "clip-rule",
        "color",
        "display",
        "fill",
        "fill-opacity",
        "fill-rule",
        "font-family",
        "font-size",
        "font-style",
        "font-weight",
        "letter-spacing",
        "mask",
        "opacity",
        "paint-order",
        "stroke",
        "stroke-dasharray",
        "stroke-dashoffset",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-opacity",
        "stroke-width",
        "text-anchor",
        "text-decoration",
        "transform",
        "transform-origin",
        "vector-effect",
        "visibility",
        "dominant-baseline",
        "alignment-baseline",
        "stop-color",
        "stop-opacity",
    ]
)
ATTRIBUTES = (
    PRESENTATION
    | frozenset(
        [
            "id",
            "class",
            "style",
            "version",
            "viewBox",
            "preserveAspectRatio",
            "x",
            "y",
            "x1",
            "y1",
            "x2",
            "y2",
            "cx",
            "cy",
            "r",
            "rx",
            "ry",
            "fx",
            "fy",
            "fr",
            "width",
            "height",
            "d",
            "points",
            "pathLength",
            "offset",
            "gradientUnits",
            "gradientTransform",
            "spreadMethod",
            "patternUnits",
            "patternContentUnits",
            "patternTransform",
            "clipPathUnits",
            "maskUnits",
            "maskContentUnits",
            "dx",
            "dy",
            "rotate",
            "textLength",
            "lengthAdjust",
            "href",
            "role",
            "aria-label",
            "aria-labelledby",
            "aria-hidden",
        ]
    )
    | {"{http://www.w3.org/XML/1998/namespace}space", XLINK_HREF}
)
ELEMENTS = frozenset(
    [
        "svg",
        "g",
        "defs",
        "symbol",
        "use",
        "path",
        "rect",
        "circle",
        "ellipse",
        "line",
        "polyline",
        "polygon",
        "text",
        "tspan",
        "textPath",
        "title",
        "desc",
        "style",
        "linearGradient",
        "radialGradient",
        "stop",
        "pattern",
        "clipPath",
        "mask",
    ]
)
MAX_ELEMENTS = 20_000
MAX_DEPTH = 64
FRAGMENT = re.compile(r"#[\w.:-]+")
LOCAL_URL = re.compile(r"""url\(\s*(['"]?)(#[\w.:-]+)\1\s*\)""", re.IGNORECASE)
VALUE = re.compile(r"""[\w\s.,#%+*/()'"-]+""")
FUNCTION = re.compile(r"([\w-]+)\(")
FUNCTIONS = frozenset(
    [
        "rgb",
        "rgba",
        "hsl",
        "hsla",
        "hwb",
        "lab",
        "lch",
        "oklab",
        "oklch",
        "color",
        "matrix",
        "translate",
        "translatex",
        "translatey",
        "scale",
        "scalex",
        "scaley",
        "rotate",
        "skew",
        "skewx",
        "skewy",
    ]
)
RULE = re.compile(r"([\w.#,>+*~\s-]+)\{([^{}]*)\}")


class InvalidSVG(ValueError):
    pass


class _StaticSvgTree(ET.TreeBuilder):
    def __init__(self) -> None:
        super().__init__()
        self.depth = 0
        self.count = 0

    def start(self, tag: str, attrs: dict[str, str]) -> ET.Element:
        self.depth += 1
        self.count += 1
        if self.depth > MAX_DEPTH or self.count > MAX_ELEMENTS:
            raise InvalidSVG("Simplify the SVG to reduce the number or nesting of elements.")

        return super().start(tag, attrs)

    def end(self, tag: str) -> ET.Element:
        self.depth -= 1

        return super().end(tag)

    def doctype(self, name: str, pubid: str | None, system: str | None) -> None:
        raise InvalidSVG("Export an SVG without a document type or XML entities.")

    def pi(self, target: str, text: str | None = None) -> Never:
        raise InvalidSVG(
            "Export the SVG without XML processing instructions or external stylesheets."
        )


def _check_presentation(value: str) -> None:
    plain = LOCAL_URL.sub("none", value)
    if not VALUE.fullmatch(plain) or any(
        name.lower() not in FUNCTIONS for name in FUNCTION.findall(plain)
    ):
        raise InvalidSVG("Use static SVG styles and references within the same file.")


def _declarations(css: str) -> None:
    for declaration in css.split(";"):
        if not declaration.strip():
            continue

        name, _, value = declaration.partition(":")
        if name.strip().lower() not in PRESENTATION or not value.strip():
            raise InvalidSVG("Use plain SVG presentation styles in the logo.")

        _check_presentation(value.strip())


def _stylesheet(css: str) -> str:
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL).strip()
    start = 0
    while start < len(css):
        rule = RULE.match(css, start)
        if rule is None:
            raise InvalidSVG("Use local SVG style rules without imports or external resources.")

        _declarations(rule[2])
        start = rule.end()

    return css


def sanitize_svg_logo(content: bytes) -> bytes:
    try:
        root = ET.fromstring(content, parser=ET.XMLParser(target=_StaticSvgTree()))
    except InvalidSVG:
        raise
    except (ET.ParseError, LookupError, ValueError) as error:
        raise InvalidSVG("Choose a valid SVG, JPEG, PNG, GIF, WebP or AVIF logo.") from error

    if root.tag.startswith("{"):
        namespace = f"{{{SVG_NAMESPACE}}}"
    else:
        namespace = ""
    if root.tag != f"{namespace}svg":
        raise InvalidSVG("Choose a valid SVG, JPEG, PNG, GIF, WebP or AVIF logo.")

    pending = [root]
    ids: dict[str, ET.Element] = {}
    uses: list[str] = []
    count = 0
    while pending:
        node = pending.pop()
        count += 1
        if not node.tag.startswith(namespace) or node.tag[len(namespace) :] not in ELEMENTS:
            raise InvalidSVG("Export a static SVG without scripts, animation or embedded content.")

        name = node.tag[len(namespace) :]
        node.tag = f"{{{SVG_NAMESPACE}}}{name}"
        if name == "style":
            node.text = _stylesheet(node.text or "")

        for attribute, value in list(node.attrib.items()):
            if attribute.rsplit("}", 1)[-1].lower().startswith("on"):
                raise InvalidSVG("Export the SVG without scripts or event handlers.")
            if attribute not in ATTRIBUTES:
                del node.attrib[attribute]
            elif attribute in {"href", XLINK_HREF}:
                if not FRAGMENT.fullmatch(value):
                    raise InvalidSVG("Embed the artwork in the SVG and use local references only.")
                if name == "use":
                    uses.append(value[1:])
            elif attribute == "style":
                _declarations(value)
            elif attribute in PRESENTATION:
                _check_presentation(value)
        if element_id := node.get("id"):
            if element_id in ids:
                raise InvalidSVG("Give SVG elements unique IDs before exporting.")

            ids[element_id] = node

        for child in list(node):
            if child.tag in {
                f"{namespace}metadata",
                "{http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd}namedview",
            }:
                node.remove(child)
            else:
                pending.append(child)

    # Limit rendered geometry as well as XML size. Reused symbols may contain static shapes.
    rendered = count
    sizes: dict[str, int] = {}
    for target in uses:
        if target not in sizes:
            element = ids.get(target)
            if element is None:
                raise InvalidSVG("Include the artwork referenced by each SVG use element.")

            descendants = list(element.iter())
            if any(child.tag == f"{{{SVG_NAMESPACE}}}use" for child in descendants):
                raise InvalidSVG("Expand nested SVG use elements before exporting the logo.")

            sizes[target] = len(descendants)

        rendered += sizes[target]
        if rendered > MAX_ELEMENTS:
            raise InvalidSVG("Simplify the SVG to reduce repeated elements.")

    return ET.tostring(root, encoding="unicode").encode()
