"""Exercise the browser outcome, GitHub review boundary and signed release chain offline."""

import base64
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

import yaml
from PIL import Image
from tools import visual_acceptance as gate
from tools.tests.visual.sources import extract_build_files

ROOT = Path(__file__).resolve().parents[2]
with patch.object(sys, "path", [str(ROOT / "tools/tests/visual"), *sys.path]):
    import containers
    from tools.tests.visual import compare


class BrowserOutcome(unittest.TestCase):
    def test_build_uses_committed_production_context_and_standalone_lockfile(self):
        rev = gate.git("rev-parse", "HEAD")
        with tempfile.TemporaryDirectory() as work:
            workspace = Path(work) / "export"
            extract_build_files({"revision": rev}, workspace)
            for path in (
                ".npmrc",
                ".dockerignore",
                "frontend/Dockerfile",
                "frontend/package-lock.json",
            ):
                self.assertEqual(
                    (workspace / path).read_text().strip(), gate.git("show", rev + ":" + path)
                )
            self.assertFalse((workspace / ".env").exists())
            with patch.object(containers, "docker") as docker:
                containers.build(workspace, "frontend", "web", {"NEXT_PUBLIC_SOURCE_REVISION": rev})
            command = docker.call_args
            self.assertEqual(
                command.args[:5], ("build", "--target", "production", "-f", "frontend/Dockerfile")
            )
            self.assertEqual(command.args[-1], ".")
            self.assertEqual(command.kwargs["cwd"], workspace)

    def test_browser_runs_default_image_command_and_cleans_up_on_failure(self):
        with (
            patch.object(containers, "docker") as docker,
            patch.object(containers, "HTTPConnection") as http,
        ):
            docker.side_effect = ["web-id", "", "127.0.0.1:12345", ""]
            http.return_value.getresponse.return_value.status = 200
            with self.assertRaisesRegex(RuntimeError, "capture failed"), ExitStack() as stack:
                _, url = containers.start(stack, "web-image", "fixture", 3000, {"PORT": "3000"})
                self.assertEqual(url, "http://127.0.0.1:12345")
                create = docker.call_args_list[0].args
                self.assertEqual(create[-1], "web-image")
                self.assertNotIn("--entrypoint", create)
                self.assertIn("127.0.0.1::3000", create)
                self.assertEqual(docker.call_args_list[1].args, ("start", "web-id"))
                raise RuntimeError("capture failed")

            self.assertEqual(docker.call_args.args, ("rm", "--force", "--volumes", "web-id"))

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

    def evidence(self, output):
        rev = gate.git("rev-parse", "HEAD")
        with zipfile.ZipFile(output.parent / "evidence.zip", "w") as archive:
            for path in output.rglob("*"):
                if path.is_file():
                    archive.write(path, path.relative_to(output))

            with self.assertRaises(ValueError):
                gate.evidence(archive, rev, "new", True)
            with self.assertRaises(ValueError):
                gate.evidence(archive, rev, rev, False)

            return gate.evidence(archive, rev, rev, True)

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
                self.assertEqual(self.evidence(output)["changes"], expected)

                if pixel:
                    with Image.open(output / "differences/page.png") as diff:
                        self.assertEqual(diff.getpixel((1, 1)), (255, 18, 93))

    def test_recompute_pixels_even_when_report_claims_a_clean_run(self):
        with tempfile.TemporaryDirectory() as work:
            output = Path(work) / "comparison"
            self.run_capture(output)
            path = output / "candidate/page.png"
            with Image.open(path) as image:
                # Only the small target crosses the budget.
                image.putpixel((1, 1), (255, 0, 0))
                image.save(path)
            with self.assertRaisesRegex(ValueError, "Reported pixels"):
                self.evidence(output)

    def test_reject_substituted_highlight_and_missing_state(self):
        with tempfile.TemporaryDirectory() as work:
            output = Path(work) / "comparison"
            self.run_capture(output, pixel=True)
            (output / "differences/page.png").write_bytes(
                (output / "candidate/page.png").read_bytes()
            )
            with self.assertRaisesRegex(ValueError, "highlighted difference"):
                self.evidence(output)
            (output / "base/page.png").unlink()
            with self.assertRaisesRegex(ValueError, "inventory"):
                self.evidence(output)

    def test_pending_breakpoint_widths_follow_later_features(self):
        with (
            tempfile.TemporaryDirectory() as work,
            patch.dict(os.environ, VISUAL_RELEASE_BASE="origin/main"),
            patch.object(compare, "breakpoint_changes", side_effect=[{641}, {832}]),
        ):
            output = Path(work) / "comparison"
            self.run_capture(output)
            report = json.loads((output / "report.json").read_text())
            self.assertEqual(report["widths"], [390, 640, 642, 831, 833, 1440])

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
    def test_optional_width_can_bridge_only_identical_endpoints(self):
        key = "public-en-833-detail"
        result = {"changes": [key], "pairs": {key: ["a", "b"]}}
        regular = {"changes": [], "widths": [390, 1440], "pairs": {"fonts": ["x", "x"]}}
        reviewed = result | {"widths": [390, 831, 833, 1440]}
        gate.verify_changes(result, [regular, reviewed, regular])
        gate.verify_changes(result, [reviewed, regular])
        for records in (
            [regular],
            [regular, reviewed | {"pairs": {key: ["other", "b"]}}],
            [reviewed | {"pairs": {key: ["a", "other"]}}, regular],
            [regular | {"widths": reviewed["widths"]}, reviewed],
            [regular, reviewed | {"changes": []}],
        ):
            with self.assertRaises(ValueError):
                gate.verify_changes(result, records)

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

    def test_fork_dev_branch_reaches_inspection_but_same_repo_promotion_does_not(self):
        workflow = yaml.load(
            (ROOT / ".github/workflows/visual-acceptance.yml").read_text(), Loader=yaml.BaseLoader
        )
        predicate = workflow["jobs"]["inspect"]["if"]
        for context, value in (
            ("workflow_run.event", "pull_request"),
            ("workflow_run.conclusion", "success"),
            ("workflow_run.path", gate.WORKFLOW),
            ("workflow_run.head_branch", "$BRANCH"),
            ("workflow_run.head_repository.id", "$SOURCE"),
            ("repository.id", "1"),
        ):
            predicate = predicate.replace("github.event." + context, f'"{value}"')
        for branch, repo, expected in (("dev", "1", 1), ("dev", "2", 0), ("topic", "1", 0)):
            result = subprocess.run(
                ["bash", "-c", f"[[ {' '.join(predicate.splitlines())} ]]"],
                env=os.environ | {"BRANCH": branch, "SOURCE": repo},
                check=False,
            )
            self.assertEqual(result.returncode, expected)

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
