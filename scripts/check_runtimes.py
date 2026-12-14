"""Check the host runtime pins before preparing checkout-local development tools."""

import argparse
import platform
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--docker", action="store_true", help="also require the Docker Compose plugin"
    )
    args = parser.parse_args()
    if Path.cwd() != ROOT:
        parser.exit(1, "Run this command from the repository root.\n")
    python_pin = (ROOT / ".python-version").read_text().strip()
    if platform.python_version() != python_pin:
        parser.exit(1, f"Use Python {python_pin} from .python-version.\n")
    node_pin = (ROOT / ".nvmrc").read_text().strip()
    try:
        version = subprocess.check_output(["node", "--version"], text=True).strip()
        if version != f"v{node_pin}":
            parser.exit(1, f"Use Node {node_pin} from .nvmrc (nvm use).\n")
        subprocess.run(["npm", "--version"], check=True, stdout=subprocess.DEVNULL)
        if args.docker:
            subprocess.run(["docker", "compose", "version"], check=True, stdout=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"Install the required command and retry: {exc}.\n")


if __name__ == "__main__":
    main()
