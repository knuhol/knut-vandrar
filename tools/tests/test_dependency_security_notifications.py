"""Exercise the shipped workflow with synthetic alerts and in-memory Linear records."""

import os
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/dependency-security.yml"
REPOSITORY = "example/hikes"
OWNER = "https://linear.app/example/profiles/owner"
LABEL_IDS = ["tech", "maintenance", "security"]
AUTHOR = {"author": {"id": "app"}, "botActor": None}
ENV = {
    "GITHUB_REPOSITORY": REPOSITORY,
    "LINEAR_TEAM_ID": "team",
    "LINEAR_TODO_ID": "todo",
    "LINEAR_TECH_INFRA_LABEL_ID": LABEL_IDS[0],
    "LINEAR_MAINTENANCE_LABEL_ID": LABEL_IDS[1],
    "LINEAR_SECURITY_LABEL_ID": LABEL_IDS[2],
    "LINEAR_OWNER_PROFILE_URL": OWNER,
    "LINEAR_CLIENT_ID": "app-client",
    "LINEAR_CLIENT_SECRET": "synthetic",
}


class DependencySecurityNotificationTests(unittest.TestCase):
    def setUp(self):
        workflow = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)
        command = workflow["jobs"]["reconcile"]["steps"][0]["run"]
        source = command.removeprefix("python3 - <<'PY'\n").removesuffix("\nPY\n")
        self.module = {"__name__": "dependency_security_fixture"}
        exec(compile(source, str(WORKFLOW), "exec"), self.module)
        self.issue = None
        self.comments = []
        self.creations = []

    def run_workflow(self, manifests):
        alerts = {}
        for number, manifest in manifests.items():
            alerts[number] = {
                "dependency": {
                    "package": {"ecosystem": "pip", "name": f"fixture-{number}"},
                    "manifest_path": manifest,
                    "version_requirement": "==1.0",
                    "scope": "runtime",
                },
                "security_advisory": {"ghsa_id": "GHSA-test"},
                "security_vulnerability": {
                    "vulnerable_version_range": "<2.0",
                    "first_patched_version": {"identifier": "2.0"},
                },
            }
        with (
            patch.dict(os.environ, ENV, clear=True),
            patch.dict(
                self.module,
                {
                    "dependabot_alerts": lambda _repository: alerts,
                    "post": lambda *_args: {"access_token": "fixture"},
                    "linear": self.linear,
                },
            ),
        ):
            self.module["reconcile"]()

    def linear(self, _token, query, **variables):
        operation = query.split()[1].split("(")[0]
        if operation == "AlertContext":
            return {
                "viewer": {"id": "app", "app": True},
                "workflowState": {"name": "Todo", "team": {"id": "team"}},
                "issueLabels": {
                    "nodes": [
                        {
                            "id": label_id,
                            "name": name,
                            "team": {"id": "team"},
                            "archivedAt": None,
                            "isGroup": False,
                            "parent": None,
                        }
                        for label_id, name in zip(
                            LABEL_IDS, ("Tech/Infra", "Maintenance", "Security"), strict=True
                        )
                    ]
                },
            }
        page = {"hasNextPage": False, "endCursor": None}
        if operation == "AlertHistory":
            issues = []
            if self.issue is not None:
                issues.append(self.issue)

            return {"issues": {"nodes": issues, "pageInfo": page}}
        if operation == "FindingHistory":
            return {"issue": {"comments": {"nodes": self.comments, "pageInfo": page}}}
        if operation == "ConfirmTodo":
            return {"issue": self.issue}
        if operation == "CreateTodo":
            fields = variables["input"]
            self.creations.append(fields)
            self.issue = {
                "id": "issue",
                "state": {"id": fields["stateId"]},
                "labelIds": fields["labelIds"],
                "title": fields["title"],
                "description": fields["description"],
                "archivedAt": None,
                "team": {"id": fields["teamId"]},
                **AUTHOR,
            }

            return {"issueCreate": {"success": True, "issue": self.issue}}
        if operation == "AppendFinding":
            self.assertEqual(variables["input"]["issueId"], "issue")
            self.comments.append({"body": variables["input"]["body"], **AUTHOR})

            return {"commentCreate": {"success": True}}
        self.fail(f"Unexpected Linear operation: {operation}")

    def test_multiple_findings_in_one_execution_mention_only_at_creation(self):
        self.run_workflow({3: "backend/requirements.txt", 10: "backend/pyproject.toml"})
        self.assertEqual(len(self.creations), 1)
        self.assertEqual(len(self.comments), 1)
        self.assertEqual(self.creations[0]["description"].count(OWNER), 1)
        self.assertIn("`backend/requirements.txt`", self.creations[0]["description"])
        body = self.comments[0]["body"]
        self.assertNotIn(OWNER, body)
        self.assertIn(f"Dependabot alert ID: {REPOSITORY}#10", body)
        for detail in ("backend/pyproject.toml", "==1.0", "<2.0", "2.0", "GHSA-test"):
            self.assertIn(f"`{detail}`", body)

    def test_existing_todo_accepts_new_finding_without_mention_and_replay_stays_silent(self):
        self.run_workflow({3: "package-lock.json"})
        alerts = {3: "package-lock.json", 10: "frontend/package-lock.json"}
        self.run_workflow(alerts)
        self.assertEqual(len(self.comments), 1)
        self.assertIn("`frontend/package-lock.json`", self.comments[0]["body"])
        self.assertNotIn(OWNER, self.comments[0]["body"])

        self.run_workflow(alerts)
        self.assertEqual(len(self.creations), 1)
        self.assertEqual(len(self.comments), 1)
        self.assertEqual(self.creations[0]["description"].count(OWNER), 1)
