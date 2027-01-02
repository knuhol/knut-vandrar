import fcntl
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REVISION = "1" * 40

FIXTURE = """#!/usr/bin/env python3
import fcntl
import os
import signal
import sys
from pathlib import Path

command = Path(sys.argv[0]).name
args = sys.argv[1:]
scenario = os.environ["DEPLOY_SCENARIO"]
with Path("events").open("a") as log:
    print(command, *args[:3], file=log)
if command == "git" and "rev-parse" in args:
    print("1" * 40)
elif command == "flock":
    fcntl.flock(int(args[-1]), fcntl.LOCK_EX | fcntl.LOCK_NB)
elif command == "sudo":
    operation = args[2]
    hold = Path("deployment-hold")
    if operation == "begin":
        if hold.exists() or scenario == "planned":
            sys.exit(1)
        hold.write_text(args[3])
    else:
        assert hold.read_text() == args[3]
        hold.unlink()
elif command == "curl":
    if scenario == "activation":
        print("HTTP/2 503")
    else:
        print("HTTP/2 503\\r\\nX-Knut-Deployment: active\\r\\n")
elif command == "compose":
    if scenario == "cancelled" and args[0] == "up":
        os.kill(os.getppid(), signal.SIGTERM)
    if (scenario == "build" and args[0] == "build" or
        scenario == "unhealthy" and args[0] == "up" or
        scenario == "worker" and args[0] == "exec"):
        sys.exit(1)
"""


class DeploymentTest(unittest.TestCase):
    def run_deployment(self, scenario, environment="prod"):
        with tempfile.TemporaryDirectory() as directory:
            fixture = Path(directory)
            scripts = fixture / "scripts"
            scripts.mkdir()
            shutil.copyfile(ROOT / "scripts/deploy.sh", scripts / "deploy.sh")
            (scripts / "vps-compose.sh").write_text("select_vps_compose() { compose=(compose); }\n")
            commands = fixture / "bin"
            commands.mkdir()
            launcher = commands / "fixture"
            launcher.write_text(FIXTURE)
            launcher.chmod(0o755)
            for command in ("git", "flock", "sudo", "compose", "curl", "sleep"):
                (commands / command).symlink_to(launcher)

            state = fixture / "state" / "knut-vandrar"
            state.mkdir(parents=True)
            if scenario == "restore":
                (state / "prod.restore").touch()
            if scenario == "retained":
                (fixture / "deployment-hold").write_text("older run")
            env = {
                **os.environ,
                "PATH": f"{commands}:{os.environ['PATH']}",
                "DEPLOY_SCENARIO": scenario,
                "XDG_STATE_HOME": str(state.parent),
            }
            if scenario == "locked":
                with (state / "prod.lock").open("w") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    result = self.invoke(fixture, env, environment)
            else:
                result = self.invoke(fixture, env, environment)
            events = (fixture / "events").read_text().splitlines()
            hold = (fixture / "deployment-hold").exists()

            return result, events, hold

    @staticmethod
    def invoke(fixture, env, environment):
        return subprocess.run(
            ["bash", "scripts/deploy.sh", environment, REVISION],
            cwd=fixture,
            env=env,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )

    def test_build_activation_readiness_and_release_order(self):
        result, events, hold = self.run_deployment("success")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(hold)
        rollout = [line for line in events if line.startswith(("compose ", "sudo ", "curl "))]
        self.assertEqual(len(rollout), 6)
        helper = "/usr/local/sbin/knut-vandrar-deployment-maintenance"
        self.assertEqual(rollout[0], "compose build")
        self.assertEqual(rollout[1], f"sudo -n {helper} begin")
        self.assertTrue(rollout[2].startswith("curl "))
        self.assertEqual(rollout[3], "compose up --no-build --detach")
        self.assertEqual(rollout[4], "compose exec -T translation-worker")
        self.assertEqual(rollout[5], f"sudo -n {helper} finish")
        self.assertIn("compose up --no-build --detach", events)

    def test_failures_after_activation_keep_the_hold(self):
        for scenario in ("activation", "unhealthy", "worker", "cancelled"):
            with self.subTest(scenario=scenario):
                result, events, hold = self.run_deployment(scenario)
                self.assertNotEqual(result.returncode, 0)
                self.assertTrue(hold)
                self.assertFalse(any(line.endswith(" finish") for line in events))
                if scenario == "activation":
                    self.assertFalse(any(line.startswith("compose up") for line in events))

    def test_existing_holds_and_build_failure_prevent_replacement(self):
        for scenario in ("locked", "restore", "build", "planned", "retained"):
            with self.subTest(scenario=scenario):
                result, events, hold = self.run_deployment(scenario)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(hold, scenario == "retained")
                self.assertFalse(any(line.startswith("compose up") for line in events))

    def test_dev_keeps_its_existing_rollout(self):
        result, events, hold = self.run_deployment("success", "dev")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(hold)
        self.assertIn("compose up --build --detach", events)
        self.assertFalse(
            any(line.startswith(("sudo ", "curl ", "compose build")) for line in events)
        )


if __name__ == "__main__":
    unittest.main()
