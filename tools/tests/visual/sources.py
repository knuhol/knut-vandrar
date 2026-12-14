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
    "package.json",
    "package-lock.json",
)

# Only this reviewed pair can use the owner's two dev translations in the reference.
REVIEWED_BASE = "79014618a4c3ce57fd178b8916670febcc0161f0"
REVIEWED_RENDER = "7436aea6c31c8290d7e2ded16f5dfaba8a4c0ecf"
VERIFICATION_PARENT = "80e9218dffbaf1f6556186efbb5ae1adf0445e78"
TRANSLATION_BLOBS = {
    "frontend/src/hiking/statisticsMessages.ts": "494b672165f1938782c519f9ac430a026a34a846",
    "frontend/src/i18n/messages.ts": "8ae90753989f34fcac0dcf7bbc43e27c673c2643",
}


def comparison_sources(base, candidate):
    """Describe the exact build sources for both the report and the renderer."""
    sources = {"base": _source(base), "candidate": _source(candidate)}
    if base == REVIEWED_BASE and _matches_reviewed_build(candidate):
        sources["base"]["translationReference"] = {
            "reviewedRender": REVIEWED_RENDER,
            "verificationParent": VERIFICATION_PARENT,
            "blobs": TRANSLATION_BLOBS,
        }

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

    if "translationReference" in source:
        for path, blob in source["translationReference"]["blobs"].items():
            (workspace / path).write_bytes(_git("cat-file", "blob", blob))


def _source(revision):
    return {
        "revision": revision,
        "backendTree": _git("rev-parse", revision + ":backend").decode().strip(),
        "frontendTree": _git("rev-parse", revision + ":frontend").decode().strip(),
    }


def _matches_reviewed_build(candidate):
    # Only the direct verification commit qualifies. Replaying the failed pair stays raw.
    parents = _git("rev-list", "--parents", "-n", "1", candidate).decode().split()[1:]
    if parents != [VERIFICATION_PARENT]:
        return False

    differences = _git(
        "diff-tree", "-r", "--raw", "--no-renames", REVIEWED_RENDER, candidate, "--", *BUILD_INPUTS
    )
    if differences:
        return False

    for path, blob in TRANSLATION_BLOBS.items():
        reviewed_blob = _git("rev-parse", REVIEWED_RENDER + ":" + path).decode().strip()
        if reviewed_blob != blob:
            raise ValueError(f"Translation does not match the reviewed Git object for {path}")

    return True


def _git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)
