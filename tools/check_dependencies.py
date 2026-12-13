"""Verify direct pins and the application dependency closures used by both build contexts."""

import json
import re
import tomllib
from collections import deque
from importlib.metadata import PackageNotFoundError, distribution
from pathlib import Path, PurePosixPath

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name
from packaging.version import Version

ROOT = Path(__file__).resolve().parents[1]
NPM_GROUPS = ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def python_pins(lines, source):
    pins = {}
    for line in lines:
        req = Requirement(line)
        specs = list(req.specifier)
        require(
            len(specs) == 1
            and specs[0].operator == "=="
            and "*" not in specs[0].version
            and not req.url,
            f"{source}: {req.name} requires an exact version",
        )
        version = Version(specs[0].version)
        require(
            not version.is_prerelease and not version.is_devrelease,
            f"{source}: {req.name} must use a stable version",
        )
        name = canonicalize_name(req.name)
        require(name not in pins, f"{source}: duplicate {name}")
        pins[name] = req

    return pins


def python_dependencies(root, lookup=distribution):
    backend = root / "backend"
    metadata = tomllib.loads((backend / "pyproject.toml").read_text())
    project = metadata["project"]
    requirements = [
        line.strip()
        for line in (backend / "requirements.txt").read_text().splitlines()
        if line.strip() and not line.startswith("#")
    ]
    require(
        requirements.count("-c constraints.txt") == 1, "requirements.txt must apply constraints.txt"
    )
    requirements.remove("-c constraints.txt")
    runtime = python_pins(project["dependencies"], "project.dependencies")
    require(
        runtime == python_pins(requirements, "requirements.txt"),
        "Runtime requirements and pyproject.toml disagree",
    )
    build = python_pins(metadata["build-system"]["requires"], "build-system.requires")
    dev = python_pins(project["optional-dependencies"]["dev"], "project.optional-dependencies.dev")
    locked = python_pins(
        (
            line
            for line in (backend / "constraints.txt").read_text().splitlines()
            if line.strip() and not line.startswith("#")
        ),
        "constraints.txt",
    )
    for group in (runtime, build, dev):
        for name, requirement in group.items():
            require(
                name in locked and requirement.specifier == locked[name].specifier,
                f"{name}: direct pin and constraints.txt disagree",
            )

    # PEP 517 build dependencies have an isolated installation. Walk the installed app and
    # dev closure with each active extra and environment marker for this Python/platform.
    pending = deque(
        req
        for req in (*runtime.values(), *dev.values())
        if req.marker is None or req.marker.evaluate({"extra": ""})
    )
    walked = set()
    while pending:
        requirement = pending.popleft()
        name = canonicalize_name(requirement.name)
        require(
            name in locked
            and (locked[name].marker is None or locked[name].marker.evaluate({"extra": ""})),
            f"{name}: active dependency is missing from constraints.txt",
        )
        try:
            installed = lookup(name)
        except PackageNotFoundError:
            raise ValueError(
                f"{name}: active dependency is missing from this Python environment"
            ) from None
        require(
            installed.version in locked[name].specifier
            and installed.version in requirement.specifier,
            f"{name}: installed {installed.version} does not match {locked[name].specifier} and {requirement.specifier}",
        )
        for extra in {"", *requirement.extras}:
            if (name, extra) in walked:
                continue
            walked.add((name, extra))
            for dependency in installed.requires or ():
                child = Requirement(dependency)
                if child.marker is None or child.marker.evaluate({"extra": extra}):
                    pending.append(child)


def npm_resolution(packages, owner, name):
    for directory in (PurePosixPath(owner), *PurePosixPath(owner).parents):
        if directory.name == "node_modules":
            continue
        candidate = str(directory / "node_modules" / name)
        if candidate in packages:
            return candidate
    return None


def npm_manifest(manifest, packages, owner, description):
    require(owner in packages, f"{description}: missing workspace record")
    locked = packages[owner]
    for group in NPM_GROUPS:
        declared = manifest.get(group, {})
        require(locked.get(group, {}) == declared, f"{description}: {group} differs from manifest")
        for name, version in declared.items():
            require(
                re.fullmatch(
                    r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:\+[0-9A-Za-z.-]+)?",
                    version,
                ),
                f"{description}: {name} must use an exact stable version",
            )
            key = npm_resolution(packages, owner, name)
            if key is None and (
                group == "optionalDependencies"
                or (
                    group == "peerDependencies"
                    and manifest.get("peerDependenciesMeta", {}).get(name, {}).get("optional")
                )
            ):
                continue
            require(
                key and packages[key].get("version") == version,
                f"{description}: {name}@{version} is not locked",
            )


def npm_dependencies(root):
    def read(name):
        return json.loads((root / name).read_text())

    project, frontend = read("package.json"), read("frontend/package.json")
    workspace, standalone = (
        read(path)["packages"] for path in ("package-lock.json", "frontend/package-lock.json")
    )
    npm_manifest(project, workspace, "", "workspace root")
    npm_manifest(frontend, workspace, "frontend", "workspace frontend")
    npm_manifest(frontend, standalone, "", "standalone frontend")
    # Compare what the frontend resolves, not the physical hoisting paths or installed
    # platform binaries. npm ci may legitimately omit a platform-specific optional package.
    pending = deque([("frontend", "")])
    seen = set()
    while pending:
        workspace_path, standalone_path = pending.popleft()
        if (workspace_path, standalone_path) in seen:
            continue
        seen.add((workspace_path, standalone_path))

        workspace_package = workspace[workspace_path]
        standalone_package = standalone[standalone_path]
        label = standalone_path or "frontend"
        fields = (
            "version",
            "resolved",
            "integrity",
            "dependencies",
            "optionalDependencies",
            "peerDependencies",
            "peerDependenciesMeta",
            "os",
            "cpu",
            "libc",
        )
        for field in fields:
            require(
                workspace_package.get(field) == standalone_package.get(field),
                f"{label}: lockfile {field} differs",
            )

        names = set()
        for group in ("dependencies", "optionalDependencies", "peerDependencies"):
            names.update(standalone_package.get(group, {}))
        if standalone_path == "":
            names.update(standalone_package.get("devDependencies", {}))

        for name in sorted(names):
            workspace_child = npm_resolution(workspace, workspace_path, name)
            standalone_child = npm_resolution(standalone, standalone_path, name)
            peer = standalone_package.get("peerDependenciesMeta", {}).get(name, {})
            optional = name in standalone_package.get("optionalDependencies", {}) or peer.get(
                "optional"
            )
            if optional and not workspace_child and not standalone_child:
                continue

            require(
                workspace_child and standalone_child,
                f"{label}: dependency {name} missing from a lockfile",
            )
            pending.append((workspace_child, standalone_child))


if __name__ == "__main__":
    try:
        python_dependencies(ROOT)
        npm_dependencies(ROOT)
    except ValueError as exc:
        raise SystemExit(str(exc)) from None
    print("Dependency pins, installed Python closure and both frontend lockfile views agree.")
