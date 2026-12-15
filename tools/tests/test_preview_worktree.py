"""Verify which Git refs may supply the code for a managed preview."""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[2] / "scripts"), *sys.path]):
    import preview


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
