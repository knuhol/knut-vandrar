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

    def reporter_runs(self, base_ref, preflight, environment):
        condition = self.workflow["jobs"]["deployment_result"]["if"]
        self.assertTrue(condition.startswith("always() && "))
        # These string comparisons and Boolean operators use Bash's [[ ]] syntax
        # as well. Bind synthetic context values and match Actions' case folding.
        predicate = (
            condition.removeprefix("always() && ")
            .replace("github.base_ref", '"$BASE_REF"')
            .replace("needs.release_event.result", '"$PREFLIGHT"')
            .replace("needs.release_event.outputs.environment", '"$TARGET"')
        )
        run = subprocess.run(
            ["bash", "-eu", "-c", f"shopt -s nocasematch\n[[ {predicate} ]]"],
            env=os.environ | {"BASE_REF": base_ref, "PREFLIGHT": preflight, "TARGET": environment},
            check=False,
        )
        self.assertIn(run.returncode, (0, 1))

        return run.returncode == 0

    def report_succeeds(self, preflight, deployment):
        command = self.workflow["jobs"]["deployment_result"]["steps"][0]["run"]
        run = subprocess.run(
            ["bash", "-eu", "-c", command],
            env=os.environ | {"PREFLIGHT": preflight, "DEPLOYMENT": deployment},
            capture_output=True,
            check=False,
        )

        return run.returncode == 0

    def test_validation_jobs_are_available_without_deployment_authority(self):
        self.assertEqual(self.workflow["permissions"], {"contents": "read"})
        self.assertEqual(set(self.workflow["on"]), {"pull_request", "push", "workflow_dispatch"})
        self.assertEqual(set(self.workflow["on"]["pull_request"]), {"branches", "types"})
        self.assertCountEqual(
            self.workflow["on"]["pull_request"]["types"],
            ["opened", "synchronize", "reopened", "edited"],
        )
        self.assertCountEqual(
            self.workflow["on"]["pull_request"]["branches"], ["main", "dev", INTEGRATION]
        )
        self.assertEqual(self.workflow["on"]["push"], {"branches": ["main"]})
        jobs = self.workflow["jobs"]
        checks = {
            "frontend": "Frontend",
            "backend": "Backend",
            "docker": "Docker build and health",
            "visual": "Production visual comparison",
        }
        self.assertTrue(checks.keys() <= set(jobs["deploy"]["needs"]))
        self.assertEqual(jobs["deployment_result"]["name"], "Deploy to VPS")
        self.assertEqual(jobs["deployment_result"]["needs"], ["release_event", "deploy"])
        self.assertEqual(
            jobs["deployment_result"]["if"],
            "always() && (needs.release_event.result != 'success' || "
            "needs.release_event.outputs.environment != 'none' || github.base_ref == 'main')",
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
                    protection = ""
                    if rules is not None:
                        protection = json.dumps({"name": "production", "protection_rules": rules})

                    env = os.environ | {
                        "PATH": f"{tmp}:{os.environ['PATH']}",
                        "GITHUB_REPOSITORY": REPOSITORY,
                        "TARGET": "production",
                        "GITHUB_REPOSITORY_OWNER_ID": "123",
                        "PROTECTION": protection,
                    }
                    run = subprocess.run(
                        ["bash", "-euo", "pipefail", "-c", guard],
                        env=env,
                        capture_output=True,
                        check=False,
                    )
                    self.assertEqual(run.returncode == 0, allowed)

    def test_required_status_rejects_failed_preflight_or_skipped_deploy(self):
        for preflight, deploy, passed in (
            ("success", "success", True),
            ("failure", "skipped", False),
            ("success", "failure", False),
            ("success", "skipped", False),
            ("cancelled", "skipped", False),
        ):
            with self.subTest(preflight=preflight, deploy=deploy):
                self.assertTrue(self.reporter_runs("", preflight, "production"))
                self.assertEqual(self.report_succeeds(preflight, deploy), passed)

        self.assertTrue(self.reporter_runs("", "failure", "none"))

    def test_same_revision_retargeted_to_main_requires_fresh_deployment(self):
        trigger = self.workflow["on"]["pull_request"]
        classify = self.workflow["jobs"]["release_event"]["steps"][0]["run"]
        for old_base, head, repo, expected_environment in (
            ("dev", "feature", REPOSITORY, "none"),
            (INTEGRATION, "dev", "fork/project", "none"),
            (INTEGRATION, "Dev", REPOSITORY, "none"),
            (INTEGRATION, "dev", REPOSITORY, "development"),
        ):
            with self.subTest(old_base=old_base, head=head, repo=repo):
                source = {"ref": head, "repo": {"full_name": repo}, "sha": "a" * 40}
                for action, base in (("opened", old_base), ("edited", "main")):
                    payload = {
                        "repository": {"full_name": REPOSITORY},
                        "action": action,
                        "pull_request": {
                            "state": "open",
                            "base": {"ref": base, "repo": {"full_name": REPOSITORY}},
                            "head": source,
                        },
                    }
                    if action == "edited":
                        payload["changes"] = {"base": {"ref": {"from": old_base}}}

                    self.assertIn(action, trigger["types"])
                    self.assertIn(base, trigger["branches"])
                    environment = selected_environment(classify, "pull_request", payload)
                    if base == "main":
                        self.assertEqual(environment, expected_environment)
                    else:
                        self.assertEqual(environment, "none")

                    self.assertEqual(
                        self.reporter_runs(base, "success", environment), base == "main"
                    )
                # The new main check must fail if there is no successful protected deployment,
                # including when the source qualifies but fresh owner approval has not been given.
                self.assertFalse(self.report_succeeds("success", "skipped"))

    def test_synthetic_events(self):
        # Expected outcomes are CI selection, protected deployment, and its required status.
        cases = [
            ("pull_request", INTEGRATION, "codex/kv-47-01", REPOSITORY, True, "none", "skipped"),
            ("pull_request", INTEGRATION, "dev", REPOSITORY, True, "none", "skipped"),
            ("pull_request", INTEGRATION, "dev", "fork/project", True, "none", "skipped"),
            ("pull_request", "dev", INTEGRATION, REPOSITORY, True, "none", "skipped"),
            ("pull_request", "main", INTEGRATION, REPOSITORY, True, "none", "failure"),
            ("pull_request", "main", "feature", REPOSITORY, True, "none", "failure"),
            ("pull_request", "unrelated", "feature", REPOSITORY, False, "none", "skipped"),
            ("pull_request", "main", "dev", REPOSITORY, True, "development", "success"),
            ("pull_request", "main", "dev", "fork/project", True, "none", "failure"),
            ("pull_request", "main", "Dev", REPOSITORY, True, "none", "failure"),
            ("pull_request", "main", "dev", "Owner/project", True, "none", "failure"),
            ("push", INTEGRATION, "", REPOSITORY, False, "none", "skipped"),
            ("push", "dev", "", REPOSITORY, False, "none", "skipped"),
            ("push", "main", "", REPOSITORY, True, "production", "success"),
            ("workflow_dispatch", "main", "", REPOSITORY, True, "none", "skipped"),
        ]
        triggers = self.workflow["on"]
        command = self.workflow["jobs"]["release_event"]["steps"][0]["run"]
        for event, branch, head, repo, validate, expected_environment, required_status in cases:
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
                environment = selected_environment(command, event, payload)
                self.assertEqual(environment, expected_environment)

                if event == "pull_request":
                    base_ref = branch
                else:
                    base_ref = ""
                if self.reporter_runs(base_ref, "success", environment):
                    if environment != "none":
                        deployment = "success"
                    else:
                        deployment = "skipped"

                    passed = self.report_succeeds("success", deployment)
                    if passed:
                        self.assertEqual(required_status, "success")
                    else:
                        self.assertEqual(required_status, "failure")
                else:
                    self.assertEqual(required_status, "skipped")
