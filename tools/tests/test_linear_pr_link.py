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
        workflow = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)
        self.job = workflow["jobs"]["link-issue"]
        (step,) = self.job["steps"]
        self.command = step["run"]
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        gh = self.root / "gh"
        gh.write_text(
            """#!/bin/sh
case "$*" in
  'api repos/owner/project/pulls/145') cat "$CURRENT_BODY" ;;
  'api --method PATCH repos/owner/project/pulls/145 --input - --silent') cat > "$PATCH" ;;
  *) exit 2 ;;
esac
"""
        )
        gh.chmod(0o700)

    def proposed_body(self, branch, before):
        event_path = self.root / "event"
        body_path = self.root / "body"
        patch_path = self.root / "patch"
        patch_path.unlink(missing_ok=True)
        event_path.write_text(
            json.dumps({"pull_request": {"head": {"ref": branch}}, "number": 145})
        )
        body_path.write_text(json.dumps({"body": before}))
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

    def test_only_same_repository_promotions_skip_the_job(self):
        predicate = self.job["if"]
        for context, name in (
            ("github.event.pull_request.head.repo.full_name", "HEAD_REPO"),
            ("github.base_ref", "BASE"),
            ("github.head_ref", "HEAD"),
            ("github.repository", "REPO"),
        ):
            predicate = predicate.replace(context, f'"${name}"')
        for base, head, repo, status in (
            ("main", "dev", "owner/repo", 1),
            ("main", "dev", "fork/repo", 0),
            ("main", "kv-68-topic", "owner/repo", 0),
            ("dev", "kv-68-topic", "owner/repo", 0),
        ):
            with self.subTest(base=base, head=head, repo=repo):
                env = os.environ | {
                    "BASE": base,
                    "HEAD": head,
                    "HEAD_REPO": repo,
                    "REPO": "owner/repo",
                }
                result = subprocess.run(["bash", "-c", f"[[ {predicate} ]]"], env=env, check=False)
                self.assertEqual(result.returncode, status)
