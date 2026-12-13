"""Enforce Python constant names and reject new conditional expressions."""

import argparse
import ast
import os
import re
import subprocess
import sys
from collections import Counter
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PYTHON_PATHS = ("*.py", "*.pyi")


def git(root: Path, *args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=root)


def python_paths(root: Path, *args: str) -> set[str]:
    names = git(root, *args, "-z", "--", *PYTHON_PATHS)
    return set(os.fsdecode(names).split("\0")) - {""}


CONSTANT_NAME = re.compile(r"_?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*")
NUMBER = (int, float, complex)
SCALAR = (*NUMBER, str, bytes, bool)
SCOPE = (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)


def scalar_literal(node):
    if isinstance(node, ast.Constant):
        return isinstance(node.value, SCALAR)

    return (
        isinstance(node, ast.UnaryOp)
        and isinstance(node.op, (ast.UAdd, ast.USub))
        and isinstance(node.operand, ast.Constant)
        and isinstance(node.operand.value, NUMBER)
    )


def literal_arithmetic(node):
    """Recognize the syntax only. Never evaluate candidate arithmetic or resolve runtime names."""
    if isinstance(node, ast.BinOp):
        return literal_arithmetic(node.left) and literal_arithmetic(node.right)

    return scalar_literal(node)


def final_annotations(tree):
    names = set()
    for node in tree.body:
        if isinstance(node, ast.ImportFrom) and node.module in {"typing", "typing_extensions"}:
            for symbol in node.names:
                if symbol.name == "Final":
                    names.add(symbol.asname or symbol.name)
        elif isinstance(node, ast.Import):
            for module in node.names:
                if module.name in {"typing", "typing_extensions"}:
                    names.add(f"{module.asname or module.name}.Final")

    return names


def constant_candidates(tree):
    markers = final_annotations(tree)
    for statement in tree.body:
        if isinstance(statement, ast.Assign) and len(statement.targets) == 1:
            target = statement.targets[0]
            if isinstance(target, ast.Name) and scalar_literal(statement.value):
                yield target
        elif isinstance(statement, ast.AnnAssign) and isinstance(statement.target, ast.Name):
            annotation = statement.annotation
            if isinstance(annotation, ast.Subscript):
                annotation = annotation.value

            if scalar_literal(statement.value) or (
                ast.unparse(annotation) in markers and literal_arithmetic(statement.value)
            ):
                yield statement.target


def global_writes(scope):
    declared = set()
    changed = set()
    for node in ast.walk(scope):
        if isinstance(node, ast.Global):
            declared.update(node.names)
        elif isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            changed.add(node.id)

    return declared & changed


def module_writes(tree):
    """Include control flow and rebinding. Local loop variables and class attributes stay local."""
    counts = Counter()
    nested_scopes = []

    def visit(node):
        if isinstance(node, SCOPE):
            counts[node.name] += 1
            nested_scopes.append(node)
            return
        if isinstance(node, ast.Lambda):
            return
        if isinstance(node, ast.AnnAssign) and node.value is None:
            return

        if isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            counts[node.id] += 1
        elif isinstance(node, ast.alias):
            counts[node.asname or node.name.split(".")[0]] += 1
        elif isinstance(node, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and node.name:
            counts[node.name] += 1
        elif isinstance(node, ast.comprehension):
            visit(node.iter)
            for condition in node.ifs:
                visit(condition)

            return

        for child in ast.iter_child_nodes(node):
            visit(child)

    visit(tree)
    for scope in nested_scopes:
        counts.update(global_writes(scope))

    return counts


def constant_errors(tree, path):
    writes = module_writes(tree)
    migration = Path(path).parent == Path("backend/alembic/versions")
    for binding in constant_candidates(tree):
        name = binding.id
        if writes[name] != 1 or CONSTANT_NAME.fullmatch(name):
            continue
        if migration and name in {"revision", "down_revision", "branch_labels", "depends_on"}:
            continue

        yield f"{path}:{binding.lineno}: Use UPPER_SNAKE_CASE for module constant {name!r}."


Context = tuple[str, ...]
ExpressionKey = tuple[int, int, Context, str]


def conditional_expressions(source: bytes, path: str) -> dict[ast.IfExp, Context]:
    """Keep the enclosing scopes and distinguish with items from the body."""
    expressions = {}

    def visit(node: ast.AST, context: Context) -> None:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            context = (*context, f"{type(node).__name__} {node.name}")
        elif isinstance(node, (ast.stmt, ast.withitem, ast.Lambda)):
            context = (*context, type(node).__name__)
        elif isinstance(node, ast.IfExp):
            expressions[node] = context

        for child in ast.iter_child_nodes(node):
            visit(child, context)

    visit(ast.parse(source, filename=path), ())
    return expressions


def unchanged_expressions(original: bytes, current: bytes, path: str) -> set[ExpressionKey]:
    """Translate complete, unchanged expression spans to their current line numbers."""
    previous = conditional_expressions(original, path)
    lines = SequenceMatcher(None, original.splitlines(), current.splitlines(), autojunk=False)
    unchanged = set()

    for old_start, new_start, length in lines.get_matching_blocks():
        for node, context in previous.items():
            if old_start < node.lineno and node.end_lineno <= old_start + length:
                new_line = node.lineno + new_start - old_start
                unchanged.add((new_line, node.col_offset, context, ast.dump(node)))

    return unchanged


def violations(root: Path, base: str) -> list[str]:
    """Only identical expressions already present in the same file may remain for cleanup."""
    revision = git(root, "rev-parse", "--verify", "--end-of-options", base + "^{commit}")
    commit = revision.decode().strip()

    modified = python_paths(root, "diff", "--no-renames", "--diff-filter=MT", "--name-only", commit)
    added = python_paths(root, "diff", "--no-renames", "--diff-filter=A", "--name-only", commit)
    untracked = python_paths(root, "ls-files", "--others", "--exclude-standard")

    changed = modified | added | untracked
    errors = []
    tracked = python_paths(root, "ls-files", "--cached")
    for path in sorted(tracked | untracked):
        file = root / path
        if file.is_symlink():
            errors.append(f"{path}:1: Cannot verify a Python symlink. Use a regular source file.")
            continue

        if not file.exists():
            continue

        source = file.read_bytes()
        errors.extend(constant_errors(ast.parse(source, filename=path), path))
        if path not in changed:
            continue

        expressions = conditional_expressions(source, path)
        if not expressions:
            continue

        existing = set()
        if path in modified:
            original = git(root, "show", f"{commit}:{path}")
            existing = unchanged_expressions(original, source, path)

        for node, context in expressions.items():
            if (node.lineno, node.col_offset, context, ast.dump(node)) in existing:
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
