"""Exercise the guarded dev reset and exact-revision deployment in disposable Git repositories."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

ROOT = Path(__file__).resolve().parents[2]
RESET_WORKFLOW = ROOT / ".github/workflows/reset-dev-branch.yml"


class PromotionTrigger(unittest.TestCase):
    def setUp(self):
        workflow = yaml.load(RESET_WORKFLOW.read_text(), Loader=yaml.BaseLoader)
        self.assertEqual(workflow["on"], {"push": {"branches": ["main"]}, "workflow_call": ""})
        job = workflow["jobs"]["reset-dev"]
        self.assertEqual(job["environment"], "dev-sync")
        lookup, *sync = job["steps"]
        self.assertTrue(all(step["if"] == "steps.promotion.outputs.result != ''" for step in sync))
        self.lookup = lookup["run"]
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        gh = self.root / "gh"
        gh.write_text(
            """#!/bin/sh
set -eu
[ "$*" = "pr list --repo owner/repo --base main --head dev --state merged --json headRefOid,headRepository,mergedAt,mergeCommit" ]
if [ "$DELAY" = yes ] && [ ! -f "$GITHUB_OUTPUT.polled" ]; then
    touch "$GITHUB_OUTPUT.polled"
    printf '[]\\n'
else
    printf '%s\\n' "$PROMOTIONS"
fi
"""
        )
        gh.chmod(0o700)
        sleep = self.root / "sleep"
        sleep.write_text("#!/bin/sh\nexit 0\n")
        sleep.chmod(0o700)

    def selected_promotion(self, branch, revision, promotions, delay="no"):
        output = self.root / "output"
        output.write_text("")
        env = os.environ | {
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "GITHUB_REPOSITORY": "owner/repo",
            "GITHUB_REF": f"refs/heads/{branch}",
            "GITHUB_SHA": revision,
            "GITHUB_OUTPUT": str(output),
            "PROMOTIONS": json.dumps(promotions),
            "DELAY": delay,
        }
        subprocess.run(["bash", "-euo", "pipefail", "-c", self.lookup], env=env, check=True)

        return output.read_text()

    def test_main_push_matches_the_merged_revision_and_retries_the_lookup(self):
        merged = {
            "headRefOid": "reviewed-dev",
            "headRepository": {"nameWithOwner": "owner/repo"},
            "mergedAt": "2026-12-14T18:02:19Z",
            "mergeCommit": {"oid": "released-main"},
        }
        later = merged | {
            "headRefOid": "newer-dev",
            "mergedAt": "2026-12-14T18:05:00Z",
            "mergeCommit": {"oid": "newer-main"},
        }
        fork = merged | {"headRepository": {"nameWithOwner": "fork/repo"}}
        self.assertEqual(
            self.selected_promotion("main", "released-main", [later, merged], delay="yes"),
            "source=reviewed-dev\nresult=released-main\n",
        )
        self.assertEqual(self.selected_promotion("main", "released-main", [later, fork]), "")
        self.assertEqual(
            self.selected_promotion("dev", "dev-tip", [merged, later]),
            "source=newer-dev\nresult=newer-main\n",
        )


class ReleaseGit(unittest.TestCase):
    def git(self, *args):
        return subprocess.check_output(
            ["git", *args], cwd=self.checkout, text=True, stderr=subprocess.PIPE
        ).strip()

    def commit(self, file, value, message):
        (self.checkout / file).write_text(value)
        self.git("add", file)
        self.git("commit", "-m", message)

        return self.git("rev-parse", "HEAD")

    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.checkout = tmp / "local"
        self.checkout.mkdir()
        self.remote = str(tmp / "upstream.git")
        self.enterContext(
            patch.dict(os.environ, {"GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull})
        )
        self.git("init", "--initial-branch=main")
        self.git("init", "--bare", self.remote)
        self.git("remote", "add", "origin", self.remote)
        self.git("config", "user.name", "Author")
        self.git("config", "user.email", "author@example.invalid")
        self.commit("notes", "base", "base")
        self.git("checkout", "-b", "dev")
        self.first = self.commit("feature", "one", "feature one")
        self.source = self.commit("feature", "two", "feature two")
        self.git("checkout", "main")
        self.git("config", "user.name", "Owner")
        self.git("cherry-pick", self.first, self.source)
        self.result = self.git("rev-parse", "HEAD")
        self.assertNotEqual(self.source, self.result)
        self.git("push", "origin", "dev", "main")

    def tip(self, branch):
        return self.git("--git-dir", self.remote, "rev-parse", "refs/heads/" + branch)

    def test_release_requires_matching_source_and_complete_checks(self):
        path = ROOT / ".github/workflows/ci.yml"
        workflow = yaml.load(path.read_text(), Loader=yaml.BaseLoader)
        verify = workflow["jobs"]["release"]["steps"][-1]["run"]
        # Serve GitHub's PR and tree responses from the disposable repository.
        github = """gh() {
    case "$1" in
        pr) echo "$PULLS" ;;
        api) git rev-parse "${2##*/}^{tree}" ;;
        *) return 1 ;;
    esac
}
"""
        output = self.checkout / "output"
        base = self.git("rev-parse", "main^")
        feature = ["Frontend", "Backend", "Docker build and health"]
        for event, branch, source, checks, expected in (
            ("pull_request", "topic", self.source, feature, "reuse"),
            ("pull_request", "topic", self.source, feature[:-1], "full"),
            ("pull_request", "topic", self.first, feature, "block"),
            ("push", "dev", self.source, ["Deploy to VPS"], "reuse"),
            ("push", "dev", self.source, feature, "block"),
        ):
            with self.subTest(event=event, source=source, checks=checks):
                pr = {
                    "mergeCommit": {"oid": self.result},
                    "mergedBy": {"login": "owner"},
                    "baseRefOid": base,
                    "headRefOid": source,
                    "headRefName": branch,
                    "headRepository": {"nameWithOwner": "owner/repo"},
                    "statusCheckRollup": [
                        {"name": name, "workflowName": "CI", "conclusion": "SUCCESS"}
                        for name in checks
                    ],
                }
                output.write_text("")
                env = os.environ | {
                    "GITHUB_EVENT_NAME": event,
                    "GITHUB_REPOSITORY": "owner/repo",
                    "GITHUB_REPOSITORY_OWNER": "owner",
                    "GITHUB_SHA": self.result,
                    "GITHUB_OUTPUT": str(output),
                    "REVISION": self.result,
                    "BASE": base,
                    "PULLS": json.dumps([pr]),
                }
                result = subprocess.run(
                    ["bash", "-euo", "pipefail", "-c", github + verify],
                    cwd=self.checkout,
                    env=env,
                    capture_output=True,
                )
                self.assertEqual(result.returncode == 0, expected != "block", result.stderr)
                reuse = "reuse=true" in output.read_text().splitlines()
                self.assertEqual(reuse, expected == "reuse")

    def synchronize(self, source, result):
        workflow = yaml.load(RESET_WORKFLOW.read_text(), Loader=yaml.BaseLoader)
        command = workflow["jobs"]["reset-dev"]["steps"][-1]["run"]

        return subprocess.run(
            ["bash", "-euo", "pipefail", "-c", command],
            env=os.environ | {"SOURCE": source, "RESULT": result},
            cwd=self.checkout,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_two_resets_keep_only_unreleased_work(self):
        for value in ("three", "four"):
            with self.subTest(value=value):
                self.git("checkout", "-B", "dev", self.tip("dev"))
                self.commit("feature", value, f"release {value}")
                self.git("push", "origin", "dev")
                sync = self.synchronize(self.source, self.result)
                self.assertEqual(sync.returncode, 0, sync.stderr)
                self.assertEqual(self.tip("main"), self.result)
                self.assertEqual(
                    self.git("log", "--format=%s", "origin/main..origin/dev"), f"release {value}"
                )
                self.source = self.tip("dev")
                self.assertEqual(self.git("show", f"{self.source}:feature"), value)
                self.git("checkout", "main")
                self.git("-c", "user.name=Promoter", "cherry-pick", self.source)
                self.git("push", "origin", "main")
                self.result = self.tip("main")
                self.assertNotEqual(self.result, self.source)
                sync = self.synchronize(self.source, self.result)
                self.assertEqual(sync.returncode, 0, sync.stderr)
                self.assertEqual(self.tip("dev"), self.tip("main"))

    def test_lease_keeps_work_pushed_during_reset(self):
        self.git("checkout", "dev")
        concurrent = self.commit("feature", "concurrent", "new work during reset")
        hook = self.checkout / ".git/hooks/pre-push"
        hook.write_text(
            f"#!/bin/sh\nmv '{hook}' '{hook}.used'\n"
            f"git push --no-verify origin '{concurrent}:refs/heads/dev'\n"
        )
        hook.chmod(0o700)
        sync = self.synchronize(self.source, self.result)
        self.assertEqual(sync.returncode, 0, sync.stderr)
        self.assertIn("remote rejected", sync.stderr)
        self.assertEqual(self.git("show", f"{self.tip('dev')}:feature"), "concurrent")
        self.assertEqual(self.tip("main"), self.result)

    def test_genuine_conflict_preserves_both_tips(self):
        main = self.commit("feature", "hotfix", "main hotfix")
        self.git("push", "origin", "main")
        self.git("checkout", "dev")
        dev = self.commit("feature", "different", "new development work")
        self.git("push", "origin", "dev")
        sync = self.synchronize(self.source, self.result)
        self.assertNotEqual(sync.returncode, 0)
        self.assertEqual((self.tip("main"), self.tip("dev")), (main, dev))

    def test_already_synchronized_dev_does_not_need_the_old_source(self):
        self.git("push", "origin", f"--force-with-lease=dev:{self.source}", f"{self.result}:dev")
        sync = self.synchronize("1" * 40, self.result)
        self.assertEqual(sync.returncode, 0, sync.stderr)
        self.assertEqual(self.tip("dev"), self.tip("main"))

    def test_deploy_launcher_checks_revision_and_translation_worker(self):
        tmp = self.checkout.parent
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        for name, body in (
            ("flock", 'test "$SCENARIO" != locked'),
            ("sleep", "exit 0"),
            (
                "sudo",
                """set -eu
test "$1" = -n && test "$2" = /usr/local/sbin/knut-vandrar-deployment-maintenance
case "$3" in
  begin)
    test "$SCENARIO" != planned && test ! -e "$CALL_LOG.hold" || exit 1
    printf "%s" "$4" > "$CALL_LOG.hold"
    ;;
  finish)
    test "$(cat "$CALL_LOG.hold")" = "$4"
    rm "$CALL_LOG.hold"
    ;;
  *) exit 2 ;;
esac
""",
            ),
            (
                "curl",
                """test -f "$CALL_LOG.hold" || exit 1
printf 'HTTP/2 503\r\n'
case "$SCENARIO" in
  client-fallback) printf 'Content-Type: text/plain\r\n' ;;
  *) printf 'Content-Type: text/html; charset=utf-8\r\n' ;;
esac
if [ "$SCENARIO" != activation ]; then
  printf 'X-Knut-Deployment: active\r\n'
fi
""",
            ),
            (
                "docker",
                """printf "%s %s\n" "$NEXT_PUBLIC_SOURCE_REVISION" "$*" >> "$CALL_LOG"
case " $* " in
  *" build "*) test "$SCENARIO" != build ;;
  *" up --no-build "*)
    test -f "$CALL_LOG.hold" || exit 1
    case "$SCENARIO" in
      unhealthy) exit 1 ;;
      cancelled) kill -TERM "$PPID" ;;
    esac
    ;;
  *" exec "*) test -f "$CALL_LOG.worker-ready" ;;
esac
""",
            ),
        ):
            stub = bin_dir / name
            stub.write_text(f"#!/bin/sh\n{body}\n")
            stub.chmod(0o700)
        # Keep the real Compose selector and stub decryption and Docker.
        (self.checkout / "scripts").mkdir()
        (self.checkout / "scripts/vps-compose.sh").write_bytes(
            (ROOT / "scripts/vps-compose.sh").read_bytes()
        )
        (self.checkout / "scripts/config.py").write_text(
            "import os, subprocess, sys\n"
            "assert sys.argv[1:5] == ['run', os.environ['TARGET'], 'compose', '--']\n"
            "assert 'COMPOSE_PROFILES' not in os.environ\n"
            "os.environ['NEXT_PUBLIC_SOURCE_REVISION']=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()\n"
            "os.execvp(sys.argv[5],sys.argv[5:])\n"
        )
        for version in (".nvmrc", ".python-version"):
            (self.checkout / version).write_text((ROOT / version).read_text())
        calls = tmp / "calls"
        env = os.environ | {
            "PATH": f"{bin_dir}:{os.environ['PATH']}",
            "DEPLOY_CONFIG_DIR": str(tmp),
            "XDG_STATE_HOME": str(tmp / "state"),
            "CALL_LOG": str(calls),
        }
        env.pop("COMPOSE_PROFILES", None)
        launcher = (ROOT / "scripts/deploy.sh").read_text()

        def deploy(environment, target, revision, scenario="success"):
            return subprocess.run(
                ["bash", "-s", "--", environment, revision],
                input=launcher,
                check=False,
                text=True,
                capture_output=True,
                env=env | {"TARGET": target, "SCENARIO": scenario},
                cwd=self.checkout,
            )

        stale = deploy("dev", "development", self.first)
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("Deployment is stale", stale.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD"), self.result)
        self.assertFalse(calls.exists())
        ready = tmp / "calls.worker-ready"
        hold = tmp / "calls.hold"
        for environment, target, project, revision in (
            ("dev", "development", "knut-vandrar-dev-beta-001", self.source),
            ("prod", "production", "knut-vandrar-prod", self.result),
        ):
            with self.subTest(environment=environment):
                failed = deploy(environment, target, revision)
                self.assertNotEqual(failed.returncode, 0)
                self.assertIn("requires a running translation-worker", failed.stderr)
                self.assertNotIn("Deployed", failed.stdout)
                self.assertEqual(hold.exists(), environment == "prod")
                hold.unlink(missing_ok=True)

                calls.write_text("")
                ready.touch()
                current = deploy(environment, target, revision)
                ready.unlink()
                self.assertEqual(current.returncode, 0, current.stderr)
                self.assertIn(f"Deployed {environment} at {revision}", current.stdout)
                self.assertFalse(hold.exists())
                self.assertEqual(self.git("rev-parse", "HEAD"), revision)

                prefix = (
                    f"{revision} compose --profile translations --project-name {project} "
                    f"-f docker-compose.vps.yml -f docker-compose.vps.{environment}.yml "
                )
                expected_rollout = [
                    prefix + "up --build --detach --wait --wait-timeout 240 --remove-orphans"
                ]
                if environment == "prod":
                    expected_rollout = [
                        prefix + "build",
                        prefix
                        + "up --no-build --detach --wait --wait-timeout 240 --remove-orphans",
                    ]
                self.assertEqual(
                    calls.read_text().splitlines(),
                    [
                        *expected_rollout,
                        prefix + 'exec -T translation-worker sh -c test -n "$OPENAI_API_KEY"',
                    ],
                )

        restore = tmp / "state" / "knut-vandrar" / "prod.restore"
        cases = {
            "locked": (False, False),
            "restore": (False, False),
            "build": (False, False),
            "planned": (False, False),
            "retained": (True, False),
            "activation": (True, False),
            "client-fallback": (True, False),
            "unhealthy": (True, True),
            "cancelled": (True, True),
        }
        ready.touch()
        for scenario, (kept_hold, attempted_replacement) in cases.items():
            with self.subTest(scenario=scenario):
                calls.write_text("")
                if scenario == "restore":
                    restore.touch()
                if scenario == "retained":
                    hold.write_text("existing hold")
                failed = deploy("prod", "production", self.result, scenario)
                self.assertNotEqual(failed.returncode, 0)
                self.assertEqual(hold.exists(), kept_hold)
                self.assertEqual("up --no-build" in calls.read_text(), attempted_replacement)
                if scenario == "retained":
                    self.assertEqual(hold.read_text(), "existing hold")
                if scenario == "restore":
                    self.assertTrue(restore.is_file())
                hold.unlink(missing_ok=True)
                restore.unlink(missing_ok=True)
