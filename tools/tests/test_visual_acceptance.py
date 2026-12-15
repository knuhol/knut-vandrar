"""Exercise the browser outcome, GitHub review boundary and signed release chain offline."""

import base64
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import yaml
from PIL import Image
from tools import visual_acceptance as gate

ROOT = Path(__file__).resolve().parents[2]
with patch.object(sys, "path", [str(ROOT / "tools/tests/visual"), *sys.path]):
    from tools.tests.visual import compare


class BrowserOutcome(unittest.TestCase):
    def run_capture(self, output, *, pixel=False, font=False, failure=False, ci=True):
        def capture(source, role_dir, area, *args):
            candidate = area.name == "candidate"
            if candidate and failure:
                raise RuntimeError("Missing keyboard focus")

            image = Image.new("RGB", (100, 200))
            if candidate and pixel:
                image.putpixel((1, 1), (255, 0, 0))
            image.save(area / "page.png")
            state = {"target": [0, 0, 5, 5], "size": list(image.size)}
            manifest = {"states": {"page": state}, "browser": "pinned", "detail": {}}
            (area / "capture.json").write_text(json.dumps(manifest))
            if candidate and font:
                return ["another"]

            return ["original"]

        rev = gate.git("rev-parse", "HEAD")
        args = ["compare", "--base", rev, "--candidate", rev, "--output", str(output)]
        if ci:
            args.append("--report-only")
        with (
            patch.object(sys, "argv", args),
            patch.dict(os.environ),
            patch.object(compare, "capture_revision", capture),
        ):
            compare.main()

    def test_only_completed_pixel_and_font_differences_are_reviewable(self):
        for pixel, font, expected in (
            (False, False, []),
            (False, True, ["fonts"]),
            (True, False, ["page"]),
            (True, True, ["fonts", "page"]),
        ):
            with self.subTest(expected=expected), tempfile.TemporaryDirectory() as work:
                output = Path(work) / "comparison"
                self.run_capture(output, pixel=pixel, font=font)
                with zipfile.ZipFile(Path(work) / "evidence.zip", "w") as archive:
                    for path in output.rglob("*"):
                        if path.is_file():
                            archive.write(path, path.relative_to(output))

                    rev = gate.git("rev-parse", "HEAD")
                    self.assertEqual(gate.evidence(archive, rev, rev, True)["changes"], expected)
                    with self.assertRaises(ValueError):
                        gate.evidence(archive, rev, "new", True)
                    with self.assertRaises(ValueError):
                        gate.evidence(archive, rev, rev, False)

                if pixel:
                    with Image.open(output / "differences/page.png") as diff:
                        self.assertEqual(diff.getpixel((1, 1)), (255, 18, 93))

    def test_local_differences_still_exit_nonzero_and_ci_cannot_waive_failure(self):
        with tempfile.TemporaryDirectory() as work:
            output = Path(work)
            with self.assertRaises(SystemExit):
                self.run_capture(output / "local", font=True, ci=False)
            self.assertNotIn("failure", json.loads((output / "local/report.json").read_text()))
            with self.assertRaisesRegex(SystemExit, "keyboard focus"):
                self.run_capture(output / "ci", failure=True, pixel=True)
            failed = json.loads((output / "ci/report.json").read_text())
            self.assertIn("failure", failed)
            self.assertNotIn("reviewRequired", failed)


class Approval(unittest.TestCase):
    def setUp(self):
        self.pr = {
            "number": 7,
            "base": {"sha": "base"},
            "head": {"sha": "head", "repo": {"id": 9}},
            "merge_commit_sha": "tested",
        }
        self.run = {
            "event": "pull_request",
            "path": gate.WORKFLOW,
            "conclusion": "success",
            "id": 12,
            "head_sha": "head",
            "head_branch": "topic",
            "head_repository": {"owner": {"login": "person"}, "id": 9},
        }
        self.record = {
            "repo": "person/project",
            "pr": 7,
            "base": "base",
            "head": "head",
            "merge": "tested",
            "before": "tree-a",
            "after": "tree-b",
            "review": 13,
            "changes": ["fonts"],
            "attempt": 1,
            "ci": 12,
            "pairs": {"fonts": ["a", "b"]},
        }
        self.approval = {
            "state": "approved",
            "user": {"id": 1},
            "environments": [{"name": "visual-review"}],
        }
        self.reviews = [self.approval]
        self.outputs = []
        self.attempt = 1
        self.enterContext(patch.object(gate, "api", self.github))
        self.enterContext(
            patch.dict(
                os.environ,
                GITHUB_REPOSITORY="person/project",
                CHECK_TOKEN="app",
                GITHUB_RUN_ID="13",
            )
        )

    def github(self, path, body=None, *, token=None):
        if path.startswith("pulls?"):
            return [self.pr]
        if path == "git/ref/heads/dev":
            return {"object": {"sha": "base"}}
        if path == "actions/runs/12":
            return {"run_attempt": self.attempt, "conclusion": "success"}
        if path == "actions/runs/13/approvals":
            return self.reviews
        if path.startswith("issues/7/comments?"):
            return [{"user": {"login": "github-actions[bot]"}, "body": self.outputs[0][1]["body"]}]

        self.outputs.append((path, body, token))

    def keys(self):
        key = subprocess.check_output(["openssl", "genpkey", "-algorithm", "ED25519"])
        public = subprocess.check_output(["openssl", "pkey", "-pubout"], input=key)
        os.environ["VISUAL_SIGNING_KEY"] = base64.b64encode(key).decode()
        os.environ["VISUAL_PUBLIC_KEYS"] = base64.b64encode(public).decode()

    def publish(self):
        os.environ["RECORD"] = json.dumps(self.record)
        gate.publish(self.run, 1)

    def test_owner_can_approve_own_pr_and_receipt_survives_without_artifacts(self):
        self.keys()
        self.publish()
        comment, check = self.outputs
        self.assertEqual((comment[0], comment[2]), ("issues/7/comments", None))
        self.assertEqual((check[0], check[2]), ("check-runs", "app"))
        self.assertEqual(check[1]["head_sha"], "tested")
        self.assertEqual(gate.receipt(self.pr, "tree-a", "tree-b", 1)["owner"], 1)
        for before, after in (("else", "tree-b"), ("tree-a", "new")):
            with self.assertRaises(ValueError):
                gate.receipt(self.pr, before, after, 1)

        old = os.environ["VISUAL_PUBLIC_KEYS"]
        self.keys()
        with self.assertRaises(ValueError):
            gate.receipt(self.pr, "tree-a", "tree-b", 1)
        os.environ["VISUAL_PUBLIC_KEYS"] += "\n" + old
        gate.receipt(self.pr, "tree-a", "tree-b", 1)
        comment[1]["body"] = comment[1]["body"].replace("tested", "forged")
        with self.assertRaises(ValueError):
            gate.receipt(self.pr, "tree-a", "tree-b", 1)

    def test_clean_run_needs_no_review(self):
        self.keys()
        self.record["changes"] = []
        self.reviews = []
        self.publish()
        self.assertEqual(self.outputs[-1][1]["conclusion"], "success")

    def test_missing_rejected_wrong_environment_or_other_actor_cannot_approve(self):
        for reviews in (
            [],
            [self.approval | {"state": "rejected"}],
            [self.approval | {"environments": [{"name": "development"}]}],
            [self.approval | {"user": {"id": 2}}],
        ):
            self.reviews = reviews
            with self.assertRaisesRegex(ValueError, "owner review"):
                self.publish()
        self.assertEqual(self.outputs, [])

    def test_stale_revisions_attempts_and_untrusted_sources_cannot_publish(self):
        for key in ("base", "head", "merge", "repo", "pr", "review", "ci"):
            with patch.dict(self.record, {key: "moved"}), self.assertRaises(ValueError):
                self.publish()
        for key in ("path", "event", "conclusion", "head_sha"):
            with patch.dict(self.run, {key: "wrong"}), self.assertRaises(ValueError):
                self.publish()
        self.attempt = 2
        with self.assertRaisesRegex(ValueError, "CI changed"):
            self.publish()
        self.assertEqual(self.outputs, [])


class Release(unittest.TestCase):
    def test_feature_chain_survives_dev_reset_only_with_original_squash_and_matching_trees(self):
        first = {"tree": {"sha": "one"}, "parents": [{"sha": "base"}]}
        later = {
            "tree": {"sha": "two"},
            "parents": [{"sha": "first"}],
            "author": {"name": "owner"},
            "message": "later change",
            "committer": {"email": "41898282+github-actions[bot]@users.noreply.github.com"},
        }
        pulls = [{"merge_commit_sha": "original"}, {"merge_commit_sha": "first"}]
        commits = {
            "git/commits/first": first,
            "git/commits/rebased": later,
            "git/commits/original": later | {"parents": [{"sha": "old-dev"}]},
        }
        with (
            patch.object(gate, "api", side_effect=commits.__getitem__),
            patch.object(gate, "git", return_value="start"),
            patch.object(gate, "merged_pulls", return_value=pulls),
            patch.object(gate, "receipt", side_effect=lambda *args: args),
        ):
            self.assertEqual(
                list(gate.feature_records("base", "rebased", 1)),
                [(pulls[1], "start", "one", 1), (pulls[0], "one", "two", 1)],
            )
            later["message"] = "unrelated"
            with self.assertRaises(ValueError):
                list(gate.feature_records("base", "rebased", 1))

    def test_composed_features_and_docs_require_no_repeat_review(self):
        result = {"changes": ["page", "fonts"], "pairs": {"page": ["a", "c"], "fonts": ["x", "y"]}}
        first = {"changes": ["page"], "pairs": {"page": ["a", "b"], "fonts": ["x", "x"]}}
        docs = {"changes": [], "pairs": {}}
        last = {"changes": ["page", "fonts"], "pairs": {"page": ["b", "c"], "fonts": ["x", "y"]}}
        gate.verify_changes(result, [first, docs, last])
        for records in ([], [first], [last], [last, first], [first, last | {"changes": []}]):
            with self.assertRaises(ValueError):
                gate.verify_changes(result, records)
        with self.assertRaises(ValueError):
            gate.verify_changes(result | {"pairs": {"page": ["a", "new"]}}, [first, last])

    def test_promotion_and_rebased_push_must_deploy_the_same_tree(self):
        pr = {
            "head": {"ref": "dev", "sha": "squash", "repo": {"full_name": "owner/project"}},
            "base": {"ref": "main", "sha": "old"},
            "state": "open",
            "merge_commit_sha": "tested",
        }
        event = {"pull_request": pr, "number": 8}
        push = {"ref": "refs/heads/main"}
        with (
            patch.dict(os.environ, GITHUB_REPOSITORY="owner/project"),
            patch.object(gate, "merged_pulls", return_value=[pr | {"merge_commit_sha": "rebased"}]),
            patch.object(gate, "git", return_value="tree") as git,
            patch.object(
                gate,
                "api",
                side_effect=lambda path: {
                    "pulls/8": pr,
                    "git/commits/squash": {"tree": {"sha": "tree"}},
                }[path],
            ),
        ):
            self.assertEqual(gate.released_head(event, "tested", "old"), "squash")
            self.assertEqual(gate.released_head(push, "rebased", "old"), "squash")
            git.return_value = "wrong"
            with self.assertRaises(ValueError):
                gate.released_head(push, "rebased", "old")
            with self.assertRaises(ValueError):
                gate.released_head(event, "stale", "old")

    def test_only_protected_publisher_can_use_the_app(self):
        workflow = yaml.load(
            (ROOT / ".github/workflows/visual-acceptance.yml").read_text(), Loader=yaml.BaseLoader
        )
        self.assertEqual(list(workflow["on"]), ["workflow_run"])
        jobs = workflow["jobs"]
        self.assertEqual(jobs["review"]["environment"]["name"], "visual-review")
        self.assertEqual(jobs["publish"]["environment"], "visual-publisher")
        self.assertNotIn("secrets.", str(jobs["inspect"]))
        self.assertNotIn("secrets.", str(jobs["review"]))
        app = jobs["publish"]["steps"][1]["with"]
        self.assertEqual(
            {k: v for k, v in app.items() if k.startswith("permission-")},
            {"permission-checks": "write"},
        )
