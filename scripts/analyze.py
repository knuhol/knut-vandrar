"""Report complexity, repeated code blocks and measured line coverage for a reviewed scope."""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
JAVASCRIPT = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}
GENERATED = ("frontend/src/generated/", "frontend/next-env.d.ts")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True)


def changed_lines(base, path):
    patch = git("diff", "--no-ext-diff", "--no-textconv", "--unified=0", base, "--", path)
    result = set()
    for start, count in re.findall(r"^@@ -[0-9,]+ \+(\d+)(?:,(\d+))? @@", patch, re.MULTILINE):
        result.update(range(int(start), int(start) + int(count or 1)))

    return result


def code_blocks(path):
    lines = (ROOT / path).read_text(encoding="utf-8").splitlines()
    start = 1
    for end, line in enumerate([*lines, ""], 1):
        if line.strip():
            continue
        if end - start >= 6:
            block = tuple(item.strip() for item in lines[start - 1 : end - 1])
            if sum(map(len, block)) >= 80 and any(re.search(r"\w\(", item) for item in block):
                yield start, end, block

        start = end + 1


def duplicates(files, selection):
    matches = {}
    for path in files:
        for start, end, block in code_blocks(path):
            touched = selection is None or any(
                n in selection.get(path, ()) for n in range(start, end)
            )
            matches.setdefault(block, []).append((path, start, touched))

    for group in matches.values():
        if len(group) > 1 and any(touched for _, _, touched in group):
            print("  " + ", ".join(f"{path}:{line}" for path, line, _ in group))


def check_json(args):
    result = subprocess.run(args, cwd=ROOT, text=True, stdout=subprocess.PIPE)
    if result.returncode:
        raise SystemExit(f"Analysis tool failed: {args[0]} (exit {result.returncode})")

    return json.loads(result.stdout)


def complexity(files):
    python = ROOT / "backend/.venv/bin/python"
    python_files = [path for path in files if Path(path).suffix == ".py"]
    if python_files:
        executable = sys.executable
        if python.exists():
            executable = str(python)

        results = check_json(
            [
                executable,
                "-m",
                "ruff",
                "check",
                "--select",
                "C901",
                "--output-format",
                "json",
                "--exit-zero",
                "--",
                *python_files,
            ]
        )
        for item in results:
            print(
                f"  {Path(item['filename']).relative_to(ROOT)}:{item['location']['row']} {item['message']}"
            )

    js_files = [path for path in files if Path(path).suffix in JAVASCRIPT]
    if js_files:
        results = check_json(
            [
                str(ROOT / "node_modules/.bin/eslint"),
                "--no-config-lookup",
                "--parser",
                "@typescript-eslint/parser",
                "--ext",
                ",".join(sorted(JAVASCRIPT)),
                "--rule",
                'complexity: ["warn", 10]',
                "--format",
                "json",
                "--",
                *js_files,
            ]
        )
        for item in results:
            for finding in item["messages"]:
                if finding.get("fatal"):
                    raise ValueError(f"Cannot parse {item['filePath']}:{finding['line']}")
                if finding.get("ruleId") == "complexity":
                    print(
                        f"  {Path(item['filePath']).relative_to(ROOT)}:{finding['line']} {finding['message']}"
                    )


def coverage(revision, component, selected):
    directory = ROOT / "coverage" / revision
    if component == "backend":
        filename = directory / "backend.json"
    else:
        filename = directory / "frontend/coverage-summary.json"
    if not filename.is_file():
        return None

    data = json.loads(filename.read_text())

    if component == "backend":
        entries = data["files"]
    else:
        entries = {key: val for key, val in data.items() if key != "total"}

    covered = total = 0
    for name, entry in entries.items():
        path = Path(name)
        if path.is_absolute():
            # Jest writes absolute paths. Reports can come from another worktree or runner.
            indexes = [i for i, part in enumerate(path.parts) if part == component]
            if not indexes:
                continue

            path = Path(*path.parts[indexes[-1] :])
        elif not path.parts or path.parts[0] != component:
            path = Path(component) / path
        if selected is not None and path.as_posix() not in selected:
            continue
        if component == "backend":
            covered += entry["summary"]["covered_lines"]
            total += entry["summary"]["num_statements"]
        else:
            covered += entry["lines"]["covered"]
            total += entry["lines"]["total"]

    return (covered, total)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base", help="Reviewed integration or dev commit/ref for the change report"
    )
    args = parser.parse_args()
    head = git("rev-parse", "HEAD").strip()
    base = None
    if args.base:
        requested = git(
            "rev-parse", "--verify", "--end-of-options", args.base + "^{commit}"
        ).strip()
        base = git("merge-base", head, requested).strip()

    files = sorted(
        p
        for p in git("ls-files", "-z").split("\0")
        if p
        and not p.startswith(GENERATED)
        and Path(p).suffix in JAVASCRIPT | {".py"}
        and (ROOT / p).is_file()
    )
    selected = None
    if base:
        touched = set(
            git("diff", "--name-only", "-z", "--diff-filter=ACMRT", base, "--").split("\0")
        )
        selected = {p: changed_lines(base, p) for p in files if p in touched}

    if selected is None:
        scope = files
    else:
        scope = sorted(selected)

    revisions = [head]
    title = f"Revision {head}"
    if base:
        revisions.insert(0, base)
        title += f" · merge base {base}"

    print(f"{title} · {len(scope)} source files")
    print("Functions with cyclomatic complexity above 10")
    complexity(scope)
    print("Repeated code blocks of at least six nonblank lines")
    duplicates(files, selected)
    print("Measured line coverage for the selected files")
    for revision in revisions:
        for component in ("backend", "frontend"):
            sample = coverage(revision, component, selected)
            if sample is None:
                result = "no sample; run make .coverage at this revision"
            else:
                hit, total = sample

                if total:
                    result = f"{hit}/{total} ({hit / total:.1%})"
                else:
                    result = "no measured lines in scope"

            print(f"  {revision[:10]} {component}: {result}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Analysis could not complete: {error}")
