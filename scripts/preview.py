"""Operate one persistent local preview per Linear feature branch."""

import argparse
import fcntl
import json
import os
import re
import secrets
import signal
import socket
import subprocess
import sys
from contextlib import ExitStack, contextmanager
from pathlib import Path

from config import load
from local_storage import local_project
from preview_activity import unarchived_session, worktree_in_use
from preview_linear import ready_issue, start_issue
from preview_seed import ROOT, clone_media, docker, seed

ISSUE_ID = re.compile(r"KV-[1-9][0-9]*")
DEFAULT_MODEL = "gpt-6.2-sol"
REPO = "knuhol/knut-vandrar"
READY_FILE = ".env.preview-ready"
LEGACY_PASSWORD_FILE = ".env.preview-password"
SESSION_LOCK = ".env.preview-session"
MEDIA_PATH = "backend/.media"
PENDING_SEED = ".preview-seed.dump"
PR_FIELDS = "state,baseRefName,headRefName,headRefOid,isCrossRepository"
DISPOSABLE_PATHS = (
    ".env",
    READY_FILE,
    LEGACY_PASSWORD_FILE,
    SESSION_LOCK,
    MEDIA_PATH,
    "frontend/.preview",
    ".tools",
)

DISPOSABLE_DIRECTORIES = (
    ".idea",
    ".ruff_cache",
    "backend/.mypy_cache",
    "backend/.pytest_cache",
    "backend/.ruff_cache",
    "backend/.venv",
    "backend/build",
    "backend/src/knut_vandrar_backend.egg-info",
    "frontend/.next",
    "node_modules",
)


class RemovalError(Exception):
    """The preview removal could not complete."""


def git(*args, cwd=ROOT):
    return subprocess.check_output(["git", *args], cwd=cwd, text=True).strip()


def require_preview_support(checkout):
    if not (checkout / "docker-compose.preview.yml").is_file():
        raise ValueError(
            "This branch predates preview support. Bring the branch up to date from dev."
        )


def compose(checkout, *args, **kwargs):
    require_preview_support(checkout)
    return subprocess.run(
        [str(checkout / "scripts/compose.sh"), *args],
        cwd=checkout,
        check=True,
        **kwargs,
    )


def worktree_branch(checkout):
    if checkout != checkout.resolve() or git("rev-parse", "--show-toplevel", cwd=checkout) != str(
        checkout
    ):
        raise ValueError(f"{checkout} is not a preview worktree.")
    if git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=checkout) != git(
        "rev-parse", "--path-format=absolute", "--git-common-dir"
    ):
        raise ValueError(f"{checkout} belongs to a different repository.")

    return git("symbolic-ref", "--short", "HEAD", cwd=checkout)


def ensure_worktree(checkout, branch):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._/-]*", branch) or branch in {
        "dev",
        "main",
    }:
        raise ValueError("Linear did not provide a valid feature branch.")
    git("check-ref-format", f"refs/heads/{branch}")
    if checkout.exists():
        if worktree_branch(checkout) != branch:
            raise ValueError(
                "The existing preview has a different branch. Its worktree was preserved."
            )
        return

    git("fetch", "origin")
    branches = git(
        "for-each-ref",
        "--format=%(refname)",
        f"refs/heads/{branch}",
        f"refs/remotes/origin/{branch}",
    ).splitlines()
    if f"refs/heads/{branch}" in branches:
        git("worktree", "add", checkout, branch)
    elif f"refs/remotes/origin/{branch}" in branches:
        raise ValueError(
            f"Review origin/{branch} and create its local tracking branch before launching a preview."
        )
    else:
        git("worktree", "add", "-b", branch, checkout, "origin/dev")


def settings(checkout):
    values = load(checkout, "local", {})
    if values.get("KV_PREVIEW") != "1":
        raise ValueError(f"{checkout} does not have a managed preview .env.")

    return values


def allocate_ports(workspace):
    reserved = set()
    for path in workspace.glob("kv-*/.env"):
        values = settings(path.parent)
        reserved.update(int(values[name]) for name in ("FRONTEND_PORT", "BACKEND_PORT"))

    with ExitStack() as stack:
        ports = []
        while len(ports) < 2:
            listener = stack.enter_context(socket.socket())
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
            if port not in reserved:
                ports.append(port)

    return ports


def configure(checkout):
    path = checkout / ".env"
    if path.exists() or path.is_symlink():
        values = settings(checkout)
        with path.open("a") as stream:
            for name in ("EDITORIAL_BINDING_KEY", "API_ACCESS_PROXY_SECRET"):
                if name not in values:
                    stream.write(f"\n{name}={secrets.token_urlsafe(32)}\n")

        return
    if (checkout / READY_FILE).exists() or (checkout / MEDIA_PATH).exists():
        raise ValueError("Restore this preview's missing .env before continuing.")

    frontend, backend = allocate_ports(checkout.parent)
    with path.open("x") as stream:
        stream.write(
            "KV_PREVIEW=1\n"
            f"FRONTEND_PORT={frontend}\n"
            f"BACKEND_PORT={backend}\n"
            "POSTGRES_DATABASE=knut_preview\n"
            "POSTGRES_USER=knut\n"
            f"POSTGRES_PASSWORD={secrets.token_urlsafe(32)}\n"
            f"EDITORIAL_BINDING_KEY={secrets.token_urlsafe(32)}\n"
            f"API_ACCESS_PROXY_SECRET={secrets.token_urlsafe(32)}\n"
            f"API_WRITE_TOKEN={secrets.token_urlsafe(32)}\n"
            "SITE_URL=http://localhost:${FRONTEND_PORT}\n"
            "NEXT_PUBLIC_API_URL=http://localhost:${BACKEND_PORT}\n"
            "ADMIN_ORIGIN=${SITE_URL}\n"
            "CORS_ORIGINS=${SITE_URL}\n"
        )


def prepare_database(checkout, pending_seed):
    project = local_project(checkout, preview=True)
    docker(
        "volume",
        "create",
        "--label",
        f"com.docker.compose.project={project}",
        "--label",
        "com.docker.compose.volume=postgres_data_v18",
        project + "_postgres_data_v18",
        stdout=subprocess.DEVNULL,
    )
    compose(checkout, "up", "--detach", "--wait", "postgres")
    command = [
        "exec",
        "-T",
        "postgres",
        "sh",
        "-ec",
        'exec "$@" -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
        "preview-postgres",
    ]
    result = compose(
        checkout,
        *command,
        "psql",
        "-XAt",
        "-c",
        "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'",
        text=True,
        stdout=subprocess.PIPE,
    )
    if result.stdout.strip() == "0":
        with pending_seed.open("rb") as source:
            compose(
                checkout,
                *command,
                "pg_restore",
                "--single-transaction",
                "--no-owner",
                "--no-privileges",
                stdin=source,
            )
    else:
        # A previous attempt can exit after the restore transaction and before writing the flag.
        revision = compose(
            checkout,
            *command,
            "psql",
            "-XAt",
            "-c",
            "SELECT version_num FROM public.alembic_version",
            text=True,
            stdout=subprocess.PIPE,
        )
        if not revision.stdout.strip():
            raise ValueError(
                "The preview database has tables but no migration revision. It was preserved."
            )
    (checkout / READY_FILE).touch()


def start(checkout):
    worktree_branch(checkout)
    require_preview_support(checkout)
    configure(checkout)
    media = checkout / MEDIA_PATH
    pending_seed = media / PENDING_SEED
    if not (checkout / READY_FILE).exists():
        if not media.exists():
            clone_media(seed(checkout.parent), media, PENDING_SEED)
        if not pending_seed.is_file():
            raise ValueError(
                "This preview has media without a pending seed. Its data was preserved."
            )
        compose(checkout, "setup")
        prepare_database(checkout, pending_seed)

    pending_seed.unlink(missing_ok=True)
    compose(checkout, "up", "--detach", "--wait")
    (checkout / LEGACY_PASSWORD_FILE).unlink(missing_ok=True)
    values = settings(checkout)
    print(f"Preview: {values['SITE_URL']}", flush=True)
    print(f"Admin:   {values['ADMIN_ORIGIN']}/admin")
    print(f"API:     {values['NEXT_PUBLIC_API_URL']}")

    return values["SITE_URL"]


def preview_worktrees(workspace):
    return [
        checkout
        for checkout in sorted(workspace.glob("kv-*"))
        if ISSUE_ID.fullmatch(checkout.name.upper()) and (checkout / ".git").is_file()
    ]


def list_previews(workspace):
    for checkout in preview_worktrees(workspace):
        branch = worktree_branch(checkout)
        print(f"\n{checkout.name.upper()}  {branch}  {checkout}")
        if (checkout / READY_FILE).exists():
            print(settings(checkout)["SITE_URL"], flush=True)
            compose(
                checkout,
                "ps",
                "--all",
                "--format",
                "table {{.Service}}\t{{.State}}\t{{.Ports}}",
            )
        elif (checkout / ".env").exists():
            print("Provisioning incomplete.")


def disposable_ignored_path(checkout, path):
    if path in DISPOSABLE_PATHS or path.endswith("/__pycache__"):
        return True
    if path in {"frontend/next-env.d.ts", "frontend/tsconfig.tsbuildinfo"}:
        artifact = checkout / path
        return not artifact.is_symlink() and artifact.is_file()
    for directory in DISPOSABLE_DIRECTORIES:
        if path == directory or path.startswith(f"{directory}/"):
            artifact = checkout / directory
            return not artifact.is_symlink() and artifact.is_dir()

    return False


def removal_ref(checkout):
    branch = worktree_branch(checkout)
    if not (checkout / ".env").exists() and (
        (checkout / READY_FILE).exists() or (checkout / MEDIA_PATH).exists()
    ):
        raise ValueError("Restore this preview's missing .env before continuing.")
    sha = git("rev-parse", "HEAD", cwd=checkout)
    if (checkout / git("rev-parse", "--git-path", "locked", cwd=checkout)).exists():
        raise ValueError("The Git worktree is locked.")
    # Matching mode keeps explicitly ignored directories grouped without hiding bytecode
    # inside a parent directory that is not itself ignored.
    status = subprocess.check_output(
        [
            "git",
            "--no-optional-locks",
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=all",
            "--ignored=matching",
        ],
        cwd=checkout,
    )
    changes = []
    ignored = []
    for entry in status.split(b"\0"):
        if not entry:
            continue
        code, path = os.fsdecode(entry[:2]), os.fsdecode(entry[3:]).rstrip("/")
        if code != "!!":
            changes.append(f"  {code} {path!r}")
        elif not disposable_ignored_path(checkout, path):
            ignored.append(f"  {path!r}")

    details = []
    if changes:
        details.extend(["Local changes (Git status and path):", *changes])
    if ignored:
        details.extend(["Ignored paths outside cleanup policy:", *ignored])
    if details:
        raise ValueError("\n".join(details))

    # Git reports the ignored .idea directory as one entry, hiding any shelved edits.
    shelf = checkout / ".idea/shelf"
    if shelf.is_symlink() or (shelf.exists() and (not shelf.is_dir() or any(shelf.iterdir()))):
        raise ValueError("Shelved edits in .idea/shelf. Move or resolve them before removal.")

    for name in (".media-pins", ".media-staging"):
        path = checkout / MEDIA_PATH / name
        if path.exists() and any(path.iterdir()):
            raise ValueError(
                f"Protected or staged media in {path.relative_to(checkout)}. Move or resolve it before removal."
            )

    return branch, sha


def github_pr(*args, fields=PR_FIELDS):
    result = subprocess.run(
        ["gh", "pr", *args, "--repo", REPO, "--json", fields],
        capture_output=True,
        text=True,
        check=True,
        timeout=10,
    )
    data = json.loads(result.stdout)
    if args[0] == "list":
        if not isinstance(data, list) or not all(isinstance(pull, dict) for pull in data):
            raise ValueError("GitHub returned an invalid PR list.")
    elif not isinstance(data, dict):
        raise ValueError("GitHub returned an invalid PR.")

    return data


def matches_merged_pr(pull, branch, sha):
    return (
        pull.get("state") == "MERGED"
        and pull.get("baseRefName") == "dev"
        and pull.get("isCrossRepository") is False
        and pull.get("headRefName") == branch
        and pull.get("headRefOid") == sha
    )


def remove(checkout, pr, *, stop_services=False):
    env_file = checkout / ".env"
    had_settings = env_file.exists()
    branch, sha = removal_ref(checkout)
    if not matches_merged_pr(github_pr("view", str(pr)), branch, sha):
        raise ValueError(
            "The supplied PR must be merged into dev from this exact branch and commit."
        )

    with preview_session(checkout):
        running = require_inactive(checkout, allow_running_services=stop_services)
        has_settings = env_file.exists()
        if not has_settings and (had_settings or running):
            raise RemovalError("Could not verify the preview configuration. Its .env disappeared.")

        step = "identify the preview stores"
        try:
            volumes = []
            if has_settings:
                settings(checkout)
                project = local_project(checkout, preview=True)
                volumes = docker(
                    "volume",
                    "ls",
                    "--quiet",
                    "--filter",
                    f"label=com.docker.compose.project={project}",
                    stdout=subprocess.PIPE,
                    text=True,
                ).stdout.splitlines()
                profiles = ()
                if stop_services:
                    profiles = ("--profile", "*")
                if running:
                    step = "stop the preview services"
                    compose(checkout, *profiles, "stop")
                    step = "verify the preview after stopping its services"
                    try:
                        if removal_ref(checkout) != (branch, sha):
                            raise ValueError(
                                "The preview branch or commit changed after confirmation."
                            )
                        require_inactive(checkout)
                    except ValueError as error:
                        raise RemovalError(f"Could not {step}. {error}") from error

                step = "remove the preview containers and local images"
                compose(checkout, *profiles, "down", "--rmi", "local")

            step = "remove the Git worktree"
            git("worktree", "remove", checkout)
            if volumes:
                step = "remove the Docker volumes"
                docker("volume", "rm", *volumes)
        except (OSError, KeyError, TypeError, subprocess.SubprocessError) as error:
            raise RemovalError(f"Could not {step}.") from error
    print(f"Removed the preview worktree and disposable stores. Kept {branch}.")


@contextmanager
def preview_session(checkout):
    with (checkout / SESSION_LOCK).open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("A launcher session is already using this worktree.") from None
        yield


def require_inactive(checkout, *, allow_running_services=False):
    running = False
    if (checkout / ".env").exists():
        project = local_project(checkout, preview=True)
        containers = docker(
            "ps",
            "--quiet",
            "--filter",
            f"label=com.docker.compose.project={project}",
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=5,
        ).stdout
        running = bool(containers.strip())
        if running and not allow_running_services:
            raise ValueError("The preview still has running containers.")
    if worktree_in_use(checkout):
        raise ValueError("A local process is using this worktree.")
    if unarchived_session(checkout):
        raise ValueError("A Codex session for this worktree is still unarchived.")

    return running


def offer_cleanup(workspace, requested=None):
    candidates = [path for path in preview_worktrees(workspace) if path not in {requested, ROOT}]
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        if requested is None:
            print("Run preview cleanup in an interactive terminal to review and confirm removal.")
        return

    stop_services = requested is None
    eligible = []
    for checkout in candidates:
        try:
            branch, sha = removal_ref(checkout)
        except ValueError as error:
            print(f"Skipping {checkout.name.upper()}. {error}", flush=True)
            continue
        except (OSError, subprocess.SubprocessError):
            print(
                f"Skipping {checkout.name.upper()}. Could not verify its worktree.",
                flush=True,
            )
            continue
        try:
            pulls = github_pr(
                "list",
                "--state",
                "merged",
                "--base",
                "dev",
                "--head",
                branch,
                fields=f"number,{PR_FIELDS}",
            )
            pr = next(
                (pull["number"] for pull in pulls if matches_merged_pr(pull, branch, sha)),
                None,
            )
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            print(
                "Skipping preview cleanup. GitHub merge status is unavailable.",
                flush=True,
            )
            return
        if pr is None:
            print(
                f"Skipping {checkout.name.upper()}. No exact merged PR into dev.",
                flush=True,
            )
            continue
        try:
            with preview_session(checkout):
                require_inactive(checkout, allow_running_services=stop_services)
        except ValueError as error:
            print(f"Skipping {checkout.name.upper()}. {error}", flush=True)
        except (OSError, KeyError, TypeError, subprocess.SubprocessError):
            print(
                f"Skipping {checkout.name.upper()}. Could not verify activity.",
                flush=True,
            )
        else:
            eligible.append((checkout, pr))

    if not eligible:
        if requested is None:
            print("No eligible merged previews.")
        return
    names = ", ".join(f"{checkout.name.upper()} (PR #{pr})" for checkout, pr in eligible)
    prompt = "Remove these merged previews and continue"
    if stop_services:
        prompt = "Stop services and remove these merged previews"
    try:
        answer = input(f"{prompt}? {names} [y/N] ")
    except EOFError:
        return
    if answer.strip().lower() not in {"y", "yes"}:
        return
    result = 0
    for checkout, pr in eligible:
        try:
            remove(checkout, pr, stop_services=stop_services)
        except ValueError as error:
            print(f"Skipping {checkout.name.upper()}. {error}", flush=True)
            result = 1
        except RemovalError as error:
            print(
                f"Stopped preview cleanup at {checkout.name.upper()}. {error}",
                flush=True,
            )
            return 1
        except (OSError, KeyError, TypeError, subprocess.SubprocessError):
            print(
                f"Stopped preview cleanup at {checkout.name.upper()}. Could not recheck the preview.",
                flush=True,
            )
            return 1

    return result


def launch(checkout, issue, url, args):
    env = os.environ.copy()
    env.pop("SSH_AUTH_SOCK", None)
    command = ["codex"]
    if args.resume:
        command.extend(["resume", "--last"])
    command.extend(
        [
            "-C",
            str(checkout),
            "-m",
            args.model,
            "-s",
            "workspace-write",
            "-a",
            "on-request",
            "-c",
            f"model_reasoning_effort={json.dumps(args.effort)}",
        ]
    )
    if not args.resume:
        context = "\nDocumentation-only worktree. Use the applicable repository checks.\n"
        if url:
            context = (
                f"\nAssigned managed preview worktree: {checkout}\n"
                f"Acceptance URL: {url}\n"
                "Develop and verify in this preview. Start services, inspect logs, and apply "
                "branch migrations as needed. Exercise the changed behavior in a real headless "
                "browser with an isolated profile, then share the preview URL for owner acceptance. "
                "Keep the preview and its stores through acceptance, PR review, and merge. "
                "Never use the owner's ordinary local stack for feature verification, create "
                "a competing environment, or launch another Codex session.\n"
            )
        command.append(
            f"Implement {issue['identifier']} — {issue['title']}. Follow AGENTS.md. "
            f"Use this worktree for implementation and verification. {issue['url']}\n"
            f"{context}\n"
            f"{issue['description']}"
        )

    with subprocess.Popen(command, env=env) as process:
        try:
            return process.wait()
        except KeyboardInterrupt:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action",
        choices=["codex", "start", "stop", "list", "remove", "refresh", "cleanup"],
    )
    parser.add_argument("issue", nargs="?", default="")
    parser.add_argument("--docs", action="store_true")
    parser.add_argument("--pr")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument(
        "--effort", default="high", choices=["low", "medium", "high", "xhigh", "max"]
    )
    args = parser.parse_args()
    linear_key = os.environ.pop("LINEAR_API_KEY", None)
    if args.action == "cleanup" and (args.issue or args.pr is not None):
        parser.error("Use remove with an issue and PR number to select a single preview.")
    if args.action not in {"list", "refresh", "cleanup"} and not ISSUE_ID.fullmatch(args.issue):
        parser.error("Use a Linear issue identifier such as KV-53.")
    if args.action == "remove" and (not args.pr or not args.pr.isdecimal()):
        parser.error("Removal requires the merged PR number.")
    os.umask(0o077)
    workspace = (
        Path(os.environ.get("KV_PREVIEW_HOME") or "~/projects/knut-vandrar-previews")
        .expanduser()
        .resolve()
    )
    checkout = workspace / args.issue.lower()
    probe = workspace.parent
    if workspace.exists():
        probe = workspace
    enclosing_checkout = subprocess.run(
        ["git", "-C", str(probe), "rev-parse", "--show-toplevel"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    if enclosing_checkout.returncode == 0:
        parser.error("Keep the preview workspace outside Git checkouts.")

    workspace.mkdir(mode=0o700, exist_ok=True)
    if workspace.stat().st_uid != os.getuid() or workspace.stat().st_mode & 0o077:
        parser.error("The preview workspace must be private and owned by the current user.")

    with (workspace / ".lock").open("a") as lock, ExitStack() as lifetime:
        lock_mode = fcntl.LOCK_EX
        if args.action == "cleanup":
            lock_mode |= fcntl.LOCK_NB
        try:
            fcntl.flock(lock, lock_mode)
        except BlockingIOError:
            raise ValueError(
                "Another preview command is using the workspace. Retry cleanup after it exits."
            ) from None
        if args.action == "codex":
            existing = checkout.exists()
            if args.resume and not existing:
                raise ValueError(f"{args.issue} has no preview worktree to resume.")
            issue = ready_issue(args.issue, linear_key, existing=existing)
            subprocess.run(["codex", "login", "status"], check=True)
            ensure_worktree(checkout, issue["branchName"])
            lifetime.enter_context(preview_session(checkout))
            offer_cleanup(workspace, checkout)
            url = None
            if not args.docs:
                url = start(checkout)
            start_issue(issue, linear_key)
        elif args.action == "start":
            start(checkout)
        elif args.action == "stop":
            worktree_branch(checkout)
            settings(checkout)
            compose(checkout, "down")
        elif args.action == "list":
            list_previews(workspace)
        elif args.action == "remove":
            remove(checkout, args.pr)
        elif args.action == "refresh":
            seed(workspace, refresh=True)
        elif args.action == "cleanup":
            return offer_cleanup(workspace)

        if args.action == "codex":
            # Keep the worktree lease during Codex, and let other previews use the launcher.
            fcntl.flock(lock, fcntl.LOCK_UN)

            return launch(checkout, issue, url, args)


def interrupt(_signal, _frame):
    raise KeyboardInterrupt


if __name__ == "__main__":
    signal.signal(signal.SIGHUP, interrupt)
    signal.signal(signal.SIGTERM, interrupt)
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit("Preview interrupted. Use the same command to continue.")
    except (ValueError, RemovalError) as error:
        sys.exit(f"Preview: {error}")
    except (OSError, subprocess.CalledProcessError):
        sys.exit("Preview command failed. Check the preceding diagnostics and the preview guide.")
