"""Check which events and results can deploy."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml"


class CIEvents(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)

    def test_only_same_repository_promotions_and_main_pushes_deploy(self):
        job = self.workflow["jobs"]["release"]
        self.assertEqual(self.workflow["on"]["push"]["branches"], ["main"])
        self.assertCountEqual(self.workflow["on"]["pull_request"]["branches"], ["main", "dev"])
        predicate = job["if"]
        for context, name in (
            ("github.event.pull_request.head.repo.full_name", "HEAD_REPO"),
            ("github.event_name", "EVENT"),
            ("github.base_ref", "BASE"),
            ("github.head_ref", "HEAD"),
            ("github.repository", "REPO"),
            ("github.ref", "REF"),
        ):
            predicate = predicate.replace(context, f'"${name}"')
        for event, ref, base, head, repo, deploy in (
            ("push", "refs/heads/main", "", "", "", True),
            ("push", "refs/heads/dev", "", "", "", False),
            ("workflow_dispatch", "refs/heads/main", "", "", "", False),
            ("pull_request", "", "main", "dev", "owner/repo", True),
            ("pull_request", "", "main", "dev", "fork/repo", False),
            ("pull_request", "", "main", "topic", "owner/repo", False),
            ("pull_request", "", "dev", "topic", "owner/repo", False),
        ):
            with self.subTest(event=event, ref=ref, base=base, head=head, repo=repo):
                env = os.environ | {
                    "EVENT": event,
                    "REF": ref,
                    "BASE": base,
                    "HEAD": head,
                    "HEAD_REPO": repo,
                    "REPO": "owner/repo",
                }
                # The comparisons and Boolean operators use Bash's [[ ]] syntax as well.
                command = f"[[ {' '.join(predicate.splitlines())} ]]"
                outcome = subprocess.run(["bash", "-c", command], env=env, check=False)
                self.assertEqual(outcome.returncode, int(not deploy))

    def test_deployment_requires_release_and_reuse_or_all_three_checks(self):
        jobs = self.workflow["jobs"]
        checks = ["frontend", "backend", "docker"]
        self.assertCountEqual(jobs["deploy"]["needs"], ["release", *checks])
        predicate = " ".join(jobs["deploy"]["if"].split()).replace("!cancelled()", "1 == 1")
        for job in ["release", *checks]:
            predicate = predicate.replace(f"needs.{job}.result", f'"${job}"')
        predicate = predicate.replace("needs.release.outputs.reuse", '"$reuse"')
        for reuse, result, allowed in (
            ("true", "skipped", True),
            ("", "success", True),
            ("", "skipped", False),
            ("", "failure", False),
            ("", "cancelled", False),
        ):
            for check in checks:
                env = dict.fromkeys(checks, "success") | {check: result, "reuse": reuse}
                for release in ("success", "failure", "skipped"):
                    outcome = subprocess.run(
                        ["bash", "-c", f"[[ {predicate} ]]"],
                        env=os.environ | env | {"release": release},
                    )
                    self.assertEqual(outcome.returncode == 0, allowed and release == "success")

    def test_main_requires_successful_development_deployment(self):
        result = self.workflow["jobs"]["deployment_result"]
        self.assertEqual(result["name"], "Deploy to VPS")
        self.assertEqual(result["needs"], "deploy")
        self.assertEqual(
            result["if"], "always() && (github.base_ref == 'main' || github.event_name == 'push')"
        )
        for conclusion in ("success", "failure", "skipped", "cancelled"):
            with self.subTest(conclusion=conclusion):
                outcome = subprocess.run(
                    ["bash", "-c", result["steps"][0]["run"]],
                    env=os.environ | {"DEPLOYMENT": conclusion},
                    check=False,
                )
                self.assertEqual(outcome.returncode, int(conclusion != "success"))

    def test_promotion_must_still_be_open_at_the_selected_revision(self):
        step = self.workflow["jobs"]["deploy"]["steps"][1]
        with tempfile.TemporaryDirectory() as tmp:
            gh = Path(tmp, "gh")
            gh.write_text("#!/bin/sh\nprintf '%s\\n' \"$PR\"\n")
            gh.chmod(0o700)
            head = {"ref": "dev", "sha": "reviewed", "repo": {"full_name": "owner/repo"}}
            promotion = {"state": "open", "base": {"ref": "main"}, "head": head}
            cases = [
                promotion,
                promotion | {"state": "closed"},
                promotion | {"base": {"ref": "dev"}},
                promotion | {"head": head | {"sha": "advanced"}},
            ]
            env = os.environ | {
                "PATH": f"{tmp}:{os.environ['PATH']}",
                "DEPLOY_SHA": "reviewed",
                "GITHUB_REPOSITORY": "owner/repo",
                "PR_NUMBER": "7",
            }
            for payload in cases:
                with self.subTest(payload=payload):
                    result = subprocess.run(
                        ["bash", "-euo", "pipefail", "-c", step["run"]],
                        env=env | {"PR": json.dumps(payload)},
                        check=False,
                    )
                    self.assertEqual(result.returncode, int(payload != promotion))
