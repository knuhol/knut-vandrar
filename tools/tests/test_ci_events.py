"""Verify which GitHub events can validate a change and enter a deployment job."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml"
INTEGRATION = "knut/kv-47-repository-maintainability-backend-architecture"
REPOSITORY = "owner/project"


def selected_environment(command: str, event_name: str, event: dict) -> str:
    with tempfile.TemporaryDirectory() as tmp:
        event_file, output_file = Path(tmp) / "event.json", Path(tmp) / "output"
        event_file.write_text(json.dumps(event))
        env = os.environ | {
            "GITHUB_EVENT_NAME": event_name,
            "GITHUB_EVENT_PATH": str(event_file),
            "GITHUB_REPOSITORY": REPOSITORY,
            "GITHUB_OUTPUT": str(output_file),
        }
        subprocess.run(["bash", "-euo", "pipefail", "-c", command], env=env, check=True)
        key, value = output_file.read_text().strip().split("=")
        assert key == "environment"
        return value


class CIEvents(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Keep GitHub's "on" key literal rather than treating it as a YAML 1.1 boolean.
        cls.workflow = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)

    def test_validation_jobs_are_available_without_deployment_authority(self):
        self.assertEqual(self.workflow["permissions"], {"contents": "read"})
        self.assertEqual(set(self.workflow["on"]), {"pull_request", "push", "workflow_dispatch"})
        self.assertEqual(set(self.workflow["on"]["pull_request"]), {"branches"})
        self.assertCountEqual(
            self.workflow["on"]["pull_request"]["branches"], ["main", "dev", INTEGRATION]
        )
        self.assertEqual(self.workflow["on"]["push"], {"branches": ["main"]})
        jobs = self.workflow["jobs"]
        checks = {"frontend": "Frontend", "backend": "Backend", "docker": "Docker build and health"}
        self.assertTrue(checks.keys() <= set(jobs["deploy"]["needs"]))
        self.assertEqual(jobs["deployment_result"]["name"], "Deploy to VPS")
        self.assertEqual(jobs["deployment_result"]["needs"], ["release_event", "deploy"])
        self.assertEqual(
            jobs["deployment_result"]["if"],
            "always() && (needs.release_event.result != 'success' || needs.release_event.outputs.environment != 'none')",
        )
        self.assertIn("release_event", jobs["deploy"]["needs"])
        self.assertEqual(
            jobs["deploy"]["environment"]["name"], "${{ needs.release_event.outputs.environment }}"
        )
        self.assertEqual(
            jobs["deploy"]["if"],
            "needs.release_event.outputs.environment == 'development' || needs.release_event.outputs.environment == 'production'",
        )
        classifier = jobs["release_event"]
        self.assertEqual(classifier["permissions"], {"actions": "read"})
        self.assertEqual(
            classifier["outputs"], {"environment": "${{ steps.select.outputs.environment }}"}
        )
        self.assertEqual(classifier["steps"][0]["id"], "select")
        self.assertEqual(classifier["steps"][1]["if"], "steps.select.outputs.environment != 'none'")
        self.assertTrue(all("uses" not in step for step in classifier["steps"]))
        for job, display_name in checks.items():
            self.assertEqual(jobs[job]["name"], display_name)
            self.assertNotIn("if", jobs[job])
            self.assertNotIn("needs", jobs[job])
        for job, settings in jobs.items():
            if job != "deploy":
                with self.subTest(job=job):
                    self.assertNotIn("environment", settings)
                    if job != "release_event":
                        self.assertIn(settings.get("permissions"), (None, {}, {"contents": "read"}))
                    self.assertNotIn("secrets", settings)
                    self.assertNotRegex(str(settings).casefold(), r"\$\{\{[^}]*\bsecrets\b")
        self.assertNotRegex(str(self.workflow.get("env", {})).casefold(), r"\$\{\{[^}]*\bsecrets\b")

    def test_owner_protection_is_required_before_deployment(self):
        guard = self.workflow["jobs"]["release_event"]["steps"][1]["run"]
        owner = {"type": "User", "reviewer": {"id": 123}}
        other = {"type": "User", "reviewer": {"id": 456}}
        with tempfile.TemporaryDirectory() as tmp:
            gh = Path(tmp, "gh")
            gh.write_text("""#!/bin/sh
[ "$*" = "api repos/owner/project/environments/production" ] || exit 2
[ -n "$PROTECTION" ] || exit 1
printf '%s\\n' "$PROTECTION"
""")
            gh.chmod(0o700)
            for name, rules, allowed in (
                ("owner", [{"type": "required_reviewers", "reviewers": [owner]}], True),
                ("missing", [], False),
                ("unavailable", None, False),
                ("other", [{"type": "required_reviewers", "reviewers": [other]}], False),
                ("mixed", [{"type": "required_reviewers", "reviewers": [owner, other]}], False),
                (
                    "team",
                    [{"type": "required_reviewers", "reviewers": [owner | {"type": "Team"}]}],
                    False,
                ),
            ):
                with self.subTest(name=name):
                    metadata = {"name": "production", "protection_rules": rules}
                    env = os.environ | {
                        "PATH": f"{tmp}:{os.environ['PATH']}",
                        "GITHUB_REPOSITORY": REPOSITORY,
                        "TARGET": "production",
                        "GITHUB_REPOSITORY_OWNER_ID": "123",
                        "PROTECTION": json.dumps(metadata) if rules is not None else "",
                    }
                    run = subprocess.run(
                        ["bash", "-euo", "pipefail", "-c", guard],
                        env=env,
                        capture_output=True,
                        check=False,
                    )
                    self.assertEqual(run.returncode == 0, allowed)

    def test_required_status_rejects_failed_preflight_or_skipped_deploy(self):
        report = self.workflow["jobs"]["deployment_result"]["steps"][0]["run"]
        for preflight, deploy, passed in (
            ("success", "success", True),
            ("failure", "skipped", False),
            ("success", "failure", False),
            ("success", "skipped", False),
            ("cancelled", "skipped", False),
        ):
            with self.subTest(preflight=preflight, deploy=deploy):
                run = subprocess.run(
                    ["bash", "-eu", "-c", report],
                    capture_output=True,
                    check=False,
                    env=os.environ | {"PREFLIGHT": preflight, "DEPLOYMENT": deploy},
                )
                self.assertEqual(run.returncode == 0, passed)

    def test_synthetic_events(self):
        # Each row specifies the remote branch, source repo, and expected CI/deploy decisions.
        cases = [
            ("pull_request", INTEGRATION, "codex/kv-47-01", REPOSITORY, True, False),
            ("pull_request", INTEGRATION, "dev", REPOSITORY, True, False),
            ("pull_request", INTEGRATION, "dev", "fork/project", True, False),
            ("pull_request", "dev", INTEGRATION, REPOSITORY, True, False),
            ("pull_request", "main", INTEGRATION, REPOSITORY, True, False),
            ("pull_request", "unrelated", "feature", REPOSITORY, False, False),
            ("pull_request", "main", "dev", REPOSITORY, True, True),
            ("pull_request", "main", "dev", "fork/project", True, False),
            ("pull_request", "main", "Dev", REPOSITORY, True, False),
            ("pull_request", "main", "dev", "Owner/project", True, False),
            ("push", INTEGRATION, "", REPOSITORY, False, False),
            ("push", "dev", "", REPOSITORY, False, False),
            ("push", "main", "", REPOSITORY, True, True),
            ("workflow_dispatch", "main", "", REPOSITORY, True, False),
        ]
        triggers = self.workflow["on"]
        command = self.workflow["jobs"]["release_event"]["steps"][0]["run"]
        for event, branch, head, repo, validate, deploy in cases:
            with self.subTest(event=event, branch=branch, head=head, repo=repo):
                triggered = event == "workflow_dispatch" or branch in triggers[event]["branches"]
                payload = {
                    "repository": {"full_name": REPOSITORY},
                    "ref": f"refs/heads/{branch}",
                    "deleted": False,
                    "pull_request": {
                        "state": "open",
                        "base": {"ref": branch, "repo": {"full_name": REPOSITORY}},
                        "head": {"ref": head, "repo": {"full_name": repo}},
                    },
                }
                self.assertEqual(triggered, validate)
                expected = ("development" if head else "production") if deploy else "none"
                self.assertEqual(selected_environment(command, event, payload), expected)
