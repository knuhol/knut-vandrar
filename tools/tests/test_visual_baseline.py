"""A small but meaningful visual difference must still fail its own stable region."""

import tempfile
import unittest
from pathlib import Path

from PIL import Image
from visual.pixels import LIMIT, compare_png


class VisualBudgetTests(unittest.TestCase):
    def test_strict_channel_and_area_boundaries(self):
        with tempfile.TemporaryDirectory() as root:
            a, b = (Path(root) / name for name in ("before.png", "after.png"))
            image = Image.new("RGB", (100, 100))
            image.save(a)
            for x in range(20):
                image.putpixel((x, 0), (0, 0, 17))
            image.putpixel((20, 0), (16, 16, 16))
            image.save(b)
            regions = {"page": (0, 0, 100, 100), "button": (0, 0, 25, 4)}
            measured, _ = compare_png(a, b, regions)
            self.assertEqual(measured["page"]["ratio"], LIMIT)
            self.assertGreater(measured["button"]["ratio"], LIMIT)
            image.putpixel((20, 0), (17, 0, 0))
            image.save(b)
            measured, _ = compare_png(a, b, regions)
            self.assertGreater(measured["page"]["ratio"], LIMIT)
