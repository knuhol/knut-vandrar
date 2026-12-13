"""Detect configuration drift and source directives outside the reviewed tool policies."""

import hashlib
import io
import json
import re
import subprocess
import sys
import tokenize
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIGURATION = re.compile(
    r"(?:\.gitignore|\.npmrc|\.editorconfig|\.?(?:ruff|mypy)\.(?:toml|ini)|pyproject\.toml|setup\.cfg|tox\.ini|"
    r"\.(?:eslint|stylelint|prettier)(?:ignore|rc(?:\..*)?)|"
    r"(?:eslint|stylelint|prettier)\.config\..*|tsconfig(?:\..+)?\.json)"
)
PYTHON_DIRECTIVE = re.compile(
    r"#\s*(?:noqa\b|ruff:|fmt:|isort:|mypy:|type:\s*ignore\b|pyright:)", re.I
)
WEB_SUFFIXES = {".js", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".scss", ".css"}

# Model registration, a narrowed job status in the translation response.
# Retire each exception with its exact use.
DIRECTIVES = {
    "backend/alembic/env.py": "import knut_vandrar_backend.models  # noqa: F401 - register model metadata",
    "backend/src/knut_vandrar_backend/api/translations.py": "data.processing = job.status  # type: ignore[assignment]",
}


def directives(source, suffix):
    if suffix in {".py", ".pyi"}:
        for token in tokenize.generate_tokens(io.StringIO(source).readline):
            if token.type == tokenize.COMMENT and PYTHON_DIRECTIVE.search(token.string):
                yield token.start[0]

    elif suffix in {".scss", ".css"}:
        for match in re.finditer(r"(?:/\*+|//+)\s*(?:stylelint-disable|prettier-ignore)", source):
            yield source.count("\n", 0, match.end()) + 1


def check_directives(path, source):
    lines = source.splitlines()
    permitted = DIRECTIVES.get(path)

    for line in directives(source, Path(path).suffix):
        if permitted and lines[line - 1].strip() == permitted:
            permitted = None
            continue

        yield f"{path}:{line}: Remove the suppression and fix the source."

    if permitted:
        yield f"{path}:1: Retire the unused directive exception."


def overrides_package_policy(path):
    if path.name != "package.json":
        return False

    if path.is_symlink():
        return True

    if not path.is_file():
        return False

    overrides = {"prettier", "eslintConfig", "eslintIgnore", "stylelint"}

    return bool(overrides & json.loads(path.read_text()).keys())


def check(root):
    snapshots = {}
    manifest = root / "tools/reviewed-policy.sha256"
    for line in manifest.read_text().splitlines():
        fingerprint, name = line.split("  ", 1)
        snapshots[name] = fingerprint

    if not snapshots:
        yield "tools/reviewed-policy.sha256:1: Missing policy fingerprints."

    for name, fingerprint in snapshots.items():
        path = root / name
        if (
            not path.is_file()
            or path.is_symlink()
            or hashlib.sha256(path.read_bytes()).hexdigest() != fingerprint
        ):
            yield f"{name}:1: Policy changed. Review the diff and refresh its recorded digest."

    paths = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=root
    )
    for name in sorted(set(paths.decode().split("\0")) - {""}):
        path = root / name
        if CONFIGURATION.fullmatch(path.name) and name not in snapshots:
            yield f"{name}:1: Unexpected tool configuration. Use the canonical configuration."

        if name not in snapshots and overrides_package_policy(path):
            yield f"{name}:1: Remove the package override. Use the canonical configuration."

        if path.suffix not in WEB_SUFFIXES | {".py", ".pyi"}:
            continue

        if path.is_symlink():
            yield f"{name}:1: Source links cannot be verified."
        elif path.is_file() and path.suffix in {".scss", ".css", ".py", ".pyi"}:
            yield from check_directives(name, path.read_text())


if __name__ == "__main__":
    failures = list(check(ROOT))
    for failure in failures:
        print(failure, file=sys.stderr)

    sys.exit(int(bool(failures)))
