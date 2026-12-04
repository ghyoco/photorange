"use client";

import { useEffect, useState } from "react";
import type { RoomStatus } from "@/lib/layouts";
import { fetchStatus, mergeStatus, RequestError } from "@/lib/room-client";
import type { RoomEvents } from "@/lib/room-events";
import { watchRoom } from "@/lib/watch-room";

type Problem = { message: string; terminal: boolean };
const expired: Problem = { message: "This room has expired.", terminal: true };

function followRoom(
  id: string,
  token: string,
  events: RoomEvents,
  onStatus: (status: RoomStatus) => void,
  onProblem: (problem: Problem) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let pending = false;
  let queued = false;
  let checkedAt = 0;

  async function refresh() {
    if (signal.aborted || document.hidden) return;
    if (pending) {
      queued = true;
      return;
    }
    pending = true;
    try {
      const next = await fetchStatus(id, token, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      });
      if (signal.aborted) return;
      checkedAt = Date.now();
      onStatus(next);
    } catch (error) {
      if (signal.aborted) return;
      const terminal =
        error instanceof RequestError && [404, 410].includes(error.status);
      if (terminal) controller.abort();
      onProblem({
        terminal,
        message:
          error instanceof RequestError
            ? error.message
            : "Could not reach the room. Retrying…",
      });
    } finally {
      pending = false;
      if (queued) {
        queued = false;
        void refresh();
      }
    }
  }

  void refresh();
  void watchRoom(id, token, events, signal).catch(() => {
    // Polling continues when the live connection cannot be opened.
    events.connected = false;
  });
  const interval = window.setInterval(() => {
    if (!events.connected || Date.now() - checkedAt >= 60_000) void refresh();
  }, 5000);
  events.addEventListener("photo", refresh, { signal });
  document.addEventListener("visibilitychange", refresh, { signal });
  window.addEventListener("focus", refresh, { signal });
  return () => {
    controller.abort();
    window.clearInterval(interval);
  };
}

export function useRoom(id: string, token: string | null, events: RoomEvents) {
  const [status, setStatus] = useState<RoomStatus | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const complete = status?.submitted.left && status.submitted.right;
  const stopped = Boolean(complete || problem?.terminal);
  const expiresAt = status?.expiresAt;

  useEffect(() => {
    if (token === null || stopped) return;
    return followRoom(
      id,
      token,
      events,
      (next) => {
        setStatus((previous) => mergeStatus(previous, next));
        setProblem(null);
      },
      setProblem,
    );
  }, [id, token, events, stopped]);

  useEffect(() => {
    if (!expiresAt) return;
    const deadline = Date.parse(expiresAt);
    const markExpired = () => {
      if (Date.now() >= deadline) setProblem(expired);
    };
    const timer = window.setTimeout(
      markExpired,
      Math.max(0, deadline - Date.now()),
    );
    document.addEventListener("visibilitychange", markExpired);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", markExpired);
    };
  }, [expiresAt]);

  return { status, setStatus, problem };
}
