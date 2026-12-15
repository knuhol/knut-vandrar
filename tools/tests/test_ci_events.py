"""Check when CI runs a visual comparison and which events and results can deploy."""

import contextlib
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml
from tools.visual_acceptance import runtime_changed

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml"


class CIEvents(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)

    def test_only_runtime_inputs_select_the_paired_visual_comparison(self):
        steps = self.workflow["jobs"]["visual"]["steps"]
        command = next(step["run"] for step in steps if "CANDIDATE" in step.get("run", ""))
        cases = (
            (
                (
                    "AGENTS.md",
                    "frontend/AGENTS.md",
                    "frontend/README.md",
                    "frontend/src/app/admin/AGENTS.md",
                    "backend/src/example/README.md",
                    "maps/TOPOGRAPHY.md",
                    "docs/guide.md",
                ),
                "test-browser",
            ),
            (("tools/tests/visual/capture.mjs",), "test-browser"),
            (("frontend/tests/sample.ts", "backend/tests/test_sample.py"), "test-browser"),
            (("frontend/package-lock.json",), "check-visual"),
            (("frontend/Dockerfile",), "check-visual"),
            (("frontend/scripts/build.mjs",), "check-visual"),
            (("backend/requirements.txt",), "check-visual"),
            (("backend/Dockerfile",), "check-visual"),
            (("backend/alembic.ini",), "check-visual"),
            ((".dockerignore",), "check-visual"),
            (
                ("frontend/src/app/admin/layout.tsx", "frontend/src/app/admin/AGENTS.md"),
                "check-visual",
            ),
            (("frontend/public/fonts/type.woff2",), "check-visual"),
            (("frontend/public/field-guide.md",), "check-visual"),
            (("backend/src/example/main.py",), "check-visual"),
            (("maps/config.json",), "check-visual"),
            (("package-lock.json",), "check-visual"),
        )
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)

            def git(*args):
                return subprocess.check_output(
                    ["git", "-c", "user.name=CI", "-c", "user.email=ci@example.test", *args],
                    cwd=root,
                    text=True,
                ).strip()

            git("init", "-q")
            git("commit", "-qm", "base", "--allow-empty")
            make = root / "make"
            make.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
            make.chmod(0o700)
            for paths, target in cases:
                with self.subTest(paths=paths):
                    base = git("rev-parse", "HEAD")
                    for name in paths:
                        file = root / name
                        file.parent.mkdir(parents=True, exist_ok=True)
                        file.write_text(base)
                    git("add", "--", *paths)
                    git("commit", "-qm", target)
                    result = subprocess.check_output(
                        ["bash", "-euo", "pipefail", "-c", command],
                        cwd=root,
                        env=os.environ | {"BASE": base, "PATH": f"{tmp}:{os.environ['PATH']}"},
                        text=True,
                    )
                    self.assertEqual(result.splitlines()[-1], target)
                    with contextlib.chdir(root):
                        self.assertEqual(runtime_changed(base, "HEAD"), target == "check-visual")

    def test_only_same_repository_promotions_and_main_pushes_deploy(self):
        job = self.workflow["jobs"]["deploy"]
        self.assertCountEqual(
            job["needs"], ["frontend", "backend", "docker", "visual", "visual_release"]
        )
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
