"""Compare per-channel pixel changes in each stable screen region."""

from PIL import Image, ImageChops

LIMIT = 0.002
DELTA = 16


def _material_change(value):
    if value > DELTA:
        return 255

    return 0


def state_regions(before, after):
    """Include both target boxes so movement cannot reduce the reviewed area."""
    width, height = before["size"]
    if before["size"] != after["size"] or height <= 96:
        raise ValueError("Invalid screenshot dimensions")

    a, b = before["target"], after["target"]
    for x1, y1, x2, y2 in (a, b):
        if not (0 <= x1 < x2 <= width and 0 <= y1 < y2 <= height):
            raise ValueError("Invalid capture target")

    return {
        "top": [0, 0, width, 96],
        "content": [0, 96, width, height],
        "target": [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])],
    }


def compare_png(base, candidate, areas, *, expected_size=None):
    with Image.open(base, formats=["PNG"]) as left, Image.open(candidate, formats=["PNG"]) as right:
        if left.size != right.size or (expected_size and list(left.size) != expected_size):
            raise ValueError("Screenshot dimensions differ")

        bands = ImageChops.difference(left.convert("RGB"), right.convert("RGB")).split()
        diff = ImageChops.lighter(ImageChops.lighter(bands[0], bands[1]), bands[2])
        material = diff.point(_material_change)
        results = {}
        for name, box in areas.items():
            region = material.crop(tuple(box))
            total = region.width * region.height
            count = region.histogram()[255]
            results[name] = {"changed": count, "pixels": total, "ratio": count / total}

        return results, Image.composite(
            Image.new("RGB", left.size, "#ff125d"),
            right.convert("RGB").convert("L").convert("RGB"),
            material,
        )
