"""Progress counters shared by local operations and deployment endpoints."""

from collections.abc import Callable
from dataclasses import dataclass
from time import monotonic

EVENT_PREFIX = "KV_OPERATION_EVENT "
BLOCK_SIZE = 1024 * 1024


@dataclass(frozen=True)
class Progress:
    stage: str
    event: str
    files: int
    data: int
    total_files: int | None
    total_data: int | None


ProgressSink = Callable[[Progress], None] | None


class Meter:
    def __init__(
        self,
        label: str,
        send: ProgressSink = None,
        *,
        files: int | None = None,
        data: int | None = None,
    ):
        self.label = label
        self.send = send
        self.files = 0
        self.data = 0
        self.total_files = files
        self.total_data = data
        self.last = monotonic()
        self.emit("start")

    def emit(self, event: str) -> None:
        if self.send is not None:
            self.send(
                Progress(
                    self.label, event, self.files, self.data, self.total_files, self.total_data
                )
            )

    def advance(self, count: int = 0, *, files: int = 0) -> None:
        self.data += count
        self.files += files
        if self.send is not None:
            now = monotonic()
            if now - self.last >= 0.2:
                self.last = now
                self.emit("sample")

    def finish(self) -> None:
        self.emit("finish")
