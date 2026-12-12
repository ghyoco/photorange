"use client";

import { useEffect, useRef, useState } from "react";
import type { Background } from "@/lib/backgrounds";
import type { LiveRoom } from "@/lib/live-peer";
import { idleShutter } from "@/lib/live-print";
import { liveStage } from "@/lib/layouts";
import { startLive } from "@/lib/live-session";
import { downloadPhoto } from "@/lib/photos";

type Props = LiveRoom & {
  background: Background;
  artwork?: string;
  print?: Blob;
  onPrint: (blob: Blob) => void;
  onLeave: () => void;
};

function useLiveStage({
  id,
  token,
  role,
  background,
  artwork,
  onPrint,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shutterButton = useRef<() => void>(() => undefined);
  const [connection, setConnection] = useState<
    "starting" | "waiting" | "connected"
  >("starting");
  const [error, setError] = useState("");
  const [shutter, setShutter] = useState(idleShutter);
  useEffect(() => {
    if (!canvas.current) return;
    const controller = new AbortController();
    shutterButton.current = startLive({
      room: { id, token, role },
      background,
      artwork,
      canvas: canvas.current,
      controller,
      onState: setConnection,
      onShutter: setShutter,
      onPrint,
      onError: setError,
    });
    return () => controller.abort();
  }, [id, token, role, background, artwork, onPrint]);
  return { canvas, shutterButton, connection, shutter, error };
}

export function LiveBooth(props: Props) {
  const { role, print, onLeave } = props;
  const { canvas, shutterButton, connection, shutter, error } =
    useLiveStage(props);
  const shooting = shutter.countdown > 0 || shutter.shot > 0 || shutter.sharing;
  const host = role === "left";
  return (
    <section className="live-booth" aria-label="Live Duo stage">
      <div className="live-stage">
        <canvas
          ref={canvas}
          width={liveStage.width}
          height={liveStage.height}
          aria-label="Shared camera preview"
        />
        {shutter.flash && <div className="live-flash" aria-hidden="true" />}
        {shutter.countdown > 0 && (
          <span className="live-countdown" aria-hidden="true">
            {shutter.countdown}
          </span>
        )}
      </div>
      <p className="panel-note" role="status">
        {error
          ? "Live stage needs attention."
          : connection === "starting"
            ? "Opening camera and loading models…"
            : connection === "waiting"
              ? "Waiting for your partner to join Live Duo…"
              : shutter.sharing
                ? "Sharing photo strip…"
                : shooting
                  ? `Taking photo ${Math.min(4, shutter.shot + (shutter.flash ? 0 : 1))} of 4`
                  : print
                    ? "Your photo strip is ready."
                    : "Both cameras connected."}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {connection === "connected" && !error && (
        <p className="panel-note">
          Reach toward your partner’s cheek, head, hand, or shoulder.
          {!host && " The host starts the four-shot countdown."}
        </p>
      )}
      <div className="live-actions">
        {host && (
          <button
            className="secondary"
            type="button"
            disabled={connection !== "connected" || shooting || !!error}
            onClick={() => shutterButton.current()}
          >
            Take four live photos
          </button>
        )}
        {print && (
          <button
            className="secondary"
            type="button"
            onClick={() => downloadPhoto(print, "photorange-live-duo.png")}
          >
            Download live strip
          </button>
        )}
        <button className="secondary" type="button" onClick={onLeave}>
          Leave live stage
        </button>
      </div>
    </section>
  );
}
