import { roomRequest } from "./room-client";
import type { RoomEventAccess, RoomEvents } from "./room-events";

export async function watchRoom(
  id: string,
  token: string,
  events: RoomEvents,
  signal: AbortSignal,
) {
  async function loadAccess(): Promise<RoomEventAccess | null> {
    const response = await roomRequest(id, token, {
      events: true,
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    return response.status === 204 ? null : response.json();
  }

  const initial = await loadAccess();
  if (!initial || signal.aborted) return;
  const { createClient } = await import("@supabase/supabase-js");
  if (signal.aborted) return;
  let access = initial;
  let renewal: Promise<RoomEventAccess | null> | undefined;
  const client = createClient(initial.url, initial.publishableKey, {
    accessToken: async () => {
      if (signal.aborted) return null;
      if (access.expiresAt - Date.now() > 45_000) return access.jwt;
      renewal ??= loadAccess();
      try {
        const next = await renewal;
        if (next) access = next;
        return next?.jwt ?? null;
      } finally {
        renewal = undefined;
      }
    },
  });
  await client.realtime.setAuth();
  if (signal.aborted) return;
  const channel = client
    .channel(initial.topic, { config: { private: true } })
    .on("broadcast", { event: "photo" }, () =>
      events.dispatchEvent(new Event("photo")),
    )
    .on("broadcast", { event: "timing" }, () =>
      events.dispatchEvent(new Event("timing")),
    )
    .subscribe((status) => {
      if (signal.aborted) return;
      events.connected = status === "SUBSCRIBED";
      if (events.connected) events.dispatchEvent(new Event("photo"));
    });
  signal.addEventListener(
    "abort",
    () => {
      events.connected = false;
      void client
        .removeChannel(channel)
        .catch(() => client.realtime.disconnect());
    },
    { once: true },
  );
}
