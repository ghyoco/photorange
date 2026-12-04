import { fetchTiming } from "./room-client";
import { duoReadyWindow } from "./shoot";
import type { RoomEvents } from "./room-events";

export type DuoCredentials = { id: string; token: string; events?: RoomEvents };

export function pause(
  milliseconds: number,
  signal: AbortSignal,
  events?: RoomEvents,
) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    function cancel() {
      window.clearTimeout(timer);
      events?.removeEventListener("timing", wake);
      reject(signal.reason);
    }
    function wake() {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      events?.removeEventListener("timing", wake);
      resolve();
    }
    const timer = window.setTimeout(wake, milliseconds);
    signal.addEventListener("abort", cancel, { once: true });
    events?.addEventListener("timing", wake, { once: true });
  });
}

export async function pairedStart(
  { id, token, events }: DuoCredentials,
  signal: AbortSignal,
) {
  let timing = await fetchTiming(id, token, { method: "POST" });
  const at = timing.armedAt;
  let paired = false;
  try {
    while (at !== null && timing.armedAt === at) {
      signal.throwIfAborted();
      if (timing.startsAt !== null) {
        const localStart = timing.startsAt - timing.offset;
        if (localStart <= Date.now())
          throw new Error(
            "That shared countdown has passed. Shoot on your own or try again shortly.",
          );
        paired = true;
        return localStart;
      }
      if (timing.serverNow - at >= duoReadyWindow) break;
      await pause(events?.connected ? 2500 : 650, signal, events);
      timing = await fetchTiming(id, token, { method: "GET" });
    }
    throw new Error(
      "Your friend hasn’t joined the countdown yet. Try again or shoot on your own.",
    );
  } finally {
    if (at && !paired)
      void fetchTiming(id, token, { method: "DELETE", at }).catch((error) => {
        // The readiness lease expires even if the connection drops.
        if (!signal.aborted)
          console.warn("Duo readiness could not be cleared.", error);
      });
  }
}

export function playCue(audio: AudioContext | null, shutter = false) {
  if (audio?.state !== "running") return;
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  const end = audio.currentTime + 0.1;
  tone.frequency.value = shutter ? 880 : 560;
  gain.gain.setValueAtTime(0.045, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, end);
  tone.connect(gain).connect(audio.destination);
  tone.start();
  tone.stop(end);
}
