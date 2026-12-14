"""Check the Python module graph without importing the application or its configuration."""

import ast
from graphlib import CycleError, TopologicalSorter
from importlib.util import resolve_name
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "knut_vandrar_backend"
# The domain owners remove individual transport dependencies during B06/B07. Pin each
# symbol so importing a new HTTP dependency from the same existing module still fails.
HTTP_EXCEPTIONS = {
    "database.dependencies": {"fastapi.Request"},  # FastAPI dependency wiring, to move into HTTP.
    "tracking.connection": {"fastapi.HTTPException"},
}


# Both deferred call paths predate domain consolidation; an eager import of these same
# symbols remains forbidden.
DEFERRED_CYCLE_EXCEPTIONS = {
    ("hikes.metrics", "hikes.reconcile.HikeEvidence"),
    ("api.editing", "api.translations.field_read"),
}


class Imports(ast.NodeVisitor):
    def __init__(self, package):
        self.package = package
        self.phase = "eager"
        self.references = []

    def visit_Import(self, node):
        self.references.extend(
            (alias.name, alias.name, self.phase, node.lineno) for alias in node.names
        )

    def visit_ImportFrom(self, node):
        if node.level:
            base = resolve_name("." * node.level + (node.module or ""), self.package)
        else:
            base = node.module

        for alias in node.names:
            self.references.append((base + "." + alias.name, base, self.phase, node.lineno))

    def deferred(self, nodes, phase):
        before = self.phase

        if before != "typing":
            self.phase = phase
        else:
            self.phase = before

        for node in nodes:
            self.visit(node)

        self.phase = before

    def visit_FunctionDef(self, node):
        self.deferred(node.body, "deferred")

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_If(self, node):
        if ast.unparse(node.test) in ("TYPE_CHECKING", "typing.TYPE_CHECKING"):
            self.deferred(node.body, "typing")
            for item in node.orelse:
                self.visit(item)
        else:
            self.generic_visit(node)


def architecture(
    package_root, exceptions=HTTP_EXCEPTIONS, deferred_exceptions=DEFERRED_CYCLE_EXCEPTIONS
):
    module_paths = {}
    for path in package_root.rglob("*.py"):
        parts = path.relative_to(package_root.parent).with_suffix("").parts
        if parts[-1] == "__init__":
            parts = parts[:-1]

        module = ".".join(parts)
        module_paths[module] = path

    graph = {name: set() for name in module_paths}
    observed = set()
    deferred = set()
    failures = []
    for module, path in module_paths.items():
        name = module.removeprefix(PACKAGE + ".")

        if path.name == "__init__.py":
            package = module
        else:
            package = module.rpartition(".")[0]

        imports = Imports(package)
        imports.visit(ast.parse(path.read_text(), filename=str(path)))
        for symbol, base, phase, line in imports.references:
            local = symbol.removeprefix(PACKAGE + ".")
            http = local.split(".")[0] in ("api", "fastapi", "starlette") or (
                symbol.startswith(PACKAGE + ".") and local.split(".")[0] == "main"
            )
            if name.split(".")[0] not in ("api", "main") and http:
                observed.add((name, local))
                if local not in exceptions.get(name, set()):
                    failures.append(f"{name}:{line}: domain imports HTTP symbol {local}")

            if symbol in module_paths:
                target = symbol
            else:
                target = base
            if phase == "deferred" and (name, local) in deferred_exceptions:
                deferred.add((name, local))
            elif phase != "typing" and target in module_paths and target != module:
                graph[module].add(target)

    failures.extend(
        f"Remove obsolete deferred exception {name} -> {symbol}"
        for name, symbol in sorted(deferred_exceptions - deferred)
    )
    unused = {(name, symbol) for name, items in exceptions.items() for symbol in items} - observed
    failures.extend(
        f"Remove obsolete HTTP exception {name} -> {symbol}" for name, symbol in sorted(unused)
    )
    try:
        tuple(TopologicalSorter(graph).static_order())
    except CycleError as exc:
        failures.append("Runtime import cycle: " + " -> ".join(exc.args[1]))

    return sorted(failures)


if __name__ == "__main__":
    errors = architecture(ROOT / "backend/src" / PACKAGE)
    if errors:
        raise SystemExit("\n".join(errors))

    print("Python domain and import boundaries pass.")
