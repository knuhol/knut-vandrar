"""Check Python and stylesheet source for ways to bypass lint or type checks."""

import io
import re
import subprocess
import sys
import tokenize
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PYTHON_DIRECTIVE = re.compile(
    r"#\s*(?:noqa\b|(?:ruff|flake8|fmt|yapf|isort|mypy|pyright)\s*:|type\s*:\s*ignore\b)",
    re.I,
)


def directives(source, suffix):
    if suffix in {".py", ".pyi"}:
        for token in tokenize.generate_tokens(io.StringIO(source).readline):
            if token.type == tokenize.COMMENT and PYTHON_DIRECTIVE.search(token.string):
                yield token.start[0]
    elif suffix in {".scss", ".css"}:
        for match in re.finditer(r"(?:/\*+|//+)\s*(?:stylelint-disable|prettier-ignore)", source):
            yield source.count("\n", 0, match.end()) + 1


def check_directives(path, source):
    for line in directives(source, Path(path).suffix):
        yield f"{path}:{line}: Remove the suppression and fix the source."


def contains_symlink(root, path):
    current = root
    for part in path.relative_to(root).parts:
        current /= part
        if current.is_symlink():
            return True

    return False


def strict_type_roots(root):
    config = root / "backend/pyproject.toml"
    if contains_symlink(root, config) or not config.is_file():
        return ()

    folders = tomllib.loads(config.read_text())["tool"]["mypy"]["files"]

    return tuple(config.parent / folder for folder in folders)


def module_alternatives(implementation):
    """Mypy prefers a stub or a same-named directory containing Python, even without __init__."""
    stub = implementation.with_suffix(".pyi")
    if stub.is_symlink() or stub.is_file():
        yield stub

    package = implementation.with_suffix("")
    if package.is_symlink():
        yield package
        return
    if not package.is_dir():
        return

    # Match mypy's directory discovery. Data-only directories can share a module name.
    for folder, directories, files in package.walk():
        directories[:] = [
            name
            for name in directories
            if not name.startswith(".")
            and name not in {"__pycache__", "site-packages", "node_modules"}
        ]
        for name in files:
            if name.startswith("."):
                continue
            # Path.walk lists linked directories as files. Do not follow them to inspect a package.
            if name.endswith((".py", ".pyi")) or (folder / name).is_symlink():
                yield folder / name
                return


def check_module_identity(root, implementation):
    for other in module_alternatives(implementation):
        yield (
            f"{other.relative_to(root)}:1: This hides {implementation.relative_to(root)} "
            "from mypy. Use one typed implementation for this module."
        )


def check(root):
    type_roots = strict_type_roots(root)
    paths = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=root
    )
    for name in sorted(set(paths.decode().split("\0")) - {""}):
        path = root / name
        frontend_style = name.startswith("frontend/") and path.suffix.lower() in {
            ".css",
            ".scss",
            ".sass",
        }
        if frontend_style and (
            not name.startswith("frontend/src/") or path.suffix not in {".css", ".scss"}
        ):
            yield f"{name}:1: Keep frontend styles in frontend/src with a .css or .scss suffix."

        if path.suffix not in {".scss", ".css", ".py", ".pyi"}:
            continue
        if contains_symlink(root, path):
            yield f"{name}:1: Source and policy paths cannot contain symlinks."
            continue
        if (
            path.suffix == ".py"
            and path.is_file()
            and any(folder in path.parents for folder in type_roots)
        ):
            yield from check_module_identity(root, path)

        if path.is_file():
            yield from check_directives(name, path.read_text())


if __name__ == "__main__":
    failures = list(check(ROOT))
    for failure in failures:
        print(failure, file=sys.stderr)

    sys.exit(int(bool(failures)))
