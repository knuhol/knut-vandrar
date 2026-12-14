"""Exercise the guarded dev reset and exact-revision deployment in disposable Git repositories."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

ROOT = Path(__file__).resolve().parents[2]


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

    def synchronize(self, source, result):
        path = ROOT / ".github/workflows/reset-dev-branch.yml"
        workflow = yaml.load(path.read_text(), Loader=yaml.BaseLoader)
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

    def test_deploy_launcher_rejects_stale_sha_before_checkout_or_compose(self):
        tmp = self.checkout.parent
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        for name, body in (
            ("flock", "exit 0"),
            ("docker", 'printf "%s %s\\n" "$NEXT_PUBLIC_SOURCE_REVISION" "$*" >> "$CALL_LOG"'),
        ):
            stub = bin_dir / name
            stub.write_text(f"#!/bin/sh\n{body}\n")
            stub.chmod(0o700)
        # Stub the configuration boundary; this fixture tests SHA locking and dispatch only.
        (self.checkout / "scripts").mkdir()
        (self.checkout / "scripts/vps-compose.sh").write_bytes(
            (ROOT / "scripts/vps-compose.sh").read_bytes()
        )
        (self.checkout / "scripts/config.py").write_text(
            "import os, subprocess, sys\nassert sys.argv[1:5] == ['run','development','compose','--']\n"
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
        launcher = (ROOT / "scripts/deploy.sh").read_text()

        def deploy(revision):
            return subprocess.run(
                ["bash", "-s", "--", "dev", revision],
                input=launcher,
                check=False,
                text=True,
                capture_output=True,
                env=env,
                cwd=self.checkout,
            )

        stale = deploy(self.first)
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("Deployment is stale", stale.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD"), self.result)
        self.assertFalse(calls.exists())
        current = deploy(self.source)
        self.assertEqual(current.returncode, 0, current.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD"), self.source)
        invocations = calls.read_text().splitlines()
        self.assertEqual(len(invocations), 1)
        self.assertEqual(
            invocations[0],
            f"{self.source} compose --project-name knut-vandrar-dev-beta-001 "
            "-f docker-compose.vps.yml -f docker-compose.vps.dev.yml "
            "up --build --detach --wait --wait-timeout 240 --remove-orphans",
        )
