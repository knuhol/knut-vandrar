"""Keep runtime selection and dependency installation tied to the checked-in pins."""

import json
import re
import shlex
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
RUNTIME_FILES = {"node": ".nvmrc", "python": ".python-version"}


def check_setup(step: dict[str, object]) -> None:
    action = str(step.get("uses", "")).partition("@")[0]
    for runtime, path in RUNTIME_FILES.items():
        if action != f"actions/setup-{runtime}":
            continue

        inputs = step.get("with", {})
        version = f"{runtime}-version"
        if (
            not isinstance(inputs, dict)
            or version in inputs
            or inputs.get(f"{version}-file") != path
        ):
            raise ValueError(f"{action} must use {version}-file from {path}")


def check_install(command: str, folder: str) -> None:
    # Parse literal commands only. Expansion, wrappers and dynamic paths need review.
    for line in command.replace("\\\n", " ").splitlines():
        if "pip" not in line or "install" not in line:
            continue

        run = re.match(r"\s*RUN\s+(?:--\S+\s+)*(\[.*)", line, re.I)
        if run:
            check_command(json.loads(run[1]), folder)
            continue

        lexer = shlex.shlex(line, posix=True, punctuation_chars=";&|()")
        lexer.whitespace_split = True
        args: list[str] = []
        for word in lexer:
            if word.strip(lexer.punctuation_chars):
                args.append(word)
            else:
                check_command(args, folder)
                args = []
        check_command(args, folder)


def check_command(args: list[str], folder: str) -> None:
    for index, name in enumerate(args):
        executable = Path(name.lstrip("@-+")).name
        if not re.fullmatch(r"pip(?:3(?:\.\d+)?)?", executable):
            continue

        if "install" not in args[index + 1 :]:
            continue

        options = args[args.index("install", index + 1) + 1 :]
        if not constrained(options, folder):
            raise ValueError("Install Python dependencies with backend/constraints.txt")


def constrained(options: list[str], folder: str) -> bool:
    # Dependency parity verifies the constraint inside the requirements file.
    expected = {
        "-c": "backend/constraints.txt",
        "--constraint": "backend/constraints.txt",
        "-r": "backend/requirements.txt",
        "--requirement": "backend/requirements.txt",
    }
    for option, following in zip(options, [*options[1:], ""], strict=False):
        flag, _, attached = option.partition("=")
        if flag in expected and Path(folder, attached or following) == Path(expected[flag]):
            return True

    return False


def check_image(dockerfile: str, runtime: str) -> None:
    variable = f"{runtime.upper()}_VERSION"
    declarations = re.findall(rf"(?im)^\s*ARG\s+({variable}\b.*)$", dockerfile)
    stages = re.findall(r"(?im)^\s*FROM\s+(?:--\S+\s+)*(\S+)", dockerfile.replace("\\\n", " "))
    images = [stage.rsplit("/", 1)[-1] for stage in stages]
    references = [image for image in images if re.match(rf"{runtime}(?:[:@]|$)", image)]
    expected = f"{runtime}:${{{variable}}}"
    if (
        declarations != [variable]
        or not references
        or any(image != expected and not image.startswith(expected + "-") for image in references)
    ):
        raise ValueError(f"Derive the {runtime} image from {RUNTIME_FILES[runtime]}")


class RuntimeSources(unittest.TestCase):
    def test_workflows_use_the_runtime_files_and_constrained_installs(self):
        for workflow in (ROOT / ".github/workflows").glob("*.y*ml"):
            jobs = yaml.load(workflow.read_text(), Loader=yaml.BaseLoader)["jobs"]
            for job_name, job in jobs.items():
                for step in job.get("steps", []):
                    with self.subTest(workflow=workflow.name, job=job_name, step=step.get("name")):
                        check_setup(step)
                        check_install(step.get("run", ""), step.get("working-directory", ""))

    def test_images_and_host_tools_use_pinned_inputs(self):
        for project, runtime in (("frontend", "node"), ("backend", "python")):
            dockerfile = (ROOT / project / "Dockerfile").read_text()
            check_image(dockerfile, runtime)
            check_install(dockerfile, project)

        recipes = (ROOT / "Makefile").read_text().replace("\\\n", " ")
        for line in recipes.splitlines():
            folder = ""
            if line.strip().startswith("cd backend &&"):
                folder = "backend"
            check_install(line, folder)

    def test_literal_versions_and_unconstrained_installs_fail(self):
        for runtime, path in RUNTIME_FILES.items():
            variable = f"{runtime.upper()}_VERSION"
            pinned = f"ARG {variable}\nFROM {runtime}:${{{variable}}}-slim"
            for definition in (
                f"{pinned}\nFROM {runtime}",
                f"{pinned}\nFROM docker.io/library/{runtime}:latest",
                f"{pinned}\nFROM --platform=linux/amd64 library/{runtime}",
                f"{pinned}\nFROM {runtime}@sha256:example",
                f"ARG {variable}\nFROM {runtime}:latest",
                f"ARG {variable}=latest\nFROM {runtime}:${{{variable}}}-slim",
                f"ARG {variable}\nFROM {runtime}:${{{variable}}}-slim\nFROM {runtime}:latest",
            ):
                with self.subTest(definition=definition), self.assertRaisesRegex(ValueError, path):
                    check_image(definition, runtime)

            step = {"uses": f"actions/setup-{runtime}@fixture"}
            with self.assertRaisesRegex(ValueError, path):
                check_setup(step)
            with self.assertRaisesRegex(ValueError, path):
                check_setup(
                    step
                    | {"with": {f"{runtime}-version": "latest", f"{runtime}-version-file": path}}
                )

        check_install('RUN ["pip", "install", "-r", "requirements.txt"]', "backend")
        check_install("python -I -m pip install -c backend/constraints.txt -e backend", "")
        check_install("pip install --constraint=constraints.txt -e .", "backend")
        for command in (
            "pip install backend",
            "python -m pip --isolated install backend",
            "pip3.12 install backend",
            "pip3 --disable-pip-version-check install backend",
            "python -m pip install -c other.txt backend",
            "pip install first && pip install -c backend/constraints.txt second",
            "python -m pip install first; echo -c backend/constraints.txt",
            "/usr/bin/pip3 install first # -c backend/constraints.txt",
            "@pip install backend",
            "-pip install backend",
            "+@pip install backend",
            "(pip install backend)",
            'RUN ["pip", "install", "thing"]',
            'RUN --mount=type=cache,target=/root/.cache ["python", "-m", "pip", "install", "x"]',
        ):
            with (
                self.subTest(command=command),
                self.assertRaisesRegex(ValueError, "constraints.txt"),
            ):
                check_install(command, "")
