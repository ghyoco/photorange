"use client";

import { useEffect, useState } from "react";
import { roomRequest } from "@/lib/room-client";

export function useRoomArtwork(
  id: string,
  token: string | null,
  enabled: boolean,
) {
  const [artwork, setArtwork] = useState<string>();
  const [artworkError, setArtworkError] = useState("");
  useEffect(() => {
    if (!token || !enabled) return;
    const controller = new AbortController();
    let url: string | undefined;
    void roomRequest(id, token, {
      artwork: true,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
    })
      .then(async (response) => {
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setArtwork(url);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setArtworkError(
            "The custom artwork preview could not load. Reopen the room to try again.",
          );
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, token, enabled]);
  return {
    artwork: enabled ? artwork : undefined,
    artworkError: enabled ? artworkError : "",
  };
}
