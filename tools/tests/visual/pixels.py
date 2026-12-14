"""Compare per-channel pixel changes in each stable screen region."""

from PIL import Image, ImageChops

LIMIT = 0.002
DELTA = 16


def _material_change(value):
    if value > DELTA:
        return 255

    return 0


def compare_png(base, candidate, areas):
    with Image.open(base) as left, Image.open(candidate) as right:
        if left.size != right.size:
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
