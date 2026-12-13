"""Production visual comparison boundaries and backend source isolation."""

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.request import urlopen

from PIL import Image
from tools.tests.visual.fixture_api import HIKE, isolated_api
from tools.tests.visual.pixels import LIMIT, compare_png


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


class VisualBackendTests(unittest.TestCase):
    def test_backend_only_change_reaches_its_own_collection(self):
        def read_collection(origin):
            with urlopen(origin + "/api/hikes/collection?locale=en", timeout=5) as response:
                return json.load(response)

        root = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as work:
            scratch = Path(work)
            before, after = scratch / "before", scratch / "after"
            for side in (before, after):
                shutil.copytree(root / "backend/src", side / "backend/src")
                for path in ("maps", "frontend"):
                    (side / path).symlink_to(root / path, target_is_directory=True)
            # Change only a throwaway backend. The collection is the actual browser's data source.
            main = after / "backend/src/knut_vandrar_backend/main.py"
            with main.open("a") as source:
                source.write(
                    '\n@app.middleware("http")\n'
                    "async def empty_collection(request, call_next):\n"
                    '    if request.url.path == "/api/hikes/collection":\n'
                    "        return JSONResponse([])\n"
                    "    return await call_next(request)\n"
                )
            with (
                isolated_api(sys.executable, before, scratch / "base-data") as base_api,
                isolated_api(sys.executable, after, scratch / "candidate-data") as candidate_api,
            ):
                self.assertEqual(read_collection(candidate_api), [])
                self.assertEqual([row["id"] for row in read_collection(base_api)], [str(HIKE)])
                for role in ("base", "candidate"):
                    self.assertTrue((scratch / (role + "-data") / "fixture.sqlite").is_file())
