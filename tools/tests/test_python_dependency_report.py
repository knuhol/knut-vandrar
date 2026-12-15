"""Package identity and isolated build coverage for dependency submissions."""

import json
import tempfile
import unittest
from pathlib import Path

from scripts.python_dependency_report import collect


class PythonDependencyReportTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        (self.root / "pip-install.json").write_text(
            json.dumps(
                {
                    "version": "1",
                    "install": [
                        {
                            "metadata": {"name": "Some_Package", "version": "1.0"},
                            "download_info": {"url": "https://example.test/source.tar.gz"},
                            "requested": False,
                        },
                        {
                            "metadata": {"name": "local-project", "version": "1.0"},
                            "download_info": {
                                "url": "file:///checkout",
                                "dir_info": {"editable": True},
                            },
                            "requested": True,
                        },
                    ],
                }
            )
        )

    def write_metadata(self, path: str, name: str, version: str) -> None:
        metadata = self.root / path / f"{name}-{version}.dist-info" / "METADATA"
        metadata.parent.mkdir(parents=True)
        metadata.write_text(f"Name: {name}\nVersion: {version}\n")

    def test_build_context_keeps_distinct_versions_without_counting_vendored_copies(
        self,
    ):
        self.write_metadata(
            "pip-build-env-first/overlay/lib/python3.15/site-packages", "wheel", "1.0"
        )
        self.write_metadata(
            "pip-build-env-second/normal/lib/python3.15/site-packages", "wheel", "2.0"
        )
        self.write_metadata(
            "pip-build-env-first/overlay/lib/python3.15/site-packages/setuptools/_vendor",
            "wheel",
            "3.0",
        )

        recorded = collect(self.root)
        self.assertEqual(set(recorded["installed"]), {"pkg:pypi/some-package@1.0"})
        self.assertNotIn("relationship", recorded["installed"]["pkg:pypi/some-package@1.0"])
        self.assertEqual(set(recorded["build"]), {"pkg:pypi/wheel@1.0", "pkg:pypi/wheel@2.0"})

    def test_source_build_without_isolated_evidence_fails(self):
        with self.assertRaisesRegex(ValueError, "no isolated build dependencies"):
            collect(self.root)

    def test_noneditable_install_retains_reported_relationships(self):
        path = self.root / "pip-install.json"
        path.write_text(
            json.dumps(
                {
                    "version": "1",
                    "install": [
                        {
                            "metadata": {"name": name, "version": "1.0"},
                            "download_info": {"url": "https://example.test/fixture.whl"},
                            "requested": requested,
                        }
                        for name, requested in (("first", True), ("second", False))
                    ],
                }
            )
        )

        installed = collect(self.root)["installed"]
        self.assertEqual(installed["pkg:pypi/first@1.0"]["relationship"], "direct")
        self.assertEqual(installed["pkg:pypi/second@1.0"]["relationship"], "indirect")
