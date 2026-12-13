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

    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub, ast.Invert)):
        return literal_arithmetic(node.operand)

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


def final_marker(annotation):
    if isinstance(annotation, ast.Constant) and isinstance(annotation.value, str):
        try:
            annotation = ast.parse(annotation.value, mode="eval").body
        except (ValueError, SyntaxError):
            return None

    if isinstance(annotation, ast.Subscript):
        annotation = annotation.value

    return ast.unparse(annotation)


def constant_candidates(tree):
    markers = final_annotations(tree)
    for statement in tree.body:
        if isinstance(statement, ast.Assign) and len(statement.targets) == 1:
            target = statement.targets[0]
            if isinstance(target, ast.Name) and scalar_literal(statement.value):
                yield target
        elif isinstance(statement, ast.AnnAssign) and isinstance(statement.target, ast.Name):
            if scalar_literal(statement.value) or (
                final_marker(statement.annotation) in markers
                and literal_arithmetic(statement.value)
            ):
                yield statement.target


class ScopeBindings(ast.NodeVisitor):
    """Count local writes in one scope and report actual global writes to the module."""

    def __init__(self, module_counts):
        self.module_counts = module_counts
        self.local = Counter()
        self.declared_global = set()

    def visit_Global(self, node):
        self.declared_global.update(node.names)

    def visit_Name(self, node):
        if isinstance(node.ctx, (ast.Store, ast.Del)):
            self.local[node.id] += 1

    def visit_alias(self, node):
        self.local[node.asname or node.name.split(".")[0]] += 1

    def visit_AnnAssign(self, node):
        if node.value is not None:
            self.generic_visit(node)

    def visit_ExceptHandler(self, node):
        if node.name:
            self.local[node.name] += 1

        self.generic_visit(node)

    visit_MatchAs = visit_ExceptHandler
    visit_MatchStar = visit_ExceptHandler

    def visit_MatchMapping(self, node):
        if node.rest:
            self.local[node.rest] += 1

        self.generic_visit(node)

    def visit_comprehension(self, node):
        # Assignment expressions can escape a comprehension, its target cannot.
        self.visit(node.iter)
        for condition in node.ifs:
            self.visit(condition)

    def visit_Lambda(self, node):
        self.visit(node.args)

    def visit_scope(self, node):
        self.local[node.name] += 1
        for decorator in node.decorator_list:
            self.visit(decorator)

        if isinstance(node, ast.ClassDef):
            for expression in [*node.bases, *node.keywords]:
                self.visit(expression)
        else:
            self.visit(node.args)

        child = ScopeBindings(self.module_counts)
        for statement in node.body:
            child.visit(statement)

        self.module_counts.update(child.declared_global & child.local.keys())

    visit_FunctionDef = visit_scope
    visit_AsyncFunctionDef = visit_scope
    visit_ClassDef = visit_scope


def module_writes(tree):
    global_writes = Counter()
    bindings = ScopeBindings(global_writes)
    bindings.visit(tree)

    return bindings.local + global_writes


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
