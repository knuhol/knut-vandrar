"""Verify when the launcher and manual command may remove a preview."""

import fcntl
import io
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import call, patch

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
        self.activity = self.enterContext(
            patch.object(preview, "require_inactive", return_value=False)
        )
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

        def activity(checkout, **_kwargs):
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

    def test_standalone_cleanup_stops_all_profiles_only_after_confirmation(self):
        candidate = self.worktree("kv-4")
        (candidate / ".env").touch()
        self.activity.side_effect = [True, True, False]

        def confirm(prompt):
            self.remove.assert_not_called()
            compose.assert_not_called()
            self.assertIn("Stop services and remove these merged previews", prompt)

            return "yes"

        self.confirm.side_effect = confirm
        with (
            patch.object(preview, "preview_worktrees", return_value=[candidate]),
            patch.object(preview, "settings"),
            patch.object(preview, "compose") as compose,
            patch.object(preview, "docker", return_value=subprocess.CompletedProcess([], 0, "")),
        ):
            self.assertEqual(preview.offer_cleanup(self.workspace), 0)

        self.assertEqual(
            self.activity.call_args_list,
            [
                call(candidate, allow_running_services=True),
                call(candidate, allow_running_services=True),
                call(candidate),
            ],
        )
        self.assertEqual(
            compose.call_args_list,
            [
                call(candidate, "--profile", "*", "stop"),
                call(candidate, "--profile", "*", "down", "--rmi", "local"),
            ],
        )
        self.git.assert_called_once_with("worktree", "remove", candidate)

    def test_standalone_cleanup_declined_leaves_running_services_alone(self):
        candidate = self.worktree("kv-4")
        self.activity.return_value = True
        self.confirm.return_value = ""
        with (
            patch.object(preview, "preview_worktrees", return_value=[candidate]),
            patch.object(preview, "compose") as compose,
        ):
            self.assertIsNone(preview.offer_cleanup(self.workspace))

        self.confirm.assert_called_once()
        compose.assert_not_called()
        self.remove.assert_not_called()

    def test_failed_or_incomplete_stop_preserves_resources(self):
        candidate = self.worktree("kv-4")
        later = self.worktree("kv-5")
        (candidate / ".env").touch()
        for stop_error, activity_after_stop, diagnostic in (
            (
                subprocess.CalledProcessError(1, ["docker", "compose", "stop"]),
                None,
                "Could not stop the preview services.",
            ),
            (
                None,
                ValueError("The preview still has running containers."),
                "Could not verify the preview after stopping its services.",
            ),
        ):
            with self.subTest(diagnostic=diagnostic):
                self.activity.side_effect = [True, True, True, activity_after_stop]
                self.remove.reset_mock()
                self.confirm.reset_mock()
                self.output.seek(0)
                self.output.truncate(0)
                with (
                    patch.object(preview, "preview_worktrees", return_value=[candidate, later]),
                    patch.object(preview, "settings"),
                    patch.object(preview, "compose", side_effect=stop_error) as compose,
                    patch.object(preview, "docker") as docker,
                ):
                    docker.return_value = subprocess.CompletedProcess([], 0, "preview-volume")
                    self.assertEqual(preview.offer_cleanup(self.workspace), 1)
                self.confirm.assert_called_once()
                self.remove.assert_called_once_with(candidate, 4, stop_services=True)
                compose.assert_called_once_with(candidate, "--profile", "*", "stop")
                self.git.assert_not_called()
                docker.assert_called_once()
                self.assertEqual(docker.call_args.args[:2], ("volume", "ls"))
                self.assertIn(diagnostic, self.output.getvalue())

    def test_running_preview_is_preserved_if_settings_disappear_during_activity_check(self):
        candidate = self.worktree("kv-4")
        env_file = candidate / ".env"
        env_file.touch()

        def activity(*_args, **_kwargs):
            env_file.unlink()

            return True

        self.activity.side_effect = activity
        with (
            patch.object(preview, "compose") as compose,
            patch.object(preview, "docker") as docker,
            self.assertRaisesRegex(preview.RemovalError, r"\.env disappeared"),
        ):
            preview.remove(candidate, 4, stop_services=True)

        compose.assert_not_called()
        docker.assert_not_called()
        self.git.assert_not_called()
        self.assertTrue(candidate.exists())

    def test_standalone_cleanup_reports_partial_volume_removal_failure(self):
        candidate = self.worktree("kv-4")
        self.worktree("kv-5")
        (candidate / ".env").touch()
        with (
            patch.object(preview, "settings"),
            patch.object(preview, "compose"),
            patch.object(preview, "docker") as docker,
        ):
            docker.side_effect = [
                subprocess.CompletedProcess(args=[], returncode=0, stdout="preview-volume"),
                subprocess.CalledProcessError(1, ["docker", "volume", "rm"]),
            ]
            self.assertEqual(preview.offer_cleanup(self.workspace), 1)

        self.confirm.assert_called_once()
        self.git.assert_called_once_with("worktree", "remove", candidate)
        self.assertIn(
            "Stopped preview cleanup at KV-4. Could not remove the Docker volumes.",
            self.output.getvalue(),
        )

    def test_noninteractive_launcher_does_not_attempt_cleanup(self):
        self.worktree("kv-4")
        self.terminal.return_value = False
        preview.offer_cleanup(self.workspace, self.requested)

        self.github.assert_not_called()
        self.confirm.assert_not_called()
        self.remove.assert_not_called()

    def test_cleanup_reports_busy_workspace_without_waiting(self):
        script = Path(preview.__file__).resolve()
        with (self.workspace / ".lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            result = subprocess.run(
                [sys.executable, str(script), "cleanup"],
                env={**os.environ, "KV_PREVIEW_HOME": str(self.workspace)},
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )

        self.assertEqual(result.returncode, 1)
        self.assertIn("Another preview command is using the workspace.", result.stderr)


class PreviewActivityTests(unittest.TestCase):
    def test_running_services_are_allowed_only_when_other_activity_checks_pass(self):
        checkout = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (checkout / ".env").touch()
        with (
            patch.object(preview, "docker", return_value=subprocess.CompletedProcess([], 0, "abc")),
            patch.object(preview, "worktree_in_use", return_value=False) as cwd_active,
            patch.object(preview, "unarchived_session", return_value=False) as session_active,
        ):
            with self.assertRaisesRegex(ValueError, "running containers"):
                preview.require_inactive(checkout)
            self.assertTrue(preview.require_inactive(checkout, allow_running_services=True))
            session_active.return_value = True
            with self.assertRaisesRegex(ValueError, "unarchived"):
                preview.require_inactive(checkout, allow_running_services=True)
            cwd_active.return_value = True
            with self.assertRaisesRegex(ValueError, "local process"):
                preview.require_inactive(checkout, allow_running_services=True)


class PreviewStatusTests(unittest.TestCase):
    def test_generated_paths_are_recognized_and_edits_are_reported(self):
        checkout = Path(self.enterContext(tempfile.TemporaryDirectory()))
        git = ["git", "-C", str(checkout)]
        subprocess.run([*git, "init", "-q"], check=True)
        (checkout / ".gitignore").write_text(
            ".idea/\n__pycache__/\nbuild/\n*.tsbuildinfo\nnode_modules/\n"
            "/frontend/next-env.d.ts\n/manual/\n.venv\n"
        )
        source = checkout / "reviewer.toml"
        source.write_text("original")
        subprocess.run([*git, "add", ".gitignore", "reviewer.toml"], check=True)
        subprocess.run(
            [
                *git,
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit",
                "-qm",
                "Fixture",
            ],
            check=True,
        )
        for name in (
            ".idea/workspace.xml",
            "node_modules/.package-lock.json",
            "backend/.mypy_cache/3.12/sample.json",
            "backend/build/lib/module.py",
            "frontend/next-env.d.ts",
            "frontend/tsconfig.tsbuildinfo",
            "tools/tests/visual/__pycache__/sources.cpython-315.pyc",
        ):
            artifact = checkout / name
            artifact.parent.mkdir(parents=True, exist_ok=True)
            artifact.write_text("generated")
        (checkout / "backend/.mypy_cache/.gitignore").write_text("*\n")

        with patch.object(preview, "worktree_branch", return_value="feature/kv-1"):
            self.assertEqual(preview.removal_ref(checkout)[0], "feature/kv-1")

            shelf = checkout / ".idea/shelf"
            shelf.mkdir()
            self.assertEqual(preview.removal_ref(checkout)[0], "feature/kv-1")
            patch_file = shelf / "shelved.patch"
            patch_file.write_text("shelved edits")
            with self.assertRaisesRegex(ValueError, "Shelved edits in .idea/shelf"):
                preview.removal_ref(checkout)
            patch_file.unlink()

            source.write_text("edited")
            (checkout / "manual").mkdir()
            (checkout / "manual/photo.txt").touch()
            (checkout / "backend/.venv").symlink_to(checkout / "manual", target_is_directory=True)
            with self.assertRaises(ValueError) as caught:
                preview.removal_ref(checkout)

        self.assertEqual(
            str(caught.exception).splitlines(),
            [
                "Local changes (Git status and path):",
                "   M 'reviewer.toml'",
                "Ignored paths outside cleanup policy:",
                "  'backend/.venv'",
                "  'manual'",
            ],
        )
