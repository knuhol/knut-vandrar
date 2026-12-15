"""Conservative, read-only activity checks before offering preview cleanup."""

import json
import os
import subprocess
from pathlib import Path
from threading import Timer


def worktree_in_use(checkout):
    result = subprocess.run(
        ["lsof", "-a", "-u", str(os.getuid()), "-d", "cwd", "-Fn"],
        capture_output=True,
        text=True,
        check=True,
        timeout=5,
    )
    paths = [Path(line[1:]) for line in result.stdout.splitlines() if line.startswith("n")]
    if result.stderr or not paths:
        raise ValueError("Could not check open working directories.")

    return any(path.is_relative_to(checkout) for path in paths)


def unarchived_session(checkout):
    # A separate app-server can inspect saved threads but cannot prove they are idle in Desktop.
    # Treat a matching unarchived thread as potentially in use.
    with subprocess.Popen(
        ["codex", "app-server", "--listen", "stdio://"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    ) as server:
        timer = Timer(8, server.kill)
        timer.start()

        def request(method, params=None, request_id=None):
            message = {"method": method}
            if params is not None:
                message["params"] = params
            if request_id is not None:
                message["id"] = request_id
            server.stdin.write(json.dumps(message) + "\n")
            server.stdin.flush()
            if request_id is None:
                return

            for line in server.stdout:
                reply = json.loads(line)
                if reply.get("id") == request_id:
                    if "result" in reply:
                        return reply["result"]
                    break
            raise ValueError("Could not verify the preview's Codex sessions.")

        try:
            request(
                "initialize",
                {
                    "clientInfo": {
                        "name": "preview_cleanup",
                        "title": "Preview cleanup",
                        "version": "1",
                    }
                },
                1,
            )
            request("initialized")
            result = request(
                "thread/list", {"cwd": str(checkout), "archived": False, "limit": 1}, 2
            )
            if not isinstance(result["data"], list):
                raise ValueError("Could not verify the preview's Codex sessions.")

            return bool(result["data"] or result["nextCursor"])
        finally:
            timer.cancel()
            if server.poll() is None:
                server.terminate()
