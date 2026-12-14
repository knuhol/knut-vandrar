"""Check that separate checkouts keep their local stores separate."""

import tempfile
import unittest
from pathlib import Path

from scripts.local_storage import local_storage


class LocalStorageTests(unittest.TestCase):
    def test_fresh_checkouts_use_different_projects_and_private_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            parent = Path(temporary).resolve()
            projects = set()
            for name in ("first", "second"):
                root = parent / name
                selected = local_storage(root, {}, setup=True)
                self.assertEqual(Path(selected["KV_LOCAL_TRACKS"]), root / "backend/.media/tracks")
                self.assertTrue((root / "frontend/.preview").is_dir())
                self.assertEqual(local_storage(root, {}), selected)
                projects.add(selected["KV_LOCAL_PROJECT"])
            self.assertEqual(len(projects), 2)

    def test_external_track_path_is_rejected_before_setup_writes(self):
        with tempfile.TemporaryDirectory() as temporary:
            parent = Path(temporary).resolve()
            root = parent / "checkout"
            external = parent / "shared"
            with self.assertRaisesRegex(ValueError, "must belong to this checkout"):
                local_storage(root, {"MEDIA_ROOT": str(external)}, setup=True)

            self.assertFalse(external.exists())
            self.assertFalse(root.exists())
