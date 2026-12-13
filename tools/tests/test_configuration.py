"""Use the exact dotenvx executable with isolated, synthetic configuration and key pairs."""

import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import bootstrap_tool, config


class Configuration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.binary = bootstrap_tool.install(config.ROOT)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        shutil.copyfile(config.ROOT / ".env.example", self.root / ".env.example")

    def get(self, target="local", parent=None):
        return config.load(self.root, target, parent or {}, binary=self.binary)

    def test_retired_map_setting_is_rejected_without_disclosing_or_rewriting_values(self):
        key = "MAPS_OPENFREEMAP_PERMISSION_CONFIRMED"
        config.ensure_local_input(self.root)
        filename = self.root / ".env"
        original = filename.read_text()
        expected = self.get()
        for extra in (
            f"{key}=canary",
            f'{key}="canary"',
            f"OTHER_UNKNOWN=canary\n{key}='canary'",
        ):
            with self.subTest(extra=extra):
                content = original + "\n" + extra + "\n"
                filename.write_text(content)
                with self.assertRaisesRegex(ValueError, "There is no replacement") as error:
                    self.get()

                message = str(error.exception)
                self.assertIn(f"Remove {key} from the ignored root .env", message)
                self.assertIn("retry the same command", message)
                self.assertNotIn("canary", message)
                if "OTHER_UNKNOWN" in extra:
                    self.assertIn("OTHER_UNKNOWN", message)

                self.assertEqual(filename.read_text(), content)

        filename.write_text(original + f"\n# {key}=canary\n")
        self.assertEqual(self.get(), expected)
        filename.write_text(original + f"\n{key}_OLD=canary\n")
        with self.assertRaises(ValueError) as error:
            self.get()

        self.assertEqual(str(error.exception), f"Unexpected configuration names: {key}_OLD")

    def test_account_free_setup_preserves_inputs_and_scopes_the_host_process(self):
        config.ensure_local_input(self.root)
        filename = self.root / ".env"
        original = filename.read_bytes()
        self.assertEqual(stat.S_IMODE(filename.stat().st_mode), 0o600)
        config.ensure_local_input(self.root)
        self.assertEqual(original, filename.read_bytes())
        v = self.get(parent={"BACKEND_PORT": "48719", "FRONTEND_PORT": "49351"})
        self.assertEqual(v["NEXT_PUBLIC_API_URL"], "http://localhost:48719")
        self.assertEqual(v["CORS_ORIGINS"], "http://localhost:49351")
        with self.assertRaisesRegex(ValueError, "Conflicting inherited configuration"):
            self.get(parent={"OPENAI_API_KEY": "synthetic-foreign"})

        for key in ("COMPOSE_FILE", "DOTENV_PRIVATE_KEY_PRODUCTION"):
            with (
                self.subTest(key=key),
                self.assertRaisesRegex(ValueError, "Conflicting inherited configuration"),
            ):
                self.get(parent={key: "synthetic"})

        self.assertEqual(v["OPENAI_API_KEY"], "")
        self.assertNotIn("change-this-local-only-password", v["DATABASE_URL"])

    def test_multiline_dollars_quotes_whitespace_and_explicit_ipv6_dsn_survive(self):
        path = self.root / ".env"
        text = (
            (self.root / ".env.example")
            .read_text()
            .replace(
                "DATABASE_URL=\n",
                "DATABASE_URL='postgresql+psycopg2://user:p%40ss@[::1]:49171/a%20b?application_name=fixture'\n",
            )
        )
        text = text.replace(
            "OPENAI_API_KEY=\n",
            """OPENAI_API_KEY='spaces "$\\{unused}"   and
another line'\n""".replace(r"$\{unused}", "${unused}"),
        )
        path.write_text(text)
        v = self.get()
        self.assertEqual(
            v["DATABASE_URL"],
            "postgresql+psycopg2://user:p%40ss@[::1]:49171/a%20b?application_name=fixture",
        )
        self.assertEqual(v["OPENAI_API_KEY"], 'spaces "${unused}"   and\nanother line')

    def test_test_commands_drop_operational_values_and_filter_native_targets(self):
        v = self.get(
            "test",
            {"OPENAI_API_KEY": "foreign", "DATABASE_URL": "postgresql://outside/db"},
        )
        for scope in ("frontend", "frontend-build", "operations", "backend"):
            with (
                self.subTest(scope=scope),
                patch.object(config, "load", return_value=v),
                patch.object(os, "execvpe") as execute,
                patch.object(subprocess, "run") as process,
            ):
                config.run_scope(
                    self.root,
                    "test",
                    scope,
                    ["fixture"],
                    {
                        "OPENAI_API_KEY": "foreign",
                        "GH_TOKEN": "foreign",
                        "DOTENV_PRIVATE_KEY_PRODUCTION": "foreign",
                        "TEST_POSTGRES_URL": "postgresql://fixture@127.0.0.2:41413/kv_test",
                        "REQUIRE_NATIVE_POSTGRES_TESTS": "1",
                    },
                )

                if process.called:
                    env = process.call_args.kwargs["env"]
                else:
                    env = execute.call_args.args[2]

                self.assertNotIn("foreign", env.values())
                self.assertEqual("TEST_POSTGRES_URL" in env, scope == "backend")
                self.assertEqual("REQUIRE_NATIVE_POSTGRES_TESTS" in env, scope == "backend")
                if scope == "frontend-build":
                    self.assertLessEqual(env.keys(), config.PUBLIC | config.OS_INPUTS)

        with (
            patch.object(config, "load", return_value=v),
            self.assertRaisesRegex(ValueError, "disposable loopback"),
        ):
            config.run_scope(
                self.root,
                "test",
                "backend",
                ["unused"],
                {"TEST_POSTGRES_URL": "postgresql://external.invalid/db"},
            )

    def test_driver_credentials_and_host_media_match_the_selected_checkout(self):
        source = (
            (self.root / ".env.example")
            .read_text()
            .replace(
                "POSTGRES_PASSWORD=change-this-local-only-password",
                "POSTGRES_PASSWORD='  synthetic role password  '",
            )
        )
        (self.root / ".env").write_text(source)
        values = self.get()
        services = json.loads(config.local_services(self.root, values))["services"]
        expected = services["postgres"]["environment"]["POSTGRES_PASSWORD"]
        self.assertEqual(expected, "  synthetic role password  ")
        settings = config.ROOT / "backend/src/knut_vandrar_backend/settings.py"
        probe = [
            sys.executable,
            "-c",
            "import json,runpy,sys; s=runpy.run_path(sys.argv[1])['settings']; "
            "print(json.dumps([s.database_url.password, str(s.media_root)]))",
            str(settings),
        ]

        def read_backend(env, cwd):
            return json.loads(subprocess.check_output(probe, env=env, cwd=cwd))

        container = services["backend"]["environment"]
        self.assertEqual(read_backend(container, self.root)[0], expected)
        backend = self.root / "backend"
        backend.mkdir()
        for configured in (None, "", "./backend/.media", str(self.root / "absolute-media")):
            if configured is None:
                declaration = ""
            else:
                declaration = f"MEDIA_ROOT={configured}\n"

            (self.root / ".env").write_text(
                source.replace("MEDIA_ROOT=./backend/.media\n", declaration)
            )
            values = self.get()
            media = (self.root / (configured or "backend/.media")).resolve()
            projections = json.loads(config.local_services(self.root, values))["services"]
            self.assertEqual(projections["backend"]["volumes"][0]["source"], str(media / "tracks"))
            with patch.object(config, "load", return_value=values):
                with patch.object(os, "execvpe") as execute:
                    config.run_scope(self.root, "local", "backend", ["probe"], {})

                env = execute.call_args.args[2]
                for cwd in (self.root, backend):
                    with self.subTest(media=configured, cwd=cwd):
                        self.assertEqual(
                            read_backend(env, cwd),
                            [expected, str(media)],
                        )

    def encrypt(self, environment, secret, *, named_key=False):
        source = self.root / f".env.{environment}"
        key = self.root / f"{environment}.keys"
        source.write_text(
            "POSTGRES_DATABASE=app\nPOSTGRES_USER=owner\n"
            f"POSTGRES_PASSWORD={secret}\n"
            f"DEPLOYMENT_ENVIRONMENT={config.TARGETS[environment]}\n"
            "SITE_URL=https://fixture.invalid\nADMIN_ORIGIN=https://fixture.invalid\n"
            "CORS_ORIGINS=https://fixture.invalid\nNEXT_PUBLIC_API_URL=https://fixture.invalid\n"
            "INTERNAL_API_URL=http://backend:8000\n"
            'OPENAI_API_KEY=\nADMIN_PASSWORD_HASH=""\n'
        )
        if environment == "development":
            with source.open("a") as stream:
                stream.write(f"DEV_GATE_PASSWORD_HASH=scrypt:{'a' * 64}:{'b' * 128}\n")

        command = [str(self.binary), "encrypt", "-f", source.name]
        if named_key:
            command.extend(["-fk", key.name])

        subprocess.run(
            [*command, "--no-armor", "--no-native", "--no-1password", "--no-bitwarden"],
            cwd=self.root,
            env={"HOME": str(self.root), "PWD": str(self.root), "PATH": os.defpath},
            capture_output=True,
            check=True,
        )
        if not named_key:
            (self.root / ".env.keys").replace(key)
            key.chmod(0o600)

        return source, key

    def test_named_keys_round_trip_isolated_environments_and_empty_values(self):
        parent = {"DEPLOY_CONFIG_DIR": str(self.root)}
        dev, dev_key = self.encrypt("development", "synthetic-dev", named_key=True)
        prod, prod_key = self.encrypt("production", "synthetic-prod", named_key=True)
        self.assertFalse((self.root / ".env.keys").exists())
        recipients = set()

        for env, source, key, expected in (
            ("development", dev, dev_key, "synthetic-dev"),
            ("production", prod, prod_key, "synthetic-prod"),
        ):
            with self.subTest(environment=env):
                encrypted = source.read_bytes()
                recipient = next(
                    line
                    for line in source.read_text().splitlines()
                    if line.startswith(f"DOTENV_PUBLIC_KEY_{env.upper()}=")
                )
                self.assertTrue(recipient.endswith(f" # -fk {key.name}"))
                recipients.add(recipient.split('"')[1])
                values = self.get(env, parent)
                self.assertEqual(values["POSTGRES_PASSWORD"], expected)
                self.assertEqual(values["OPENAI_API_KEY"], "")
                self.assertEqual(values["ADMIN_PASSWORD_HASH"], "")
                self.assertFalse(any(name.startswith("DOTENV_") for name in values))
                self.assertEqual(source.read_bytes(), encrypted)

        self.assertEqual(len(recipients), 2)
        # Only the two synthetic public files may reach the Git guard.
        isolated = {"PATH": os.defpath, "HOME": str(self.root), "GIT_CONFIG_NOSYSTEM": "1"}
        for command in (
            ["git", "init", "--quiet"],
            ["git", "add", "-f", "--", dev.name, prod.name],
            [sys.executable, config.ROOT / "scripts/check-backup-artifacts.py"],
        ):
            subprocess.run(command, cwd=self.root, env=isolated, check=True)

        foreign = prod_key.read_text()
        dev_key.write_text(foreign)
        with self.assertRaisesRegex(ValueError, "only the selected development private key"):
            self.get("development", parent)

        dev_key.write_text(
            foreign.replace("DOTENV_PRIVATE_KEY_PRODUCTION", "DOTENV_PRIVATE_KEY_DEVELOPMENT")
        )
        with self.assertRaisesRegex(ValueError, "could not resolve"):
            self.get("development", parent)

        self.assertEqual(self.get("production", parent)["POSTGRES_PASSWORD"], "synthetic-prod")

    def test_recipient_hint_is_exact_and_never_relaxes_other_checks(self):
        parent = {"DEPLOY_CONFIG_DIR": str(self.root)}
        source, key = self.encrypt("development", "synthetic-dev", named_key=True)
        text = source.read_text()
        hint = " # -fk development.keys"
        recipient = next(
            line for line in text.splitlines() if line.startswith("DOTENV_PUBLIC_KEY_")
        )
        for invalid in (
            text.replace(hint, " # -fk production.keys"),
            text.replace(hint, " # -fk ../development.keys"),
            text.replace(hint, hint + " extra"),
            text.replace(hint, " # arbitrary"),
            text.replace(recipient, recipient.replace('="0', '="1')),
            text + "\n" + recipient,
            text + "\nAPI_WRITE_TOKEN=synthetic-plaintext",
        ):
            source.write_text(invalid)
            with self.assertRaisesRegex(ValueError, "ciphertext recipient|must be encrypted"):
                self.get("development", parent)

        password = next(line for line in text.splitlines() if line.startswith("POSTGRES_PASSWORD="))
        source.write_text(text.replace(password, password + hint))
        with self.assertRaisesRegex(ValueError, "Unexpected key hint"):
            self.get("development", parent)

        source.write_text(text + "\n" + password)
        with self.assertRaisesRegex(ValueError, "Duplicate configuration entry"):
            self.get("development", parent)

        source.write_text(text)
        key.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "Missing or insecure"):
            self.get("development", parent)

    def test_rotation_restore_and_unprovisioned_environment(self):
        retained = self.root / "offline"
        retained.mkdir()

        def load():
            return self.get("production", {"DEPLOY_CONFIG_DIR": str(self.root)})

        target, key = self.encrypt("production", "synthetic-original")
        self.assertEqual(load()["POSTGRES_PASSWORD"], "synthetic-original")
        for file in (target, key):
            shutil.copyfile(file, retained / file.name)

        target, key = self.encrypt("production", "synthetic-replacement")
        self.assertEqual(load()["POSTGRES_PASSWORD"], "synthetic-replacement")
        shutil.copyfile(retained / key.name, key)
        with self.assertRaisesRegex(ValueError, "could not resolve"):
            load()

        key.unlink()
        with self.assertRaisesRegex(ValueError, "Missing or insecure"):
            load()

        for file in (target, key):
            shutil.copyfile(retained / file.name, file)

        key.chmod(0o600)
        self.assertEqual(load()["POSTGRES_PASSWORD"], "synthetic-original")
        (self.root / ".env.development").write_bytes(target.read_bytes())
        (self.root / "development.keys").write_bytes(key.read_bytes())
        (self.root / "development.keys").chmod(0o600)
        with self.assertRaisesRegex(ValueError, "Missing development ciphertext recipient"):
            self.get("development", {"DEPLOY_CONFIG_DIR": str(self.root)})

        target.write_text("# Awaiting owner provisioning\n")
        with self.assertRaisesRegex(ValueError, "awaits owner provisioning"):
            load()

    def test_private_projection_and_source_hash_agree_after_edit_and_rerun(self):
        config.ensure_local_input(self.root)
        values = self.get()
        with patch.object(config, "load", return_value=values):
            first = config.prepare_local(self.root, {})

        path = self.root / config.LOCAL_SERVICES
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(first["services"], config.digest(path))
        (self.root / ".env").write_text((self.root / ".env").read_text() + "\n# local edit\n")
        self.assertNotEqual(first["source"], config.digest(self.root / ".env"))
        with patch.object(config, "load", return_value=values):
            second = config.prepare_local(self.root, {})

        self.assertNotEqual(first["source"], second["source"])
        self.assertEqual(first["services"], second["services"])
