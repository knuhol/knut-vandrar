"""Verify an owner-gated deployment still corresponds to its live GitHub event."""

import json
import os
import re
import subprocess
import sys
from pathlib import Path


def release_target(event_name, event, repository, read_api):
    if event["repository"]["full_name"] != repository:
        raise ValueError("Unexpected event repository.")
    if event_name == "push" and event["ref"] == "refs/heads/main" and not event["deleted"]:
        environment, branch, revision = "prod", "main", event["after"]
    elif event_name == "pull_request":
        captured = event["pull_request"]
        current = read_api(f"pulls/{captured['number']}")
        for pr in (captured, current):
            if (
                pr["state"] != "open"
                or pr["head"]["repo"]["full_name"] != repository
                or pr["base"]["repo"]["full_name"] != repository
                or pr["head"]["ref"] != "dev"
                or pr["base"]["ref"] != "main"
                or pr["head"]["sha"] != captured["head"]["sha"]
            ):
                raise ValueError("Deployment requires the current open same-repository promotion.")
        environment, branch, revision = "dev", "dev", captured["head"]["sha"]
    else:
        raise ValueError("Event does not select a deployment.")
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("Invalid deployment revision.")
    if read_api(f"git/ref/heads/{branch}")["object"]["sha"] != revision:
        raise ValueError(f"{branch} has advanced. The queued deployment is stale.")

    return environment, revision


def main():
    repository = os.environ["GITHUB_REPOSITORY"]

    def read_api(path):
        return json.loads(subprocess.check_output(["gh", "api", f"repos/{repository}/{path}"]))

    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    target, revision = release_target(os.environ["GITHUB_EVENT_NAME"], event, repository, read_api)
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as outputs:
        outputs.write(f"target={target}\nrevision={revision}\n")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Deployment preflight failed: {error}")
