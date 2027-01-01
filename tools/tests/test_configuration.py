"""Exercise the normal launchers with disposable inputs and real dotenvx keys."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.bootstrap_tool import install

ROOT = Path(__file__).resolve().parents[2]


class ConfigurationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.binary = install(ROOT)

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        (self.root / "scripts").mkdir()
        for name in (
            ".env.example",
            ".nvmrc",
            ".python-version",
            "scripts/bootstrap_tool.py",
            "scripts/config.py",
            "scripts/compose.sh",
            "scripts/local_storage.py",
        ):
            shutil.copyfile(ROOT / name, self.root / name)
        (self.root / ".tools").symlink_to(ROOT / ".tools", target_is_directory=True)
        self.command("git", "init", "--quiet")
        self.command(
            "git",
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "--allow-empty",
            "-qm",
            "Synthetic checkout",
        )

    def command(self, *args, env=None, check=True):
        return subprocess.run(
            args, cwd=self.root, env=env, check=check, capture_output=True, text=True
        )

    def settings(self, target, scope, extra=None, *, check=True):
        env = os.environ | {"DEPLOY_CONFIG_DIR": str(self.root), **(extra or {})}

        return self.command(
            sys.executable,
            "scripts/config.py",
            "run",
            target,
            scope,
            "--",
            sys.executable,
            "-c",
            "import os, json; print(json.dumps(dict(os.environ)))",
            env=env,
            check=check,
        )

    def test_test_commands_do_not_read_local_or_inherited_credentials(self):
        local = self.root / ".env"
        local.write_text("OPENAI_API_KEY=private-local-only\n")
        ambient = {
            "DATABASE_URL": "postgresql://unsafe.example/db",
            "OPENAI_API_KEY": "private-shell",
            "DOTENV_PRIVATE_KEY": "private-key",
            "NEXT_PUBLIC_API_URL": "https://unsafe.example",
        }
        public = json.loads(self.settings("test", "frontend-build", ambient).stdout)
        backend = json.loads(self.settings("test", "backend", ambient).stdout)
        for settings in (public, backend):
            self.assertNotIn("OPENAI_API_KEY", settings)
            self.assertNotIn("DOTENV_PRIVATE_KEY", settings)
        self.assertNotIn("DATABASE_URL", public)
        self.assertEqual(public["NEXT_PUBLIC_API_URL"], "http://127.0.0.1:1")
        self.assertIn("127.0.0.1:1/kv_disposable_test", backend["DATABASE_URL"])

    def test_scoped_backend_tests_preserve_required_native_inputs(self):
        native = {
            "REQUIRE_NATIVE_POSTGRES_TESTS": "1",
            "TEST_POSTGRES_URL": "postgresql+psycopg2://fixture:fixture@[::1]:5432/kv_test",
        }
        backend = json.loads(self.settings("test", "backend", native).stdout)
        self.assertEqual(backend["REQUIRE_NATIVE_POSTGRES_TESTS"], "1")
        self.assertEqual(backend["TEST_POSTGRES_URL"], native["TEST_POSTGRES_URL"])

        native["TEST_POSTGRES_URL"] = ""
        backend = json.loads(self.settings("test", "backend", native).stdout)
        self.assertEqual(backend["REQUIRE_NATIVE_POSTGRES_TESTS"], "1")
        self.assertNotIn("TEST_POSTGRES_URL", backend)

        native["TEST_POSTGRES_URL"] = "postgresql+psycopg2://fixture:fixture@192.0.2.1:5432/kv_test"
        result = self.settings("test", "backend", native, check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("must use a loopback IP address", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_setup_preserves_inputs_and_passes_only_selected_compose_variables(self):
        stub = self.root / "docker"
        stub.write_text(
            f"#!{sys.executable}\nimport os, json; print(json.dumps(dict(os.environ)))\n"
        )
        stub.chmod(0o700)
        env = os.environ | {
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "COMPOSE_FILE": "unrelated-compose.yml",
            "POSTGRES_PASSWORD": "private-shell",
        }
        command = ("bash", "scripts/compose.sh", "setup")
        first = json.loads(self.command(*command, env=env).stdout)
        local = self.root / ".env"
        original = local.read_bytes()
        self.assertEqual(local.stat().st_mode & 0o777, 0o600)
        self.assertNotEqual(first["POSTGRES_PASSWORD"], "private-shell")
        self.assertNotEqual(first["POSTGRES_PASSWORD"], "change-this-local-only-password")
        self.assertEqual(first["COMPOSE_FILE"], "docker-compose.yml")
        self.assertFalse((self.root / ".kv-local-services.json").exists())
        self.assertEqual(first["NODE_VERSION"], (ROOT / ".nvmrc").read_text().strip())

        second = json.loads(self.command(*command, env=env).stdout)
        self.assertEqual(second["KV_LOCAL_PROJECT"], first["KV_LOCAL_PROJECT"])
        self.assertEqual(second["POSTGRES_PASSWORD"], first["POSTGRES_PASSWORD"])
        self.assertEqual(local.read_bytes(), original)

        with local.open("a") as stream:
            stream.write("\nCOMPOSE_FILE=docker-compose.yml:compose.local.override.yaml\n")
        selected = json.loads(self.command(*command, env=env).stdout)
        self.assertEqual(selected["COMPOSE_FILE"], "docker-compose.yml:compose.local.override.yaml")

    def test_legacy_postgres_volume_blocks_local_start(self):
        stub = self.root / "docker"
        stub.write_text(
            '#!/bin/sh\ncase "$*" in\n'
            '  "context inspect"*) echo unix:///fixture ;;\n'
            '  "volume ls"*) echo "${KV_LOCAL_PROJECT}_postgres_data_v18" ;;\n'
            '  "compose up") echo started ;;\nesac\n'
        )
        stub.chmod(0o700)
        env = os.environ | {"PATH": f"{self.root}:{os.environ['PATH']}"}
        self.command("bash", "scripts/compose.sh", "setup", env=env)
        result = self.command("bash", "scripts/compose.sh", "up", env=env, check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("docs/local-development.md#local-storage", result.stderr)
        self.assertNotIn("started", result.stdout)

    def test_preview_uses_primary_local_admin_hash_and_its_own_tokens(self):
        stub = self.root / "docker"
        stub.write_text(
            f"#!{sys.executable}\nimport os, json; print(json.dumps(dict(os.environ)))\n"
        )
        stub.chmod(0o700)
        env = os.environ | {
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "ADMIN_PASSWORD_HASH": "unrelated-shell-hash",
            "COMPOSE_PROFILES": "translations",
        }
        local_hash = f"scrypt:{'a' * 64}:{'b' * 128}"
        ordinary = self.root / ".env"
        ordinary.write_text(
            f"ADMIN_PASSWORD_HASH={local_hash}\n"
            "API_WRITE_TOKEN=ordinary-fixture-token\nPOSTGRES_PASSWORD=ordinary-fixture-db\n"
            "OPENAI_API_KEY=ordinary-fixture-openai-key\n"
        )
        local = json.loads(self.command("bash", "scripts/compose.sh", "setup", env=env).stdout)

        worktree = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.command("git", "worktree", "add", "--quiet", "--detach", str(worktree))
        shutil.copytree(self.root / "scripts", worktree / "scripts")
        for name in (".nvmrc", ".python-version"):
            shutil.copyfile(self.root / name, worktree / name)
        (worktree / ".tools").symlink_to(ROOT / ".tools", target_is_directory=True)
        (worktree / "backend/.media/tracks").mkdir(parents=True)
        preview = worktree / ".env"
        original = (
            "KV_PREVIEW=1\nADMIN_PASSWORD_HASH=old-preview-fixture-hash\n"
            "API_WRITE_TOKEN=preview-fixture-token\nPOSTGRES_PASSWORD=preview-fixture-db\n"
        )
        preview.write_text(original)
        command = ("bash", str(worktree / "scripts/compose.sh"), "setup")
        selected = json.loads(self.command(*command, env=env).stdout)
        self.assertEqual(local["ADMIN_PASSWORD_HASH"], local_hash)
        self.assertEqual(selected["ADMIN_PASSWORD_HASH"], local_hash)
        self.assertEqual(selected["API_WRITE_TOKEN"], "preview-fixture-token")
        self.assertEqual(selected["POSTGRES_PASSWORD"], "preview-fixture-db")
        self.assertNotEqual(local["KV_LOCAL_PROJECT"], selected["KV_LOCAL_PROJECT"])
        self.assertEqual(preview.read_text(), original)
        self.assertEqual(selected["COMPOSE_FILE"], "docker-compose.yml:docker-compose.preview.yml")
        self.assertNotIn("COMPOSE_PROFILES", selected)
        self.assertNotIn("OPENAI_API_KEY", selected)
        self.assertEqual(local["OPENAI_API_KEY"], "ordinary-fixture-openai-key")

        ordinary.write_text("ADMIN_PASSWORD_HASH=\n")
        selected = json.loads(self.command(*command, env=env).stdout)
        self.assertEqual(selected["ADMIN_PASSWORD_HASH"], "")

    def encrypt(self, target):
        filename = f".env.{target}"
        key = self.root / f"{target}.keys"
        source = self.root / filename
        gate = f"scrypt:{'a' * 64}:{'b' * 128}"
        source.write_text(
            f"POSTGRES_PASSWORD={target}-synthetic\nDEV_GATE_PASSWORD_HASH={gate}\n"
            f"ADMIN_PASSWORD_HASH={target}-admin-hash\n"
        )
        self.command(
            str(self.binary),
            "encrypt",
            "-f",
            filename,
            "-fk",
            key.name,
            "--no-armor",
            "--no-native",
            "--no-1password",
            "--no-bitwarden",
        )
        key.chmod(0o600)

        return key

    def test_deployment_uses_only_the_selected_key_and_does_not_pass_loader_controls(self):
        development = self.encrypt("development")
        production = self.encrypt("production")
        (self.root / ".env").write_text("ADMIN_PASSWORD_HASH=local-admin-hash\n")
        ambient = {"DOTENV_PRIVATE_KEY_DEVELOPMENT": "wrong", "COMPOSE_FILE": "unrelated.yml"}
        for target in ("development", "production"):
            with self.subTest(target=target):
                env = json.loads(self.settings(target, "compose", ambient).stdout)
                self.assertEqual(env["POSTGRES_PASSWORD"], f"{target}-synthetic")
                self.assertEqual(env["ADMIN_PASSWORD_HASH"], f"{target}-admin-hash")
                self.assertNotIn("DOTENV_PRIVATE_KEY_DEVELOPMENT", env)
                self.assertNotIn("COMPOSE_FILE", env)
        production.write_bytes(development.read_bytes())
        result = self.settings("production", "compose", check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("only the production private key", result.stderr)
        self.assertNotIn("development-synthetic", result.stdout + result.stderr)
