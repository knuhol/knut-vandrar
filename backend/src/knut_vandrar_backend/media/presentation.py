"""A small line-oriented renderer for interactive terminals and durable logs."""

import os
import re
import sys
import termios
from collections.abc import Mapping
from dataclasses import dataclass
from textwrap import wrap
from threading import Event, Lock, Thread
from time import monotonic
from typing import IO, Self

from knut_vandrar_backend.media.progress import Meter, Progress

COLORS = {"success": "32", "warning": "33", "error": "31", "active": "36", "muted": "2"}
CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f]")


def size(value: int | float, *, exact: bool = False) -> str:
    amount = float(value)
    if amount < 1000:
        return f"{value:,.0f} B"

    index = 0
    units = ("B", "kB", "MB", "GB", "TB")
    while amount >= 1000 and index < len(units) - 1:
        amount /= 1000
        index += 1

    result = f"{amount:,.1f} {units[index]}"

    if exact:
        return f"{result} ({value:,.0f} bytes)"

    return result


def duration(seconds: float) -> str:
    if seconds < 60:
        return f"{seconds:.1f} s"

    minutes, second = divmod(int(seconds), 60)
    if minutes < 60:
        return f"{minutes} min {second:02d} s"

    hours, minute = divmod(minutes, 60)

    return f"{hours} h {minute:02d} min"


@dataclass
class Active:
    state: Progress
    started: float
    last_log: float
    rate_time: float
    rate_bytes: int = 0
    rate: float = 0


class Cancelled(Exception):
    """The operator declined a destructive action."""


class Reporter:
    def __init__(
        self, *, verbose: bool = False, stream: IO[str] | None = None, ssh_prompts: bool = False
    ):
        if stream is None:
            self.stream = sys.stderr
        else:
            self.stream = stream

        self.tty = self.stream.isatty() and os.environ.get("TERM", "") not in {
            "",
            "dumb",
            "unknown",
        }
        self.color = self.tty and not os.getenv("NO_COLOR")
        self.redraw = self.tty and not ssh_prompts
        self.ssh_prompts = ssh_prompts and self.stream.isatty()
        self.verbose = verbose
        self.started = monotonic()
        self.active: Active | None = None
        self.stage: str | None = None
        self.last_detail: str | None = None
        self.completed: list[str] = []
        self.remaining: str | None = None
        self.lock = Lock()
        self.pending_ssh_presence: set[IO[bytes]] = set()
        self.stop = Event()
        self.drawn = False
        self.thread = Thread(target=self._refresh, daemon=True)

    def __enter__(self) -> Self:
        self.thread.start()

        return self

    def __exit__(self, *_: object) -> None:
        self.stop.set()
        self.thread.join()
        with self.lock:
            self._clear()

    def _format(self, value: str, tone: str | None) -> str:
        value = CONTROL.sub(" ", value)

        if self.color and tone:
            return f"\x1b[{COLORS[tone]}m{value}\x1b[0m"

        return value

    def _clear(self) -> None:
        if self.drawn:
            self.stream.write("\r\x1b[2K")
            self.stream.flush()
            self.drawn = False

    def _line(self, value: str = "", tone: str | None = None) -> None:
        print(self._format(value, tone), file=self.stream, flush=True)

    def _terminal_width(self) -> int:
        try:
            return os.get_terminal_size(self.stream.fileno()).columns
        except (OSError, ValueError):
            return 80

    def _pairs(self, values: Mapping[str, str]) -> None:
        width = max((len(label) for label in values), default=0)

        if self.tty:
            terminal = self._terminal_width()
        else:
            terminal = None

        for label, value in values.items():
            caption = label + ":"
            indent = " " * (width + 5)
            if terminal is not None and terminal - len(indent) < 14:
                self._line(f"  {caption}")
                indent = "    "
                start = indent
            else:
                start = f"  {caption:<{width + 1}}  "

            if terminal:
                lines = wrap(value, width=max(terminal - len(indent), 8))
            else:
                lines = [value]

            prefix = start
            for line in lines or [""]:
                self._line(prefix + line)
                prefix = indent

    def header(self, name: str, values: Mapping[str, str]) -> None:
        with self.lock:
            self._line(name, "active")
            self._pairs(values)
            self._line()

    def details(self, values: Mapping[str, str]) -> None:
        with self.lock:
            self._clear()
            self._pairs(values)
            self._line()

    def message(self, value: str, tone: str | None = None) -> None:
        with self.lock:
            self._clear()
            self._line(f"  {value}", tone)

    def diagnostic(self, value: str, *, error: bool = False) -> None:
        if error:
            self.last_detail = value
            self.message(value, "error")
        else:
            self.message(value, "muted")

    def ssh_presence(self, stream: IO[bytes], *, pending: bool, message: str | None = None) -> None:
        with self.lock:
            if pending:
                self.pending_ssh_presence.add(stream)
            else:
                self.pending_ssh_presence.discard(stream)

            if message:
                self._clear()
                self._line(f"  {message}")

    def bytes(self, value: int) -> str:
        return size(value, exact=self.verbose)

    def start(self, label: str, *, files: int | None = None, data: int | None = None) -> Meter:
        return Meter(label, self.update, files=files, data=data)

    def update(self, progress: Progress) -> None:
        with self.lock:
            now = monotonic()
            if progress.event == "start" or self.active is None or self.stage != progress.stage:
                if progress.event != "start":
                    return

                self._clear()
                self.stage = progress.stage
                self.active = Active(progress, now, now, now)
                self._line(progress.stage, "active")
            else:
                stage = self.active
                interval = now - stage.rate_time
                if interval >= 0.5 and progress.data > stage.rate_bytes:
                    stage.rate = (progress.data - stage.rate_bytes) / interval
                    stage.rate_time = now
                    stage.rate_bytes = progress.data

                stage.state = progress
            if progress.event == "finish":
                self._clear()
                self._line("  " + self._metrics(self.active, now, complete=True), "success")
                self.completed.append(progress.stage)
                self.active = None

    def _metrics(self, stage: Active, now: float, *, complete: bool = False) -> str:
        state = stage.state
        elapsed = max(now - stage.started, 0)
        parts = []
        if state.total_data:
            fraction = min(state.data / state.total_data, 1)
        elif state.total_files:
            fraction = min(state.files / state.total_files, 1)
        else:
            fraction = None
        if fraction is not None:
            parts.append(f"{int(fraction * 100)}%")
        if state.total_files is not None:
            parts.append(f"{state.files:,}/{state.total_files:,} files")
        elif state.files:
            parts.append(f"{state.files:,} files")
        if state.total_data is not None:
            parts.append(f"{size(state.data)}/{size(state.total_data)}")
        elif state.data:
            parts.append(size(state.data))

        if complete and elapsed >= 1:
            rate = state.data / elapsed
        else:
            rate = stage.rate
        if not complete and now - stage.rate_time >= 2:
            rate = 0
        if rate:
            parts.append(f"{size(rate)}/s")
        if (
            not complete
            and elapsed >= 3
            and rate
            and state.total_data
            and fraction is not None
            and 0.1 <= fraction < 1
        ):
            parts.append(f"~{duration((state.total_data - state.data) / rate)} left")
        if complete:
            parts.insert(0, "Done")
        elif not parts:
            parts.append("Working")

        parts.append(duration(elapsed))

        return "  |  ".join(parts)

    def _reading_ssh_secret(self) -> bool:
        if not self.ssh_prompts:
            return False

        try:
            attributes = termios.tcgetattr(self.stream.fileno())
        except (termios.error, OSError, ValueError):
            return False

        # OpenSSH disables terminal echo while reading a PIN or key passphrase.
        return not (attributes[3] & termios.ECHO)

    def _refresh(self) -> None:
        if self.redraw:
            pause = 0.2
        else:
            pause = 2

        while not self.stop.wait(pause):
            with self.lock:
                stage = self.active
                if stage is None:
                    continue

                if self.pending_ssh_presence or self._reading_ssh_secret():
                    continue

                now = monotonic()
                if not self.redraw and now - stage.last_log < pause:
                    continue

                detail = "  " + self._metrics(stage, now)
                if self.redraw:
                    safe = max(self._terminal_width() - 1, 0)
                    self._clear()
                    # Keep totals and speed visible on narrow screens by rotating the metrics.
                    if len(detail) > safe:
                        lines = wrap(detail.strip(), max(safe - 2, 1))
                        detail = "  " + lines[int(now - stage.started) % len(lines)]

                    self.stream.write(self._format(detail[:safe], "active"))
                    self.stream.flush()
                    self.drawn = True
                else:
                    self._line(detail)
                    stage.last_log = now

    def confirm(self, phrase: str, consequence: str) -> None:
        self.message(consequence, "error")
        self.message(f"Type {phrase!r} to continue", "warning")
        if sys.stdin.readline().rstrip("\r\n") != phrase:
            raise Cancelled("The confirmation phrase did not match.")

    def summary(self, title: str, values: Mapping[str, str], *, tone: str = "success") -> None:
        with self.lock:
            self._clear()
            self.active = None
            self._line()
            self._line(title, tone)
            self._pairs({**values, "Duration": duration(monotonic() - self.started)})

    def failure(self, title: str, cause: str, recommendation: str) -> None:
        values = {"Stage": self.stage or "Operation setup", "Cause": cause}
        with self.lock:
            if self.active is not None and (self.active.state.files or self.active.state.data):
                values["Stage progress"] = self._metrics(self.active, monotonic())
        if self.completed:
            values["Last completed"] = self.completed[-1]
        if self.remaining:
            values["Remaining"] = self.remaining

        values["Next action"] = recommendation
        self.summary(title, values, tone="error")
