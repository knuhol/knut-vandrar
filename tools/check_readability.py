"""Reject new Python conditional expressions, including those inside context managers."""

import argparse
import ast
import os
import subprocess
import sys
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PYTHON_PATHS = ("*.py", "*.pyi")


def git(root: Path, *args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=root)


def python_paths(root: Path, *args: str) -> set[str]:
    names = git(root, *args, "-z", "--", *PYTHON_PATHS)
    return set(os.fsdecode(names).split("\0")) - {""}


def conditional_expressions(source: bytes, path: str) -> list[ast.IfExp]:
    tree = ast.parse(source, filename=path)
    return [node for node in ast.walk(tree) if isinstance(node, ast.IfExp)]


def unchanged_expressions(original: bytes, current: bytes, path: str) -> set[tuple[int, str]]:
    """Match complete, unchanged lines and syntax. A copy elsewhere gets no exemption."""
    previous = conditional_expressions(original, path)
    lines = SequenceMatcher(None, original.splitlines(), current.splitlines(), autojunk=False)
    unchanged = set()

    for old_start, new_start, length in lines.get_matching_blocks():
        for node in previous:
            if old_start < node.lineno and node.end_lineno <= old_start + length:
                new_line = node.lineno + new_start - old_start
                unchanged.add((new_line, ast.dump(node)))

    return unchanged


def violations(root: Path, base: str) -> list[str]:
    """Only identical expressions already present in the same file may remain for cleanup."""
    revision = git(root, "rev-parse", "--verify", "--end-of-options", base + "^{commit}")
    commit = revision.decode().strip()

    modified = python_paths(root, "diff", "--no-renames", "--diff-filter=MT", "--name-only", commit)
    added = python_paths(root, "diff", "--no-renames", "--diff-filter=A", "--name-only", commit)
    untracked = python_paths(root, "ls-files", "--others", "--exclude-standard")

    errors = []
    for path in sorted(modified | added | untracked):
        file = root / path
        if file.is_symlink():
            errors.append(f"{path}:1: Cannot verify a Python symlink. Use a regular source file.")
            continue

        source = file.read_bytes()
        expressions = conditional_expressions(source, path)
        if not expressions:
            continue

        existing = set()
        if path in modified:
            original = git(root, "show", f"{commit}:{path}")
            existing = unchanged_expressions(original, source, path)

        for node in expressions:
            if (node.lineno, ast.dump(node)) in existing:
                continue

            errors.append(
                f"{path}:{node.lineno}:{node.col_offset + 1}: "
                "Replace the conditional expression with an explicit if/else or a guard clause."
            )

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="HEAD", help="Reviewed base revision (default HEAD)")
    args = parser.parse_args()

    try:
        errors = violations(ROOT, args.base)
    except SyntaxError as error:
        parser.exit(1, f"{error.filename}:{error.lineno}: {error.msg}\n")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Could not verify Python readability against {args.base}: {error}\n")

    for message in errors:
        print(message, file=sys.stderr)

    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
