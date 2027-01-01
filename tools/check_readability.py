"""Enforce Python constant names and reject conditional expressions and misplaced blank lines."""

import argparse
import ast
import io
import os
import re
import subprocess
import sys
import tokenize
from collections import Counter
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
        elif (
            isinstance(statement, ast.AnnAssign)
            and isinstance(statement.target, ast.Name)
            and (
                scalar_literal(statement.value)
                or (
                    final_marker(statement.annotation) in markers
                    and literal_arithmetic(statement.value)
                )
            )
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


def paragraph_errors(tree: ast.Module, path: str):
    """Check statement suites independently, including branches and context managers."""
    for node in ast.walk(tree):
        for _, statements in ast.iter_fields(node):
            if not isinstance(statements, list) or not statements:
                continue

            first = statements[0]
            has_docstring = (
                isinstance(node, (ast.AsyncFunctionDef, ast.FunctionDef, ast.ClassDef, ast.Module))
                and isinstance(first, ast.Expr)
                and isinstance(first.value, ast.Constant)
                and isinstance(first.value.value, str)
            )
            start = 2 + int(has_docstring)
            for index in range(start, len(statements)):
                result = statements[index]
                previous = statements[index - 1]
                if not isinstance(result, ast.Return) or not isinstance(previous, ast.stmt):
                    continue
                if previous.end_lineno is None or result.lineno > previous.end_lineno + 1:
                    continue

                yield f"{path}:{result.lineno}: Separate the return after several steps with a blank line."


def linked_clause_errors(source: bytes, path: str):
    """Only clause keywords at the start of a logical line can continue a statement."""
    at_start = True
    separated = False
    for token in tokenize.tokenize(io.BytesIO(source).readline):
        if token.type == tokenize.NEWLINE:
            at_start = True
            separated = False
        elif token.type == tokenize.NL:
            if at_start and not token.line.strip():
                separated = True
        elif token.type in (tokenize.ENCODING, tokenize.INDENT, tokenize.DEDENT, tokenize.COMMENT):
            continue
        else:
            if (
                at_start
                and separated
                and token.type == tokenize.NAME
                and token.string in {"else", "elif", "except", "finally"}
            ):
                yield f"{path}:{token.start[0]}: Remove the blank line before {token.string}."
            at_start = False


def source_errors(source: bytes, path: str):
    tree = ast.parse(source, filename=path)
    yield from constant_errors(tree, path)
    yield from paragraph_errors(tree, path)
    yield from linked_clause_errors(source, path)
    for node in ast.walk(tree):
        if isinstance(node, ast.IfExp):
            yield (
                f"{path}:{node.lineno}:{node.col_offset + 1}: "
                "Replace the conditional expression with an explicit if/else or a guard clause."
            )


def sources(root: Path):
    paths = python_paths(root, "ls-files", "--cached", "--others", "--exclude-standard")
    for path in sorted(paths):
        file = root
        for part in Path(path).parts:
            file /= part
            if file.is_symlink():
                raise ValueError(
                    f"{path}:1: Remove the symlink at {file.relative_to(root)} "
                    "before checking or formatting Python."
                )
        if file.is_file():
            yield path


def violations(root: Path) -> list[str]:
    errors = []
    for path in sources(root):
        errors.extend(source_errors((root / path).read_bytes(), path))

    return errors


def run_ruff(root: Path, action: str) -> int:
    """Pass the same explicit Git inventory to Ruff, including tracked files in ignored folders."""
    options = {
        "lint": ["check"],
        "format-check": ["format", "--check"],
        "fix": ["check", "--fix"],
        "format": ["format"],
    }
    command = [
        sys.executable,
        "-I",
        "-m",
        "ruff",
        *options[action],
        "--config",
        "pyproject.toml",
        "--",
    ]
    paths = [str(root / name) for name in sources(root)]
    result = 0
    for start in range(0, len(paths), 100):
        batch = paths[start : start + 100]
        status = subprocess.run([*command, *batch], cwd=root / "backend").returncode
        if status:
            result = status

    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ruff", choices=["lint", "format-check", "fix", "format"])
    args = parser.parse_args()
    try:
        if args.ruff:
            return run_ruff(ROOT, args.ruff)
        errors = violations(ROOT)
    except SyntaxError as error:
        parser.exit(1, f"{error.filename}:{error.lineno}: {error.msg}\n")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Could not verify Python readability: {error}\n")

    for message in errors:
        print(message, file=sys.stderr)

    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
