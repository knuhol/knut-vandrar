"""Show sanitized local service events without printing free-form messages or request URLs."""

import argparse
import collections
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVICES = (
    "postgres",
    "migrate",
    "backend",
    "frontend",
    "translation-worker",
)
HTTP = re.compile(
    r'(?:^|[\s"])(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) [^\s]+(?: HTTP/[\d.]+")? ([1-5]\d\d)\b'
)
EVENTS = (
    ("database system is ready to accept connections", "Database ready"),
    ("database system is shut down", "Database stopped"),
    ("Application startup complete", "API ready"),
    ("Application shutdown complete", "API stopped"),
    ("Running upgrade ", "Applying migration"),
    ("Ready in ", "Frontend ready"),
    ("Reloading", "Reloader detected a change"),
    ("Traceback (most recent call last)", "Unhandled exception"),
)


def event(message):
    request = HTTP.search(message)
    if request:
        return f"HTTP {request[1]} {request[2]}"

    for marker, label in EVENTS:
        if marker in message:
            return label

    return None


def show_events(lines, selected):
    counts = collections.Counter()
    for line in lines:
        prefix, separator, message = line.partition("|")
        if not separator:
            continue

        service = next(
            (name for name in selected if re.fullmatch(rf"{name}(?:-\d+)?", prefix.strip())),
            None,
        )
        if service:
            label = event(message)
            if label:
                print(f"{service}  {label}", flush=True)
            else:
                counts[service] += 1

    for service, count in sorted(counts.items()):
        print(f"{service}  {count} other log entries withheld")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--follow", action="store_true", help="stream events until interrupted")
    parser.add_argument("service", nargs="?", choices=SERVICES)
    args = parser.parse_args()

    if args.service:
        selected = [args.service]
    else:
        selected = SERVICES

    command = [
        str(ROOT / "scripts/compose.sh"),
        "logs",
        "--no-color",
        "--tail=50",
    ]
    if args.follow:
        command.append("--follow")
    command.extend(selected)
    if args.follow:
        with subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, errors="replace"
        ) as process:
            try:
                show_events(process.stdout, selected)
            except KeyboardInterrupt:
                process.terminate()
                return
            status = process.wait()
    else:
        result = subprocess.run(command, capture_output=True, text=True, errors="replace")
        status = result.returncode
        if not status:
            show_events(result.stdout.splitlines(), selected)
    if status:
        parser.exit(
            1,
            "Could not read the bound local logs. Check make dev/status and the checkout binding.\n",
        )


if __name__ == "__main__":
    main()
