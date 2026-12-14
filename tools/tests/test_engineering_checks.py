"""Architecture and dependency parity gates, including examples that must fail."""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from tools.check_architecture import PACKAGE, architecture
from tools.check_dependencies import (
    ROOT,
    npm_dependencies,
    npm_manifest,
    python_dependencies,
    python_pins,
)


class ProjectChecks(unittest.TestCase):
    def test_application_domain_boundaries(self):
        self.assertEqual(architecture(ROOT / "backend/src" / PACKAGE), [])

    def test_dependency_parity(self):
        python_dependencies(ROOT)
        npm_dependencies(ROOT)

    def test_domain_imports_and_cycles(self):
        with tempfile.TemporaryDirectory() as directory:
            pkg = Path(directory) / PACKAGE
            (pkg / "api").mkdir(parents=True)
            (pkg / "__init__.py").touch()
            (pkg / "api/__init__.py").touch()
            domain = pkg / "domain.py"
            domain.write_text("from . import sibling\nfrom .api import Handler\n")
            (pkg / "sibling.py").write_text("from . import domain\n")
            errors = architecture(pkg, {}, set())
            self.assertTrue(any("Runtime import cycle" in error for error in errors))
            self.assertTrue(
                any("domain:2: domain imports HTTP symbol api.Handler" in error for error in errors)
            )
            (pkg / "sibling.py").write_text(
                "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from . import domain\n"
            )
            self.assertEqual(architecture(pkg, {"domain": {"api.Handler"}}, set()), [])
            (pkg / "sibling.py").write_text("def load():\n    from . import domain\n")
            self.assertTrue(
                any(
                    "Runtime import cycle" in e
                    for e in architecture(pkg, {"domain": {"api.Handler"}}, set())
                )
            )
            self.assertEqual(
                architecture(pkg, {"domain": {"api.Handler"}}, {("sibling", "domain")}), []
            )
            domain.write_text("def lazy():\n    from fastapi import Request\n")
            errors = architecture(pkg, {"domain": {"api.Handler"}}, set())
            self.assertTrue(
                any(
                    "domain:2: domain imports HTTP symbol fastapi.Request" in error
                    for error in errors
                )
            )
            self.assertTrue(any("obsolete HTTP exception" in error for error in errors))

    def test_python_installed_closure_follows_extras_and_active_markers(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            backend = root / "backend"
            backend.mkdir()
            (backend / "pyproject.toml").write_text(
                '[build-system]\nrequires=["build==1"]\n[project]\ndependencies=["app[cli]==1"]\n'
                '[project.optional-dependencies]\ndev=["checker==1"]\n'
            )
            (backend / "requirements.txt").write_text("-c constraints.txt\napp[cli]==1\n")
            constraints = backend / "constraints.txt"
            constraints.write_text("build==1\napp==1\nchecker==1\ntransitive==2\n")
            installed = {
                "app": SimpleNamespace(
                    version="1",
                    requires=["transitive>=2; extra=='cli'", "other; sys_platform=='never'"],
                ),
                "checker": SimpleNamespace(version="1", requires=[]),
                "transitive": SimpleNamespace(version="2", requires=[]),
            }
            python_dependencies(root, installed.__getitem__)
            installed["transitive"].version = "3"
            with self.assertRaisesRegex(ValueError, "installed 3"):
                python_dependencies(root, installed.__getitem__)
            constraints.write_text("build==1\napp==1\nchecker==1\n")
            with self.assertRaisesRegex(ValueError, "transitive: active dependency is missing"):
                python_dependencies(root, installed.__getitem__)
            constraints.write_text("build==2\napp==1\nchecker==1\n")
            with self.assertRaisesRegex(ValueError, "build: direct pin"):
                python_dependencies(root, installed.__getitem__)
            for requirement in ("lib>=1", "lib==2.*", "lib==3rc1"):
                with self.subTest(requirement=requirement), self.assertRaises(ValueError):
                    python_pins([requirement], "dev")

    def test_npm_views_match_after_hoisting_and_preserve_optional_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "frontend").mkdir()
            (root / "package.json").write_text("{}")
            manifest = {"dependencies": {"widget": "1.0.0"}}
            (root / "frontend/package.json").write_text(json.dumps(manifest))
            widget = {
                "version": "1.0.0",
                "optionalDependencies": {"native": "2.0.0"},
                "peerDependencies": {"plugin": "*"},
                "peerDependenciesMeta": {"plugin": {"optional": True}},
            }
            native = {"version": "2.0.0", "os": ["linux"], "cpu": ["x64"], "integrity": "sha512-a"}
            (root / "package-lock.json").write_text(
                json.dumps(
                    {
                        "packages": {
                            "": {},
                            "frontend": manifest,
                            "frontend/node_modules/widget": widget,
                            "node_modules/native": native,
                        }
                    }
                )
            )
            standalone = {
                "": manifest,
                "node_modules/widget": widget,
                "node_modules/native": native,
            }
            lock = root / "frontend/package-lock.json"
            lock.write_text(json.dumps({"packages": standalone}))
            npm_dependencies(root)
            native["integrity"] = "sha512-b"
            lock.write_text(json.dumps({"packages": standalone}))
            with self.assertRaisesRegex(ValueError, "integrity differs"):
                npm_dependencies(root)
            manifest["dependencies"]["widget"] = "^1.0.0"
            (root / "frontend/package.json").write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError, "differs from manifest"):
                npm_dependencies(root)
            with self.assertRaisesRegex(ValueError, "exact stable version"):
                npm_manifest(manifest, {"": manifest}, "", "matching but unpinned manifests")
