"""Build independent unpacked extensions and deterministic Store archives."""

import json
from argparse import ArgumentParser
from pathlib import Path
from shutil import copyfile
from zipfile import ZIP_STORED, ZipFile, ZipInfo

TOOLS = Path(__file__).resolve().parent
EXTENSIONS = ("garmin-connect-extension", "plotaroute-extension")
ASSET_TYPES = {".css", ".html", ".js", ".json", ".png", ".svg", ".txt"}


def assets(directory: Path, prefix: Path = Path()):
    for path in directory.rglob("*"):
        relative = path.relative_to(directory)
        if (
            path.is_file()
            and path.suffix in ASSET_TYPES
            and not any(part.startswith(".") for part in relative.parts)
        ):
            yield prefix / relative, path


def build(extension: str, output: Path):
    source = TOOLS / extension
    version = json.loads((source / "manifest.json").read_text())["version"]
    package = output / f"{extension}-{version}"
    package.mkdir()
    entries = dict(assets(source))
    entries.update(assets(TOOLS / "route-export-shared", Path("shared")))
    archive_path = output / f"{package.name}.zip"
    with ZipFile(archive_path, "x", ZIP_STORED) as archive:
        for name, path in sorted(entries.items()):
            destination = package / name
            destination.parent.mkdir(exist_ok=True, parents=True)
            copyfile(path, destination)
            entry = ZipInfo(name.as_posix())
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes())
    print(archive_path)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("extension", nargs="+", choices=EXTENSIONS)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    for name in args.extension:
        build(name, args.output)
