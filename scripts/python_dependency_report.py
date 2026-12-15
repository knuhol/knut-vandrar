"""Read exact package versions from a pip install and its isolated builds."""

import json
import re
import sys
from importlib.metadata import distributions
from pathlib import Path
from urllib.parse import quote, urlsplit


def package_url(name: str, version: str) -> str:
    normalized_name = re.sub(r"[-_.]+", "-", name).lower()
    return f"pkg:pypi/{quote(normalized_name, safe='')}@{quote(version, safe='')}"


def collect(directory: Path) -> dict:
    report = json.loads((directory / "pip-install.json").read_text())
    if report["version"] != "1":
        raise ValueError("Unsupported pip installation report version.")

    installed = {}
    built_from_source = False
    for package in report["install"]:
        metadata = package["metadata"]
        download = package["download_info"]
        if not urlsplit(download["url"]).path.endswith(".whl"):
            built_from_source = True
        if download.get("dir_info", {}).get("editable"):
            # The editable entry is this repository, so it has no PyPI version to report.
            continue
        purl = package_url(metadata["name"], metadata["version"])
        relationship = "indirect"
        if package["requested"]:
            relationship = "direct"
        installed[purl] = {"package_url": purl, "relationship": relationship}

    build = {}
    # Read site-packages roots, including pip's normal and overlay prefixes. A recursive
    # metadata walk would also count vendored copies inside packages such as setuptools.
    roots = (
        "pip-build-env-*/lib/python*/site-packages",
        "pip-build-env-*/*/lib/python*/site-packages",
    )
    for pattern in roots:
        for packages in directory.glob(pattern):
            for package in distributions(path=[str(packages)]):
                purl = package_url(package.metadata["Name"], package.version)
                build[purl] = {"package_url": purl, "scope": "development"}

    if not installed:
        raise ValueError("The pip report contains no installed distributions.")
    if built_from_source and not build:
        raise ValueError(
            "Pip built from source but no isolated build dependencies were captured."
        )
    return {"installed": installed, "build": build}


if __name__ == "__main__":
    print(json.dumps(collect(Path(sys.argv[1])), sort_keys=True, separators=(",", ":")))
