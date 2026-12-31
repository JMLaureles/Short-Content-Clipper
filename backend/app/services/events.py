from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any


class JobEventBus:
    """In-memory pub/sub broker pushing real-time SSE job updates."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, job_id: str) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
        self._subscribers[job_id].add(q)
        return q

    def unsubscribe(self, job_id: str, q: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(job_id)
        if not subs:
            return
        subs.discard(q)
        if not subs:
            self._subscribers.pop(job_id, None)

    def publish(self, job_id: str, payload: dict[str, Any]) -> None:
        subs = list(self._subscribers.get(job_id, ()))
        if not subs:
            return

        def _push() -> None:
            for q in subs:
                try:
                    if q.full():
                        try:
                            q.get_nowait()
                        except asyncio.QueueEmpty:
                            pass
                    q.put_nowait(payload)
                except asyncio.QueueFull:
                    pass

        if self._loop and self._loop.is_running():
            self._loop.call_soon_threadsafe(_push)
        else:
            _push()


event_bus = JobEventBus()
