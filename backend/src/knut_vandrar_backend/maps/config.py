"""Repository-owned interactive map configuration."""

import json
import math
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[4]

# OpenFreeMap POI IDs with independently verified overnight restrictions.
OVERNIGHT_POI_EXCLUSIONS = {
    13535072951: "Gåsån, OSM node 1353507295 (sleeping=emergency)",
}


def public_colors(token_file: Path) -> dict[str, str]:
    """Read the public palette used by map styles and generated artwork."""
    css = token_file.read_text()
    tokens = dict(
        re.findall(
            r"--color-([\w-]+):\s*(#[0-9a-fA-F]{6});",
            css,
        )
    )
    # Resolve the project's existing paper color-mix without duplicating its value.
    paper = re.search(
        r"--color-paper:\s*color-mix\(in srgb, var\(--color-([\w-]+)\) ([\d.]+)%, white\);", css
    )
    if paper:
        base = tokens[paper.group(1)].removeprefix("#")
        fraction = float(paper.group(2)) / 100
        channels = []
        for offset in (0, 2, 4):
            channel = int(base[offset : offset + 2], 16)
            mixed = channel * fraction + 255 * (1 - fraction)
            rounded = math.floor(mixed + 0.5)
            channels.append(f"{rounded:02x}")
        tokens["paper"] = "#" + "".join(channels)

    return tokens


def load_config(root: Path = ROOT) -> tuple[dict[str, Any], dict[str, Any], dict[str, str]]:
    config = json.loads((root / "maps/config.json").read_text())
    style = json.loads((root / "maps/vandrar.json").read_text())
    credits = json.loads((root / "frontend/src/maps/attribution.json").read_text())
    style["sources"]["openmaptiles"]["attribution"] = credits["basemap"]
    tokens = public_colors(root / "frontend/src/styles/tokens.css")
    for key, value in config["overlay"].items():
        if key.endswith("Token") and value not in tokens:
            raise ValueError(f"Map color token is unavailable: {value}")

    return config, style, tokens
