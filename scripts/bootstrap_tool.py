"""Install the approved, checksummed CLI tools inside this checkout."""

import argparse
import hashlib
import os
import platform
import shutil
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSIONS = {"dotenvx": "2.38.2", "gitleaks": "8.30.1"}
# Each pair identifies the upstream release archive and the executable inside it.
# The executable digest also lets offline starts verify an existing install.
DOTENVX = {
    "darwin-amd64": (
        "755a9d9e3fb9e9545a08c40d45e9eb45e114d0449a988fca3d13841018a914f2",
        "68f7c4a91ba8110f1e8ee75b1b0872cae6b6dd330617b0ca8e19899f8c5fdc18",
    ),
    "darwin-arm64": (
        "ea9e44fb45aa1726a9ef4be13a553070f634a7487f850e0d88bc5bca10332f86",
        "abd450a6e228bd3cd78775cb416824f1fe8d772daa75a44ae0f64786976eee7b",
    ),
    "linux-amd64": (
        "37d8e26600b707e4ec450b1ab57571159f6ac39be736b04886a0fcc66527a1bb",
        "80646dcba2838ff9885ef012459e25140f67a4c49e7c3cb9b6ca0caeb4d7fe94",
    ),
    "linux-arm64": (
        "cb0bb6e4cf3ff5ae7be8489d91ee14d1db302be20c531bfc4e18e5ff9207be3b",
        "db6dc7768ea5f45a0d1559d74b096a6099ff2bfab741d271f3a9ce080e22c62c",
    ),
}


GITLEAKS = {
    "darwin-amd64": (
        "dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709",
        "cee01fea7173f1b779dff188e1c26ecbcb4027d394acc573b23aaf0be260e291",
    ),
    "darwin-arm64": (
        "b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5",
        "ba52fb1bfabbcde42f032afad3d6e0b19dff8ed105229a16e7caa338bbc0e84f",
    ),
    "linux-amd64": (
        "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
        "88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509",
    ),
    "linux-arm64": (
        "e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080",
        "00e91bbe655bd7c47753e8cfe61cb76ea1a5d7e7702fe161ee40102b46b3823b",
    ),
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def install(root, tool="dotenvx"):
    arch = {"x86_64": "amd64", "aarch64": "arm64"}.get(platform.machine(), platform.machine())
    target = f"{platform.system().lower()}-{arch}"

    if tool == "dotenvx":
        checksums = DOTENVX
    else:
        checksums = GITLEAKS

    version = VERSIONS[tool]
    if target not in checksums:
        raise ValueError(f"No approved {tool} distribution for {target}.")

    archive_digest, binary_digest = checksums[target]
    directory = root / ".tools" / tool / version / target
    executable = directory / tool
    if executable.is_file() and not executable.is_symlink() and digest(executable) == binary_digest:
        if not os.access(executable, os.X_OK):
            executable.chmod(0o755)

        return executable

    directory.mkdir(parents=True, exist_ok=True)
    if tool == "dotenvx":
        name = f"dotenvx-{version}-{target}.tar.gz"
        member = "./dotenvx"
    else:
        platform_name = target.replace("-", "_").replace("amd64", "x64")
        name = f"gitleaks_{version}_{platform_name}.tar.gz"
        member = "gitleaks"

    url = f"https://github.com/{tool}/{tool}/releases/download/v{version}/{name}"
    # A failed or interrupted download never becomes the executable used by other commands.
    with tempfile.TemporaryDirectory(dir=directory) as staging:
        archive = Path(staging) / name
        with urllib.request.urlopen(url, timeout=60) as response, archive.open("xb") as out:
            shutil.copyfileobj(response, out)
        if digest(archive) != archive_digest:
            raise ValueError(f"Unexpected checksum for {name}.")

        candidate = Path(staging) / tool
        with tarfile.open(archive, "r:gz") as package:
            entry = package.getmember(member)
            if not entry.isfile():
                raise ValueError(f"The {tool} executable is missing from the release.")

            with package.extractfile(entry) as src, candidate.open("xb") as out:
                shutil.copyfileobj(src, out)
        if digest(candidate) != binary_digest:
            raise ValueError(f"The extracted {tool} binary failed verification.")

        candidate.chmod(0o755)
        os.replace(candidate, executable)

    return executable


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool", choices=sorted(VERSIONS))
    args = parser.parse_args()
    try:
        print(install(ROOT, args.tool))
    except (OSError, KeyError, ValueError, tarfile.TarError) as error:
        sys.exit(f"Tool bootstrap: {error}")
