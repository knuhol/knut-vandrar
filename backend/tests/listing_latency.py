"""Opt-in measurements against the same seeded catalogue as the blocking SQL tests."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from statistics import median, quantiles
from threading import Barrier, Lock
from time import perf_counter
from unittest.mock import patch
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.pool import PoolProxiedConnection


def profile_catalogue(
    engine: Engine, client: TestClient, role: str, locales: tuple[str, ...]
) -> None:
    routes = {
        "/api/hikes": (1, 5, 10, 50),
        "/api/locations": (1, 5, 10, 50),
        f"/api/hikes/{UUID(int=2)}": (1,),
        f"/api/locations/{UUID(int=10001)}": (1,),
        "/api/hikes/collection": (1000,),
    }
    for locale in locales:
        for path, sizes in routes.items():
            for size in sizes:
                params: dict[str, str | int] = {"locale": locale, "limit": size}
                expected = client.get(path, params=params)
                expected.raise_for_status()
                for _ in range(4):
                    assert client.get(path, params=params).content == expected.content
                elapsed = []
                for _ in range(30):
                    start = perf_counter()
                    response = client.get(path, params=params)
                    elapsed.append((perf_counter() - start) * 1000)
                    assert response.status_code == 200 and response.content == expected.content
                p95 = quantiles(elapsed, n=20, method="inclusive")[18]
                print(
                    "Latency (ms)",
                    role,
                    locale,
                    path,
                    size,
                    "p50",
                    round(median(elapsed), 2),
                    "p95",
                    round(p95, 2),
                    "bytes",
                    len(expected.content),
                    "sha256",
                    sha256(expected.content).hexdigest(),
                )
                if size == 50:
                    profile_parallel(engine, client, path, params, expected.content)


def profile_parallel(
    engine: Engine, client: TestClient, path: str, params: dict[str, str | int], expected: bytes
) -> None:
    connect = engine.pool.connect
    acquisition = []
    mutex = Lock()
    ready = Barrier(5, timeout=30)

    def checkout() -> PoolProxiedConnection:
        start = perf_counter()
        connection = connect()
        with mutex:
            acquisition.append((perf_counter() - start) * 1000)

        return connection

    def read(_: int) -> None:
        ready.wait()
        response = client.get(path, params=params)
        assert response.status_code == 200 and response.content == expected

    with patch.object(engine.pool, "connect", checkout), ThreadPoolExecutor(max_workers=5) as pool:
        start = perf_counter()
        list(pool.map(read, range(5)))
        wall = (perf_counter() - start) * 1000
    assert len(acquisition) >= 5
    print(
        "Five concurrent requests (ms)",
        path,
        params,
        "wall",
        round(wall, 2),
        "max pool acquisition",
        round(max(acquisition), 2),
    )
