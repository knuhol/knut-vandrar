"""Verify which GitHub events can validate a change and enter a deployment job."""

import re
import unittest
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml"
INTEGRATION = "knut/kv-47-repository-maintainability-backend-architecture"
REPOSITORY = "owner/project"


def deployment_allowed(condition: str, context: dict[str, str]) -> bool:
    """Evaluate the deploy job's OR of parenthesized groups of equality checks."""

    def value(term: str) -> str:
        if re.fullmatch(r"'[^']*'", term):
            return term[1:-1]
        return context[term]

    alternatives = []
    for group in condition.split("||"):
        match = re.fullmatch(r"\s*\(([^()]*)\)\s*", group)
        if not match:
            raise ValueError(f"Unrecognized deployment condition: {group}")
        comparisons = []
        for comparison in match[1].split("&&"):
            left, right = comparison.strip().split(" == ")
            comparisons.append(value(left).casefold() == value(right).casefold())
        alternatives.append(all(comparisons))
    return any(alternatives)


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
        self.assertEqual(jobs["deploy"]["name"], "Deploy to VPS")
        for job, display_name in checks.items():
            self.assertEqual(jobs[job]["name"], display_name)
            self.assertNotIn("if", jobs[job])
            self.assertNotIn("needs", jobs[job])
        for job, settings in jobs.items():
            if job != "deploy":
                with self.subTest(job=job):
                    self.assertNotIn("environment", settings)
                    self.assertIn(settings.get("permissions"), (None, {}, {"contents": "read"}))
                    self.assertNotIn("secrets", settings)
                    self.assertNotRegex(str(settings).casefold(), r"\$\{\{[^}]*\bsecrets\b")
        self.assertNotRegex(str(self.workflow.get("env", {})).casefold(), r"\$\{\{[^}]*\bsecrets\b")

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
            ("push", INTEGRATION, "", REPOSITORY, False, False),
            ("push", "dev", "", REPOSITORY, False, False),
            ("push", "main", "", REPOSITORY, True, True),
            ("workflow_dispatch", "main", "", REPOSITORY, True, False),
        ]
        triggers = self.workflow["on"]
        condition = self.workflow["jobs"]["deploy"]["if"]
        for event, branch, head, repo, validate, deploy in cases:
            with self.subTest(event=event, branch=branch, head=head, repo=repo):
                triggered = event == "workflow_dispatch" or branch in triggers[event]["branches"]
                context = {
                    "github.event_name": event,
                    "github.repository": REPOSITORY,
                    "github.ref": "refs/pull/1/merge" if head else f"refs/heads/{branch}",
                    "github.event.pull_request.base.ref": branch if head else "",
                    "github.event.pull_request.head.ref": head,
                    "github.event.pull_request.head.repo.full_name": repo if head else "",
                }
                self.assertEqual(triggered, validate)
                self.assertEqual(triggered and deployment_allowed(condition, context), deploy)
