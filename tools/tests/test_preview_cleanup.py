"""Verify when the launcher and manual command may remove a preview."""

import io
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

with patch.object(sys, "path", [str(Path(__file__).resolve().parents[2] / "scripts"), *sys.path]):
    import preview


class PreviewCleanupTests(unittest.TestCase):
    def setUp(self):
        self.workspace = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.requested = self.worktree("kv-9")
        self.output = self.enterContext(redirect_stdout(io.StringIO()))
        self.terminal = self.enterContext(patch.object(self.output, "isatty", return_value=True))
        self.enterContext(patch.object(sys.stdin, "isatty", return_value=True))
        self.confirm = self.enterContext(patch("builtins.input", return_value="yes"))
        self.local = self.enterContext(patch.object(preview, "removal_ref", side_effect=self.ref))
        self.github = self.enterContext(patch.object(preview, "github_pr", side_effect=self.prs))
        self.activity = self.enterContext(patch.object(preview, "require_inactive"))
        self.remove = self.enterContext(patch.object(preview, "remove", wraps=preview.remove))
        self.git = self.enterContext(patch.object(preview, "git"))

    def worktree(self, name):
        path = self.workspace / name
        path.mkdir()
        (path / ".git").touch()

        return path

    @staticmethod
    def ref(checkout):
        return f"feature/{checkout.name}", checkout.name

    @staticmethod
    def prs(*args, **_kwargs):
        branch = args[-1]
        if args[0] == "view":
            branch = f"feature/kv-{branch}"
        issue = branch.rsplit("/", 1)[-1]
        pull = {
            "number": int(issue[3:]),
            "state": "MERGED",
            "baseRefName": "dev",
            "headRefName": branch,
            "headRefOid": issue,
            "isCrossRepository": False,
        }

        if args[0] == "view":
            return pull

        return [pull]

    def test_only_eligible_previews_are_offered_in_one_confirmation(self):
        dirty = self.worktree("kv-1")
        active = self.worktree("kv-2")
        closed = self.worktree("kv-3")
        eligible = self.worktree("kv-4")
        other = self.worktree("kv-5")

        def ref(checkout):
            if checkout == dirty:
                raise ValueError("The worktree has local changes.")

            return self.ref(checkout)

        def prs(*args, **kwargs):
            result = self.prs(*args, **kwargs)
            if args[-1] == self.ref(closed)[0]:
                result[0]["state"] = "CLOSED"

            return result

        def activity(checkout):
            if checkout == active:
                raise ValueError("A local process is using this worktree.")

        self.local.side_effect = ref
        self.github.side_effect = prs
        self.activity.side_effect = activity
        preview.offer_cleanup(self.workspace, self.requested)

        self.confirm.assert_called_once()
        prompt = self.confirm.call_args.args[0]
        self.assertIn("KV-4 (PR #4), KV-5 (PR #5)", prompt)
        for checkout in (dirty, active, closed, self.requested):
            self.assertNotIn(checkout.name.upper(), prompt)
        self.assertEqual(
            [call.args for call in self.remove.call_args_list], [(eligible, 4), (other, 5)]
        )

    def test_declining_or_losing_activity_safety_preserves_preview(self):
        candidate = self.worktree("kv-4")
        self.confirm.return_value = ""
        preview.offer_cleanup(self.workspace, self.requested)
        self.remove.assert_not_called()

        self.confirm.return_value = "y"
        self.activity.side_effect = [None, ValueError("The preview still has running containers.")]
        preview.offer_cleanup(self.workspace, self.requested)
        self.git.assert_not_called()
        self.assertTrue(candidate.exists())

    def test_manual_removal_respects_launcher_lease_and_activity(self):
        candidate = self.worktree("kv-4")
        with (
            preview.preview_session(candidate),
            self.assertRaisesRegex(ValueError, "A launcher session"),
        ):
            preview.remove(candidate, 4)
        self.activity.assert_not_called()
        self.git.assert_not_called()

        self.activity.side_effect = ValueError(
            "A Codex session for this worktree is still unarchived."
        )
        with self.assertRaisesRegex(ValueError, "still unarchived"):
            preview.remove(candidate, 4)
        self.git.assert_not_called()

        self.activity.side_effect = None
        preview.remove(candidate, 4)
        self.git.assert_called_once_with("worktree", "remove", candidate)

    def test_github_failure_skips_the_whole_offer(self):
        self.worktree("kv-4")
        self.worktree("kv-5")
        self.github.side_effect = [self.prs("feature/kv-4"), subprocess.TimeoutExpired("gh", 10)]
        preview.offer_cleanup(self.workspace, self.requested)

        self.confirm.assert_not_called()
        self.remove.assert_not_called()
        self.assertIn("GitHub merge status is unavailable", self.output.getvalue())

    def test_noninteractive_launcher_does_not_attempt_cleanup(self):
        self.worktree("kv-4")
        self.terminal.return_value = False
        preview.offer_cleanup(self.workspace, self.requested)

        self.github.assert_not_called()
        self.confirm.assert_not_called()
        self.remove.assert_not_called()
