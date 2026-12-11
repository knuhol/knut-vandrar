"""Verify release intent and compare-and-swap behavior on private temporary Git refs."""

import contextlib
import os
import runpy
import subprocess
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
PROMOTION = runpy.run_path(str(ROOT / "scripts/sync-promoted-dev.py"))
RELEASE = runpy.run_path(str(ROOT / "scripts/check-deployment.py"))["release_target"]
REPO = "owner/project"


def promotion(source, result):
    return {
        "number": 7,
        "merged": True,
        "state": "closed",
        "commits": 2,
        "base": {"ref": "main", "repo": {"full_name": REPO}},
        "head": {"ref": "dev", "sha": source, "repo": {"full_name": REPO}},
        "merge_commit_sha": result,
    }


class EventIdentity(unittest.TestCase):
    def test_exact_merged_review(self):
        source, result = "a" * 40, "b" * 40
        verify = PROMOTION["promotion_length"]
        pr = promotion(source, result)
        self.assertEqual(verify(pr, REPO, source, result), 2)
        for field, value in (("merged", False), ("merge_commit_sha", source)):
            with self.subTest(field=field), self.assertRaises(ValueError):
                verify(pr | {field: value}, REPO, source, result)
        for side in ("base", "head"):
            for alteration in ({"ref": "wrong"}, {"repo": {"full_name": "fork/project"}}):
                with self.subTest(side=side, alteration=alteration), self.assertRaises(ValueError):
                    verify(pr | {side: pr[side] | alteration}, REPO, source, result)
        with self.assertRaises(ValueError):
            verify(pr, REPO, result, result)

    def test_deployments_select_only_current_exact_revisions(self):
        source, result = "a" * 40, "b" * 40
        pr = promotion(source, result) | {"merged": False, "state": "open"}
        responses = {
            "pulls/7": deepcopy(pr),
            "git/ref/heads/dev": {"object": {"sha": source}},
            "git/ref/heads/main": {"object": {"sha": result}},
        }
        event = {"repository": {"full_name": REPO}}
        push = event | {"ref": "refs/heads/main", "after": result, "deleted": False}
        request = event | {"pull_request": pr}
        self.assertEqual(
            RELEASE("pull_request", request, REPO, responses.__getitem__), ("dev", source)
        )
        self.assertEqual(RELEASE("push", push, REPO, responses.__getitem__), ("prod", result))
        for name, invalid in (
            ("workflow_dispatch", event),
            ("push", push | {"after": source}),
            ("push", push | {"ref": "refs/heads/dev"}),
            ("push", push | {"repository": {"full_name": "fork/project"}}),
            (
                "pull_request",
                request | {"pull_request": pr | {"base": pr["base"] | {"ref": "dev"}}},
            ),
        ):
            with self.subTest(name=name, invalid=invalid), self.assertRaises(ValueError):
                RELEASE(name, invalid, REPO, responses.__getitem__)
        for changed in (
            pr | {"state": "closed"},
            pr | {"head": pr["head"] | {"sha": result}},
            pr | {"head": pr["head"] | {"repo": {"full_name": "fork/project"}}},
        ):
            with self.subTest(current=changed), self.assertRaises(ValueError):
                RELEASE(
                    "pull_request", request, REPO, (responses | {"pulls/7": changed}).__getitem__
                )


class SyntheticRefs(unittest.TestCase):
    def git(self, *args):
        return subprocess.check_output(
            ["git", *args], cwd=self.checkout, text=True, stderr=subprocess.PIPE
        ).strip()

    def commit(self, file, value, message):
        (self.checkout / file).write_text(value)
        self.git("add", file)
        self.git("commit", "-m", message)
        return self.git("rev-parse", "HEAD")

    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.checkout = tmp / "local"
        self.checkout.mkdir()
        self.remote = str(tmp / "upstream.git")
        # All repository refs, hooks, URLs and author data in these tests are synthetic.
        self.enterContext(
            patch.dict(os.environ, {"GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull})
        )
        self.git("init", "--initial-branch=main")
        self.git("init", "--bare", self.remote)
        self.git("config", "user.name", "Author")
        self.git("config", "user.email", "author@example.invalid")
        self.base = self.commit("README.md", "base", "base")
        self.git("checkout", "-b", "dev")
        self.first = self.commit("feature", "one", "feature one (#1)")
        self.source = self.commit("feature", "two", "feature two (#2)")
        self.git("checkout", "main")
        self.git("config", "user.name", "Owner")
        self.git("cherry-pick", self.first, self.source)
        self.result = self.git("rev-parse", "HEAD")
        self.assertNotEqual(self.source, self.result)
        self.git("push", self.remote, "dev", "main")
        self.enterContext(contextlib.chdir(self.checkout))

    def sync(self, *, apply=True):
        return PROMOTION["synchronize"](self.remote, self.source, self.result, 2, apply=apply)

    def tip(self, branch):
        return self.git("--git-dir", self.remote, "rev-parse", "refs/heads/" + branch)

    def test_read_only_then_owner_sync_and_replay(self):
        self.assertIn("Verified", self.sync(apply=False))
        self.assertEqual(self.tip("dev"), self.source)
        self.assertIn("Synchronized", self.sync())
        self.assertEqual(self.tip("dev"), self.result)
        self.assertEqual(self.sync(), "Already synchronized.")

    def test_late_dev_advance_is_rejected_by_remote_lease(self):
        original_check = PROMOTION["check_tips"]
        self.git("checkout", "dev")
        advanced = self.commit("feature", "third", "concurrent feature")

        def advance_after_check(*args):
            decision = original_check(*args)
            self.git("push", self.remote, "dev")
            return decision

        with (
            patch.dict(PROMOTION["synchronize"].__globals__, check_tips=advance_after_check),
            self.assertRaises(subprocess.CalledProcessError),
        ):
            self.sync()
        self.assertEqual(self.tip("dev"), advanced)
        with self.assertRaisesRegex(ValueError, "dev has advanced"):
            self.sync()

    def test_changed_main_or_changed_feature_history_keeps_dev(self):
        self.commit("fix", "hotfix", "emergency change")
        self.git("push", self.remote, "main")
        with self.assertRaisesRegex(ValueError, "main has moved"):
            self.sync()
        self.result = self.tip("main")
        with self.assertRaisesRegex(ValueError, "history differs"):
            self.sync()
        self.assertEqual(self.tip("dev"), self.source)

    def test_matching_final_tree_alone_cannot_authorize_squashed_changes(self):
        self.git("checkout", "-b", "squashed", self.base)
        self.git("merge", "--squash", "dev")
        self.git("commit", "-m", "all features")
        self.result = self.git("rev-parse", "HEAD")
        self.assertEqual(
            self.git("rev-parse", self.result + "^{tree}"),
            self.git("rev-parse", self.source + "^{tree}"),
        )
        with self.assertRaises(ValueError):
            self.sync()
        self.assertEqual(self.tip("dev"), self.source)

    def test_deploy_launcher_rejects_stale_sha_before_checkout_or_compose(self):
        self.git("remote", "add", "origin", self.remote)
        tmp = self.checkout.parent
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        for name, body in (
            ("flock", "exit 0"),
            ("docker", 'printf "%s %s\\n" "$NEXT_PUBLIC_SOURCE_REVISION" "$*" >> "$CALL_LOG"'),
        ):
            stub = bin_dir / name
            stub.write_text(f"#!/bin/sh\n{body}\n")
            stub.chmod(0o700)
        (tmp / "development.env").touch()
        for version in (".nvmrc", ".python-version"):
            (self.checkout / version).write_text((ROOT / version).read_text())
        calls = tmp / "calls"
        env = os.environ | {
            "PATH": f"{bin_dir}:{os.environ['PATH']}",
            "DEPLOY_CONFIG_DIR": str(tmp),
            "XDG_STATE_HOME": str(tmp / "state"),
            "CALL_LOG": str(calls),
        }
        launcher = (ROOT / "scripts/deploy.sh").read_text()

        def deploy(revision):
            return subprocess.run(
                ["bash", "-s", "--", "dev", revision],
                input=launcher,
                text=True,
                capture_output=True,
                env=env,
            )

        stale = deploy(self.first)
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("Deployment is stale", stale.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD"), self.result)
        self.assertFalse(calls.exists())
        current = deploy(self.source)
        self.assertEqual(current.returncode, 0, current.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD"), self.source)
        invocations = calls.read_text().splitlines()
        self.assertEqual(len(invocations), 1)
        self.assertIn(f"{self.source} compose --project-name knut-vandrar-dev", invocations[0])
