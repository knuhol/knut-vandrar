"""Select the two production build inputs and export each to a fresh directory."""

import io
import platform
import subprocess
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BUILD_INPUTS = (
    "backend",
    "frontend",
    "maps",
    ".nvmrc",
    ".python-version",
    ".npmrc",
)


def comparison_sources(base, candidate):
    """Describe the exact build sources for both the report and the renderer."""
    sources = {}
    if base:
        sources["base"] = _source(base)
    sources["candidate"] = _source(candidate)

    return sources


def export_revision(source, workspace):
    extract_build_files(source, workspace)

    node = subprocess.check_output(["node", "--version"], text=True).strip().removeprefix("v")
    if (
        node != (workspace / ".nvmrc").read_text().strip()
        or platform.python_version() != (workspace / ".python-version").read_text().strip()
    ):
        raise ValueError(
            f"Use the pinned runtimes for both revisions. Mismatch at {source['revision']}."
        )


def extract_build_files(source, workspace):
    """Materialize the recorded source independently of the installed build tools."""
    revision = source["revision"]
    workspace.mkdir()
    archive = _git("archive", revision, "--", *BUILD_INPUTS)
    with tarfile.open(fileobj=io.BytesIO(archive)) as files:
        files.extractall(workspace, filter="data")

    # Match the standalone install in frontend/Dockerfile. No parent npm workspace.
    (workspace / ".npmrc").replace(workspace / "frontend/.npmrc")


def _source(revision):
    return {
        "revision": revision,
        "backendTree": _git("rev-parse", revision + ":backend").decode().strip(),
        "frontendTree": _git("rev-parse", revision + ":frontend").decode().strip(),
    }


def _git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)
