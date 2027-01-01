"""Verify which Git refs may supply the code for a managed preview."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[2] / "scripts"), *sys.path]):
    import preview
    import preview_seed


class PreviewWorktreeTests(unittest.TestCase):
    def setUp(self):
        workspace = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.checkout = workspace / "kv-1"
        self.branch = "feature/kv-1"

    def test_remote_only_branch_requires_local_review_before_checkout(self):
        refs = f"refs/remotes/origin/{self.branch}"
        with (
            patch.object(preview, "git", return_value=refs) as git,
            self.assertRaisesRegex(ValueError, "create its local tracking branch"),
        ):
            preview.ensure_worktree(self.checkout, self.branch)

        self.assertNotIn("worktree", [call.args[0] for call in git.call_args_list])

    def test_existing_local_branch_is_used_even_when_origin_has_the_branch(self):
        refs = f"refs/heads/{self.branch}\nrefs/remotes/origin/{self.branch}"
        with patch.object(preview, "git", return_value=refs) as git:
            preview.ensure_worktree(self.checkout, self.branch)

        git.assert_called_with("worktree", "add", self.checkout, self.branch)

    def test_new_branch_uses_accepted_dev(self):
        with patch.object(preview, "git", return_value="") as git:
            preview.ensure_worktree(self.checkout, self.branch)

        git.assert_called_with("worktree", "add", "-b", self.branch, self.checkout, "origin/dev")

    def test_preview_credential_keys_are_private_to_each_checkout_and_stable(self):
        def read(checkout):
            return dict(
                line.split("=", 1) for line in (checkout / ".env").read_text().splitlines() if line
            )

        other = self.checkout.with_name("kv-2")
        keys = set()
        with patch.object(preview, "settings", side_effect=read):
            for checkout in (self.checkout, other):
                checkout.mkdir()
                preview.configure(checkout)
                before = read(checkout)
                preview.configure(checkout)
                self.assertEqual(read(checkout), before)
                keys.update(
                    before[name] for name in ("EDITORIAL_BINDING_KEY", "API_ACCESS_PROXY_SECRET")
                )
        self.assertEqual(len(keys), 4)

    def test_seed_cache_requires_current_sanitizer(self):
        workspace = self.checkout.parent.resolve()
        cached = workspace / ".seed-fixture"
        cached.mkdir()
        (workspace / ".seed-pg19").symlink_to(cached.name)
        (cached / "database.dump").touch()
        (cached / "media").mkdir()
        with patch.object(preview_seed, "acquire_archives", side_effect=ValueError("test refresh")):
            with self.assertRaisesRegex(ValueError, "test refresh"):
                preview_seed.seed(workspace)
            self.assertEqual((workspace / ".seed-pg19").resolve(), cached)
            checksum = hashlib.sha256(
                (preview_seed.ROOT / "scripts/preview-sanitize.sql").read_bytes()
            ).hexdigest()
            (cached / "sanitizer.sha256").write_text(checksum)
            self.assertEqual(preview_seed.seed(workspace), cached)
