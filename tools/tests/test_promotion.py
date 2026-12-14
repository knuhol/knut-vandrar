"""Verify read-only promotion decisions and release intent on temporary Git refs."""

import contextlib
import io
import json
import os
import runpy
import subprocess
import sys
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

import yaml

ROOT = Path(__file__).resolve().parents[2]
promotion_module = runpy.run_path(str(ROOT / "scripts/verify-promotion.py"))
release_target = runpy.run_path(str(ROOT / "scripts/check-deployment.py"))["release_target"]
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
    def test_private_verification_uses_only_read_only_checkout_credentials(self):
        workflow = yaml.load(
            (ROOT / ".github/workflows/verify-promotion.yml").read_text(), Loader=yaml.BaseLoader
        )
        self.assertEqual(workflow["permissions"], {"contents": "read", "pull-requests": "read"})
        verify = workflow["jobs"]["verify"]
        self.assertNotIn("permissions", verify)
        self.assertNotIn("environment", verify)
        checkout = next(
            step for step in verify["steps"] if step.get("uses", "").startswith("actions/checkout@")
        )
        self.assertEqual(checkout["with"], {"fetch-depth": "0", "persist-credentials": "true"})
        self.assertNotIn("secrets.", str(workflow))

    def test_exact_merged_review(self):
        source, result = "a" * 40, "b" * 40
        verify = promotion_module["promotion_length"]
        pr = promotion(source, result)
        self.assertEqual(verify(pr, REPO, source, result), 2)
        for count in (0, -1, True, None, "2"):
            with self.subTest(count=count), self.assertRaisesRegex(ValueError, "commit count"):
                verify(pr | {"commits": count}, REPO, source, result)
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
            release_target("pull_request", request, REPO, responses.__getitem__), ("dev", source)
        )
        self.assertEqual(
            release_target("push", push, REPO, responses.__getitem__), ("prod", result)
        )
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
                release_target(name, invalid, REPO, responses.__getitem__)
        for changed in (
            pr | {"state": "closed"},
            pr | {"head": pr["head"] | {"sha": result}},
            pr | {"head": pr["head"] | {"repo": {"full_name": "fork/project"}}},
        ):
            with self.subTest(current=changed), self.assertRaises(ValueError):
                release_target(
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
        self.git("push", self.remote, "dev", "main", "dev:refs/pull/7/head")
        self.enterContext(contextlib.chdir(self.checkout))

    def verify(self, count=2):
        self.observed = io.StringIO()
        with contextlib.redirect_stdout(self.observed):
            return promotion_module["verify"](self.remote, 7, self.source, self.result, count)

    def tip(self, branch):
        return self.git("--git-dir", self.remote, "rev-parse", "refs/heads/" + branch)

    def test_read_only_replay_and_already_synchronized(self):
        for _ in range(2):
            self.assertEqual(
                self.verify(), "Verified promotion. dev still identifies the reviewed source."
            )
            self.assertEqual(
                self.observed.getvalue(), f"Observed dev={self.source} main={self.result}\n"
            )
            self.assertEqual((self.tip("dev"), self.tip("main")), (self.source, self.result))
        # Seed the already-synchronized case independently of the verifier.
        self.git("--git-dir", self.remote, "update-ref", "refs/heads/dev", self.result, self.source)
        self.assertEqual(self.verify(), "Already synchronized.")
        self.assertEqual(
            self.observed.getvalue(), f"Observed dev={self.result} main={self.result}\n"
        )
        self.assertEqual(self.tip("dev"), self.result)

    def test_cli_rejects_apply(self):
        run = subprocess.run(
            [
                sys.executable,
                str(ROOT / "scripts/verify-promotion.py"),
                "--repo",
                REPO,
                "--pr",
                "7",
                "--source",
                self.source,
                "--result",
                self.result,
                "--apply",
            ],
            check=False,
            text=True,
            capture_output=True,
        )
        self.assertEqual(run.returncode, 2)
        self.assertIn("unrecognized arguments: --apply", run.stderr)
        self.assertEqual((self.tip("dev"), self.tip("main")), (self.source, self.result))

    def test_late_main_advance_cannot_change_dev(self):
        original_check = promotion_module["check_tips"]
        advanced = self.commit("fix", "new", "concurrent hotfix")

        def advance_after_check(*args):
            decision = original_check(*args)
            self.git("push", self.remote, "main")

            return decision

        with patch.dict(promotion_module["verify"].__globals__, check_tips=advance_after_check):
            self.verify()
        self.assertEqual(
            self.observed.getvalue(), f"Observed dev={self.source} main={self.result}\n"
        )
        self.assertEqual((self.tip("dev"), self.tip("main")), (self.source, advanced))
        with self.assertRaisesRegex(ValueError, "main has moved"):
            self.verify()
        self.assertEqual(self.observed.getvalue(), f"Observed dev={self.source} main={advanced}\n")

    def test_advanced_dev_is_preserved(self):
        self.git("checkout", "dev")
        advanced = self.commit("feature", "third", "concurrent feature")
        self.git("push", self.remote, "dev")
        with self.assertRaisesRegex(ValueError, "dev has advanced"):
            self.verify()
        self.assertEqual(self.observed.getvalue(), f"Observed dev={advanced} main={self.result}\n")
        self.assertEqual((self.tip("dev"), self.tip("main")), (advanced, self.result))

    def test_main_change_during_history_walk_is_reported_as_drift(self):
        advanced = self.commit("fix", "new", "concurrent hotfix")
        original_history = promotion_module["feature_history"]

        def walk(revision, count):
            history = original_history(revision, count)
            if revision == self.source:
                self.git("push", self.remote, "main")

            return history

        with (
            patch.dict(promotion_module["verify"].__globals__, feature_history=walk),
            self.assertRaisesRegex(ValueError, "main has moved"),
        ):
            self.verify()
        self.assertEqual(self.observed.getvalue(), f"Observed dev={self.source} main={advanced}\n")

    def test_absent_dev_is_reported_with_current_main_sha(self):
        self.git("--git-dir", self.remote, "update-ref", "-d", "refs/heads/dev", self.source)
        with self.assertRaisesRegex(ValueError, "dev has advanced"):
            self.verify()
        self.assertEqual(self.observed.getvalue(), f"Observed dev=missing main={self.result}\n")

    def test_changed_main_or_changed_feature_history_keeps_dev(self):
        self.commit("fix", "hotfix", "emergency change")
        self.git("push", self.remote, "main")
        with self.assertRaisesRegex(ValueError, "main has moved"):
            self.verify()
        self.result = self.tip("main")
        with self.assertRaisesRegex(ValueError, "history differs"):
            self.verify()
        self.assertEqual(self.tip("dev"), self.source)

    def test_matching_final_tree_alone_cannot_authorize_squashed_changes(self):
        self.git("checkout", "-b", "squashed", self.base)
        self.git("merge", "--squash", "dev")
        self.git("commit", "-m", "all features")
        self.result = self.git("rev-parse", "HEAD")
        self.git(
            "push",
            f"--force-with-lease=refs/heads/main:{self.tip('main')}",
            self.remote,
            "HEAD:main",
        )
        self.assertEqual(
            self.git("rev-parse", self.result + "^{tree}"),
            self.git("rev-parse", self.source + "^{tree}"),
        )
        with self.assertRaisesRegex(ValueError, "linear feature commits|feature history differs"):
            self.verify()
        self.assertEqual(self.tip("dev"), self.source)

    def prepare_promotion_opener(self):
        workflow = yaml.load(
            (ROOT / ".github/workflows/dev-to-main-pr.yml").read_text(), Loader=yaml.BaseLoader
        )
        steps = workflow["jobs"]["create-promotion-pr"]["steps"]
        self.check_promotion, self.open_promotion = steps[-2:]
        self.assertEqual(self.check_promotion["env"], {"GH_TOKEN": "${{ github.token }}"})
        self.assertEqual(
            self.open_promotion["env"], {"GH_TOKEN": "${{ secrets.PROMOTION_PR_TOKEN }}"}
        )
        self.assertEqual(self.open_promotion["if"], "steps.promotion.outputs.needed == 'true'")

        scripts = self.checkout / "scripts"
        scripts.mkdir()
        verifier = ROOT / "scripts/verify-promotion.py"
        (scripts / verifier.name).write_bytes(verifier.read_bytes())
        tmp = self.checkout.parent
        (tmp / "python").symlink_to(sys.executable)
        self.calls = tmp / "opened"
        self.promotion_output = tmp / "promotion-output"
        gh = tmp / "gh"
        gh.write_text("""#!/bin/sh
case "$*" in
    *git/ref/heads/dev*) git --git-dir "$REMOTE" rev-parse refs/heads/dev ;;
    *compare/main...*) printf '%s\\n' "$COMPARISON" ;;
    *git/commits/*) echo "$DEV_TREE" ;;
    *pulls*) echo '[]' ;;
    'pr create'*) echo created >> "$CALLS" ;;
    *) exit 2 ;;
esac
""")
        gh.chmod(0o700)

    def run_promotion(self, main, dev, *, main_tree=None, dev_tree=None):
        if main_tree is None:
            main_tree = self.git("rev-parse", f"{main}^{{tree}}")
        if dev_tree is None:
            dev_tree = self.git("rev-parse", f"{dev}^{{tree}}")
        behind, ahead = self.git("rev-list", "--left-right", "--count", f"{main}...{dev}").split()
        statuses = {
            (False, False): "identical",
            (False, True): "ahead",
            (True, False): "behind",
            (True, True): "diverged",
        }
        comparison = {
            "status": statuses[(behind != "0", ahead != "0")],
            "base_commit": {"sha": main, "commit": {"tree": {"sha": main_tree}}},
        }
        self.promotion_output.write_text("")
        env = os.environ | {
            "PATH": f"{self.checkout.parent}:{os.environ['PATH']}",
            "GITHUB_SHA": dev,
            "GH_TOKEN": "synthetic",
            "GITHUB_REPOSITORY": REPO,
            "GITHUB_REPOSITORY_OWNER": "owner",
            "GITHUB_OUTPUT": str(self.promotion_output),
            "REMOTE": self.remote,
            "COMPARISON": json.dumps(comparison),
            "DEV_TREE": dev_tree,
            "CALLS": str(self.calls),
        }
        result = self.run_workflow_step(self.check_promotion, env)
        if result.returncode == 0 and self.promotion_output.read_text() == "needed=true\n":
            return self.run_workflow_step(self.open_promotion, env)

        return result

    def run_workflow_step(self, step, env):
        return subprocess.run(
            ["bash", "-euo", "pipefail", "-c", step["run"]],
            env=env,
            text=True,
            capture_output=True,
            check=False,
        )

    def test_promotion_opener_checks_current_revision_and_full_trees(self):
        self.prepare_promotion_opener()
        replay = self.run_promotion(self.result, self.source)
        self.assertEqual(replay.returncode, 0, replay.stderr)
        self.assertIn("same tree", replay.stdout)

        stale = self.run_promotion(self.result, self.first)
        self.assertEqual(stale.returncode, 0, stale.stderr)
        self.assertIn("newer dev revision", stale.stdout)
        self.assertFalse(self.calls.exists())

        for malformed in ({"main_tree": "123"}, {"dev_tree": ""}, {"dev_tree": "g" * 40}):
            with self.subTest(malformed=malformed):
                unproven = self.run_promotion(self.base, self.source, **malformed)
                self.assertNotEqual(unproven.returncode, 0)
                self.assertFalse(self.calls.exists())

        fresh = self.run_promotion(self.base, self.source)
        self.assertEqual(fresh.returncode, 0, fresh.stderr)
        self.assertEqual(self.calls.read_text(), "created\n")

    def test_two_consecutive_promotions_after_rebase_without_synchronizing_dev(self):
        self.prepare_promotion_opener()
        for release in ("third", "fourth"):
            with self.subTest(release=release):
                self.git("checkout", "dev")
                self.source = self.commit("feature", release, f"release {release}")
                self.git("push", self.remote, "dev", "dev:refs/pull/7/head")

                opened = self.run_promotion(self.result, self.source)
                self.assertEqual(opened.returncode, 0, opened.stderr)
                self.assertEqual((self.tip("dev"), self.tip("main")), (self.source, self.result))

                # Model the owner's rebase merge without changing the dev ref.
                self.git("checkout", "-B", "release-result", "dev")
                self.git("-c", "advice.skippedCherryPicks=false", "rebase", "main")
                result = self.git("rev-parse", "HEAD")
                self.assertEqual(self.git("rev-list", "--count", f"{self.result}..{result}"), "1")
                self.git("push", self.remote, "HEAD:main")
                self.git("branch", "-f", "main", "HEAD")
                self.result = result
                self.assertNotEqual(self.source, self.result)
                self.assertEqual((self.tip("dev"), self.tip("main")), (self.source, self.result))
                count = int(self.git("rev-list", "--count", "main..dev"))
                self.assertIn("Verified promotion", self.verify(count))
                no_changes = self.run_promotion(self.result, self.source)
                self.assertEqual(no_changes.returncode, 0, no_changes.stderr)
                self.assertIn("same tree", no_changes.stdout)

        self.assertEqual(self.calls.read_text().splitlines(), ["created", "created"])

    def test_promotion_opener_rejects_a_main_hotfix(self):
        self.prepare_promotion_opener()
        hotfix = self.commit("feature", "hotfix on main", "urgent change")
        self.git("push", self.remote, "main")
        self.git("checkout", "dev")
        self.commit("feature", "new dev work", "next release")
        dev = self.commit("notes", "release notes", "document the release")
        self.git("push", self.remote, "dev")
        divergent = self.run_promotion(hotfix, dev)
        self.assertNotEqual(divergent.returncode, 0)
        self.assertIn("Owner reconciliation", divergent.stdout)
        self.assertIn("main does not match the already-promoted dev commits", divergent.stderr)
        self.assertFalse(self.calls.exists())
        self.assertEqual((self.tip("dev"), self.tip("main")), (dev, hotfix))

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
        # Stub the configuration boundary; this fixture tests SHA locking and dispatch only.
        (self.checkout / "scripts").mkdir()
        (self.checkout / "scripts/vps-compose.sh").write_bytes(
            (ROOT / "scripts/vps-compose.sh").read_bytes()
        )
        (self.checkout / "scripts/config.py").write_text(
            "import os, subprocess, sys\nassert sys.argv[1:5] == ['run','development','compose','--']\n"
            "os.environ['NEXT_PUBLIC_SOURCE_REVISION']=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()\n"
            "os.execvp(sys.argv[5],sys.argv[5:])\n"
        )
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
                check=False,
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
        self.assertEqual(
            invocations[0],
            f"{self.source} compose --project-name knut-vandrar-dev-beta-001 "
            "-f docker-compose.vps.yml -f docker-compose.vps.dev.yml "
            "up --build --detach --wait --wait-timeout 240 --remove-orphans",
        )
