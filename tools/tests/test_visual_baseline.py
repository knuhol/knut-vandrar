"""Production visual comparison boundaries and backend source isolation."""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.request import urlopen

from PIL import Image
from tools.tests.visual import sources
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


class TranslationReferenceTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.git("init", "--quiet")
        self.git("config", "user.name", "Visual test")
        self.git("config", "user.email", "visual@example.invalid")

        for path in sources.BUILD_INPUTS:
            if path in ("frontend", "backend", "maps"):
                self.write(path + "/original", path)
            elif path in (".nvmrc", ".python-version"):
                self.write(path, (sources.ROOT / path).read_text())
            else:
                self.write(path, "pinned")
        for path in sources.TRANSLATION_BLOBS:
            self.write(path, "before")
        self.base = self.commit()

        for path in sources.TRANSLATION_BLOBS:
            self.write(path, "reviewed " + path)
        self.approved = self.commit()
        blobs = {path: self.git("rev-parse", "HEAD:" + path) for path in sources.TRANSLATION_BLOBS}
        self.write("tools/check", "first verification")
        self.parent = self.commit()
        self.enterContext(
            patch.multiple(
                sources,
                ROOT=self.repo,
                REVIEWED_BASE=self.base,
                REVIEWED_RENDER=self.approved,
                VERIFICATION_PARENT=self.parent,
                TRANSLATION_BLOBS=blobs,
            )
        )

    def test_only_the_two_pinned_blobs_change_in_the_disposable_reference(self):
        self.write("tools/new-check", "new verification")
        candidate = self.commit()
        self.write("frontend/src/i18n/messages.ts", "uncommitted")
        pair = sources.comparison_sources(self.base, candidate)
        self.assertNotIn("translationReference", pair["candidate"])

        for role, source in pair.items():
            output = self.root / role
            sources.extract_build_files(source, output)
            for path in sources.TRANSLATION_BLOBS:
                self.assertEqual((output / path).read_text(), "reviewed " + path)
            for folder in ("frontend", "backend", "maps"):
                self.assertEqual((output / folder / "original").read_text(), folder)

        self.assertEqual(self.git("show", self.base + ":frontend/src/i18n/messages.ts"), "before")
        self.assertEqual((self.repo / "frontend/src/i18n/messages.ts").read_text(), "uncommitted")

    def test_original_failure_unrelated_base_and_later_comparisons_stay_unadjusted(self):
        verification = self.commit()
        later = self.commit()
        for base, head in (
            (self.base, self.approved),
            (self.base, self.parent),
            (self.approved, verification),
            (self.base, later),
        ):
            self.assertNotIn("translationReference", sources.comparison_sources(base, head)["base"])

    def test_browser_build_rejects_the_wrong_node_version(self):
        source = sources.comparison_sources(self.base, self.commit())["base"]
        with (
            patch.object(sources, "extract_build_files") as extract,
            patch.object(sources.subprocess, "check_output", return_value="vwrong"),
            self.assertRaisesRegex(ValueError, "pinned runtimes"),
        ):
            sources.export_revision(source, self.repo)
        extract.assert_called_once_with(source, self.repo)

    def test_a_wrong_translation_object_cannot_redefine_the_reference(self):
        verification = self.commit()
        path = "frontend/src/i18n/messages.ts"
        old = self.git("rev-parse", self.base + ":" + path)
        with (
            patch.dict(sources.TRANSLATION_BLOBS, {path: old}),
            self.assertRaisesRegex(ValueError, "reviewed Git object"),
        ):
            sources.comparison_sources(self.base, verification)

    def test_any_build_change_expires_the_reference(self):
        for path in (
            *sources.TRANSLATION_BLOBS,
            "frontend/extra.scss",
            "backend/original",
            "maps/original",
            "package-lock.json",
        ):
            with self.subTest(path=path):
                self.git("read-tree", self.parent)
                self.write(path, "unexpected")
                self.git("add", "--", path)
                tree = self.git("write-tree")
                head = self.git("commit-tree", tree, "-p", self.parent, "-m", "changed")
                self.assertNotIn(
                    "translationReference", sources.comparison_sources(self.base, head)["base"]
                )

    def write(self, name, content):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

    def commit(self):
        self.git("add", ".")
        self.git("commit", "--allow-empty", "--no-gpg-sign", "-m", "fixture")

        return self.git("rev-parse", "HEAD")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, text=True).strip()
