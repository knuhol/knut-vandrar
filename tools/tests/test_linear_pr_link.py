"""Exercise the PR description update without writing to GitHub."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/linear-pr-link.yml"
KV68_URL = "https://linear.app/knutvandrar/issue/KV-68"
REFERENCE = f"x-ref Linear: [KV-68]({KV68_URL})"
LEGACY_REFERENCE = f"**Linear issue:** [KV-68]({KV68_URL})"
DESCRIPTION = "## Summary\n\nSome `$(literal)` Markdown.  \n\nSee [KV-19](https://linear.app/knutvandrar/issue/KV-19)."


class LinearPRLink(unittest.TestCase):
    def setUp(self):
        self.workflow = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)
        self.job = self.workflow["jobs"]["link-issue"]
        (step,) = self.job["steps"]
        self.command = step["run"]
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        gh = self.root / "gh"
        gh.write_text(
            """#!/bin/sh
case "$*" in
  'api --method GET repos/owner/project/pulls -f state=open -f base=dev -f head='*) cat "$CURRENT_BODY" ;;
  'api --method PATCH repos/owner/project/pulls/145 --input - --silent') cat > "$PATCH" ;;
  *) exit 2 ;;
esac
"""
        )
        gh.chmod(0o700)

    def proposed_body(self, branch, before, run_sha="current-head", head_repo="owner/project"):
        event_path = self.root / "event"
        body_path = self.root / "body"
        patch_path = self.root / "patch"
        patch_path.unlink(missing_ok=True)
        run = {
            "head_branch": branch,
            "head_sha": run_sha,
            "head_repository": {"full_name": head_repo},
        }
        event_path.write_text(json.dumps({"workflow_run": run}))
        current = {"repo": {"full_name": head_repo}, "sha": "current-head"}
        body_path.write_text(json.dumps([{"body": before, "number": 145, "head": current}]))
        env = os.environ | {
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "GITHUB_EVENT_PATH": str(event_path),
            "GITHUB_REPOSITORY": "owner/project",
            "CURRENT_BODY": str(body_path),
            "PATCH": str(patch_path),
        }
        subprocess.run(["bash", "-euo", "pipefail", "-c", self.command], env=env, check=True)
        if not patch_path.exists():
            return None

        return json.loads(patch_path.read_text())["body"]

    def test_inserts_dynamic_reference_after_preserving_description(self):
        footer = REFERENCE.replace("KV-68", "KV-12")
        self.assertEqual(
            self.proposed_body("knut/kV-12-topic", DESCRIPTION), f"{DESCRIPTION}\n\n{footer}"
        )
        self.assertEqual(self.proposed_body("kv-68-topic", None), REFERENCE)
        self.assertIsNone(self.proposed_body("dev", DESCRIPTION))

    def test_moves_and_deduplicates_metadata_lines(self):
        body = (
            f"{LEGACY_REFERENCE}\n\n{DESCRIPTION}\n\n{REFERENCE}\n\nAfter an edit.\n\n{REFERENCE}\n"
        )
        expected = f"{DESCRIPTION}\n\nAfter an edit.\n\n{REFERENCE}"
        self.assertEqual(self.proposed_body("knut/kv-68-topic", body), expected)
        self.assertIsNone(self.proposed_body("knut/kv-68-topic", expected))

    def test_only_ticket_branch_ci_requests_can_start_the_workflow(self):
        self.assertEqual(set(self.workflow["on"]), {"workflow_run"})
        trigger = self.workflow["on"]["workflow_run"]
        self.assertEqual(trigger["workflows"], ["CI"])
        self.assertEqual(trigger["types"], ["requested"])
        self.assertCountEqual(
            trigger["branches"],
            [
                "[kK][vV]-[0-9]+",
                "[kK][vV]-[0-9]+-**",
                "**/[kK][vV]-[0-9]+",
                "**/[kK][vV]-[0-9]+-**",
            ],
        )
        self.assertIn("github.event.workflow_run.event == 'pull_request'", self.job["if"])

    def test_skips_stale_ci_and_missing_head_repository(self):
        self.assertIsNone(self.proposed_body("knut/kv-68-topic", DESCRIPTION, run_sha="older-head"))
        self.assertIsNone(self.proposed_body("knut/kv-68-topic", DESCRIPTION, head_repo=""))

    def test_links_fork_pr_with_no_pr_in_the_event(self):
        self.assertEqual(
            self.proposed_body("fork/kv-68-topic", DESCRIPTION, head_repo="fork/project"),
            f"{DESCRIPTION}\n\n{REFERENCE}",
        )
