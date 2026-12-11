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
    "hikes.publication": {"fastapi.encoders.jsonable_encoder"},  # Existing publication payload.
    "media.backfill_gallery": {
        "fastapi.HTTPException",
        "api.image_uploads.reproduce_legacy_gallery_webp",
    },
    "media.covers": {"api.image_uploads.optimize_images"},
    "media.photos": {"api.image_uploads.optimize_images"},
    "tags.service": {
        "fastapi.HTTPException",
        "api.schemas.tag.MembershipAvailability",
        "api.schemas.tag.MembershipPreview",
        "api.schemas.tag.PublishedTag",
        "api.schemas.tag.RegistryItem",
        "api.schemas.tag.TagDefinition",
        "api.schemas.tag.TagGroupDefinition",
        "api.schemas.tag.TagGroupSummary",
        "api.schemas.tag.TagSummary",
        "api.schemas.tag.TagUsage",
        "api.schemas.tag.TagUsageSummary",
    },
    "tracking.connection": {"fastapi.HTTPException"},
    "tracking.discovery": {"fastapi.HTTPException"},
    "tracking.fixtures": {"fastapi.HTTPException"},
    "tracking.replay": {"fastapi.HTTPException"},
    "translations.lifecycle": {"fastapi.HTTPException"},
}


# Both deferred call paths predate domain consolidation; an eager import of these same
# symbols remains forbidden. The tag/media/tracking/etc. owners retire HTTP pins above.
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
        base = (
            resolve_name("." * node.level + (node.module or ""), self.package)
            if node.level
            else node.module
        )
        for alias in node.names:
            self.references.append((base + "." + alias.name, base, self.phase, node.lineno))

    def deferred(self, nodes, phase):
        before = self.phase
        self.phase = phase if before != "typing" else before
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
        module = ".".join(parts[:-1] if parts[-1] == "__init__" else parts)
        module_paths[module] = path
    graph = {name: set() for name in module_paths}
    observed = set()
    deferred = set()
    failures = []
    for module, path in module_paths.items():
        name = module.removeprefix(PACKAGE + ".")
        package = module if path.name == "__init__.py" else module.rpartition(".")[0]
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
            target = symbol if symbol in module_paths else base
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
