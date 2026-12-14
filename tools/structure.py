"""Compare immutable Git sources, then bind independent review decisions to both revisions."""

import argparse
import ast
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GENERATED = {
    "frontend/src/generated/openapi.ts",
    "frontend/src/icons/outlineAssets.generated.ts",
    "frontend/next-env.d.ts",
}
PYTHON = {".py", ".pyi"}
JAVASCRIPT = {".js", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs"}
LIMITS = {
    "file lines": 300,
    "function lines": 50,
    "statements": 30,
    "complexity": 10,
    "depth": 3,
    "parameters": 5,
}
RUFF_METRICS = {"C901": "complexity", "PLR0915": "statements", "PLR0913": "parameters"}
DEFINITIONS = (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
CONTROL = (
    ast.If,
    ast.Match,
    ast.Try,
    ast.TryStar,
    ast.With,
    ast.AsyncWith,
    ast.For,
    ast.AsyncFor,
    ast.While,
)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def commit(ref):
    return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()


def changed_sources(base, head):
    names = git("diff", "--no-renames", "--name-only", "-z", base, head).decode().split("\0")
    return sorted(
        path for path in names if path not in GENERATED and Path(path).suffix in PYTHON | JAVASCRIPT
    )


def read_sources(revision, names):
    """Read blobs only. Never import or execute a candidate's application code."""
    tracked = set(git("ls-tree", "-r", "--name-only", "-z", revision).decode().split("\0"))
    for name in names:
        if name in tracked:
            yield name, git("show", f"{revision}:{name}").decode()


def nesting(node, parent=None, level=0):
    if isinstance(node, (*DEFINITIONS, ast.Lambda)):
        return level

    if isinstance(node, CONTROL):
        continuation = (
            isinstance(node, ast.If)
            and isinstance(parent, ast.If)
            and node in parent.orelse
            and node.col_offset == parent.col_offset
        )
        if not continuation:
            level += 1

    deepest = level
    for child in ast.iter_child_nodes(node):
        deepest = max(deepest, nesting(child, node, level))

    return deepest


def python_symbols(code, path):
    tree = ast.parse(code, filename=path)
    entries = {}

    def visit(node, scope):
        if isinstance(node, DEFINITIONS):
            scope = f"{scope}.{node.name}"

        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            entries[node.lineno] = {
                "name": scope,
                "line": node.lineno,
                "fingerprint": hashlib.sha256(ast.dump(node).encode()).hexdigest(),
                "values": {
                    "function lines": node.end_lineno - node.lineno + 1,
                    "depth": max(nesting(part) for part in node.body),
                },
            }

        for child in ast.iter_child_nodes(node):
            visit(child, scope)

    visit(tree, "<file>")
    entries[0] = {
        "name": "<file>",
        "line": 1,
        "fingerprint": hashlib.sha256(ast.dump(tree).encode()).hexdigest(),
        "values": {"file lines": len(code.splitlines())},
    }

    return entries


def ruff_counts(folder, paths):
    """Use a zero reporting floor so a crossing includes its actual previous value."""
    command = [
        sys.executable,
        "-I",
        "-m",
        "ruff",
        "check",
        "--isolated",
        "--no-cache",
        "--ignore-noqa",
        "--exit-zero",
        "--output-format",
        "json",
        "--select",
        ",".join(RUFF_METRICS),
        "--config",
        "lint.mccabe.max-complexity=0",
        "--config",
        "lint.pylint.max-statements=0",
        "--config",
        "lint.pylint.max-args=0",
        "--",
        *paths,
    ]
    diagnostics = json.loads(subprocess.check_output(command, cwd=folder))
    for diagnostic in diagnostics:
        path = str(Path(diagnostic["filename"]).relative_to(folder.resolve()))
        line = diagnostic["location"]["row"]
        metric = RUFF_METRICS[diagnostic["code"]]
        count = re.search(r"\((\d+) > 0\)", diagnostic["message"])
        if not count:
            raise ValueError(f"{path}:{line}: Unrecognized Ruff measurement")

        yield path, line, metric, int(count[1])


def measure(revision, names):
    python = {}
    javascript = []

    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        for path, code in read_sources(revision, names):
            if Path(path).suffix in PYTHON:
                target = folder / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(code)
                python[path] = python_symbols(code, path)
            else:
                javascript.append({"path": path, "code": code})

        if python:
            for path, line, metric, count in ruff_counts(folder, python):
                python[path][line]["values"][metric] = count

    symbols = []
    for path, definitions in python.items():
        for key, entry in definitions.items():
            if key and "complexity" not in entry["values"]:
                raise ValueError(f"{path}:{key}: Ruff did not measure this function.")

            symbols.append({"path": path, **entry})

    if javascript:
        output = subprocess.check_output(
            ["node", ROOT / "tools/structure.mjs"], input=json.dumps(javascript).encode()
        )
        for source, definitions in zip(javascript, json.loads(output), strict=True):
            for entry in definitions:
                symbols.append({"path": source["path"], **entry})

    return symbols


def unique_symbols(symbols, key):
    groups = defaultdict(list)
    for symbol in symbols:
        groups[key(symbol)].append(symbol)

    return {key: items[0] for key, items in groups.items() if len(items) == 1}


def matching_symbols(before, after):
    """Reserve unique names in place before considering unambiguous syntax moves."""
    matches = {}
    used = set()
    for key in (lambda item: (item["path"], item["name"]), lambda item: item["fingerprint"]):
        originals = unique_symbols(before, key)
        candidates = unique_symbols(after, key)
        for identity in originals.keys() & candidates.keys():
            previous = originals[identity]
            current = candidates[identity]
            if id(previous) in used or id(current) in matches:
                continue

            matches[id(current)] = previous
            used.add(id(previous))

    for current in after:
        yield current, matches.get(id(current))


def compare(before, after):
    for symbol, previous in matching_symbols(before, after):
        for metric, value in symbol["values"].items():
            if value <= LIMITS[metric]:
                continue

            old = None
            if previous:
                old = previous["values"].get(metric, 0)
            identity = [
                symbol["path"],
                symbol["line"],
                symbol.get("start", 0),
                symbol["name"],
                metric,
                value,
            ]
            key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()[:16]
            yield {
                "id": key,
                "path": symbol["path"],
                "line": symbol["line"],
                "symbol": symbol["name"],
                "metric": metric,
                "before": old,
                "after": value,
                "requiresReview": old is None or value > old,
            }


def policy_changes(base, head):
    protected = {"tools/reviewed-policy.sha256"}
    for revision in (base, head):
        name = "tools/reviewed-policy.sha256"
        if git("ls-tree", revision, "--", name):
            manifest = git("show", f"{revision}:{name}").decode()
            protected.update(line.split("  ", 1)[1] for line in manifest.splitlines())

    changed = git("diff", "--name-only", "--no-renames", "-z", base, head).decode()
    for path in sorted(protected.intersection(changed.split("\0"))):
        yield {
            "id": f"policy:{path}",
            "path": path,
            "line": 1,
            "metric": "policy change",
            "requiresReview": True,
        }


def report(base, head):
    paths = changed_sources(base, head)
    before = measure(base, paths)
    after = measure(head, paths)

    return {
        "base": base,
        "head": head,
        "findings": [*compare(before, after), *policy_changes(base, head)],
    }


def preflight(measurements, evidence):
    for revision in ("base", "head"):
        if evidence.get(revision) != measurements[revision]:
            raise ValueError(f"Stale or missing {revision}. Refresh independent review.")

    if not evidence.get("reviewer", "").strip():
        raise ValueError("Identify the independent reviewer.")

    pending = {item["id"] for item in measurements["findings"] if item["requiresReview"]}
    for group in evidence["decisions"]:
        if group["decision"] not in {"keep", "measurement error"}:
            raise ValueError("Resolve requested revisions before integration.")
        if not group["reason"].strip() or not group["evidence"].strip():
            raise ValueError("Explain each disposition and identify supporting evidence.")
        for finding in group["ids"]:
            if finding not in pending:
                raise ValueError(f"Unknown, stale or duplicate review ID {finding}")
            pending.remove(finding)

    if pending:
        raise ValueError(f"Missing independent decisions for {sorted(pending)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--decisions", type=Path)
    args = parser.parse_args()
    measured = report(commit(args.base), commit(args.head))

    if args.decisions:
        preflight(measured, json.loads(args.decisions.read_text()))

    print(json.dumps(measured, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Structural review failed: {error}")
