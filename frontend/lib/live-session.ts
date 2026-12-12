import type { Background } from "./backgrounds";
import { liveCamera, liveVideo } from "./live-camera";
import { emptyMotion, readMotion } from "./live-motion";
import { connectLive, type LiveRoom } from "./live-peer";
import { idleShutter, livePrint, type Shutter } from "./live-print";
import { liveRenderer } from "./live-renderer";

type LiveOptions = {
  room: LiveRoom;
  canvas: HTMLCanvasElement;
  background: Background;
  artwork?: string;
  controller: AbortController;
  onState: (state: "waiting" | "connected") => void;
  onShutter: (shutter: Shutter) => void;
  onPrint: (blob: Blob) => void;
  onError: (message: string) => void;
};

export function startLive(options: LiveOptions) {
  const {
    room,
    canvas,
    background,
    artwork,
    controller,
    onState,
    onShutter,
    onPrint,
    onError,
  } = options;
  const { signal } = controller;
  const host = room.role === "left";
  let frame = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const remote = liveVideo();
  const fail = (reason: unknown) => {
    if (signal.aborted) return;
    onError(
      reason instanceof Error
        ? reason.message
        : "The live stage could not start.",
    );
    controller.abort();
  };
  const shoot = livePrint(host, signal, onPrint, (reason) => {
    if (!signal.aborted)
      onError(
        reason instanceof Error
          ? reason.message
          : "Could not send the live photo strip.",
      );
  });
  signal.addEventListener(
    "abort",
    () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      remote.srcObject = null;
    },
    { once: true },
  );

  async function run() {
    const renderer = liveRenderer(canvas, background, artwork, signal, () =>
      fail(new Error("The browser lost the live stage graphics context.")),
    );
    const camera = await liveCamera(signal);
    let motion: RTCDataChannel | undefined;
    let print: RTCDataChannel | undefined;
    let received = emptyMotion;
    let receivedAt = -Infinity;
    let connected = false;
    let own = emptyMotion;
    let lastTime = -Infinity;
    let lastShutter = idleShutter;
    onState("waiting");

    function animate(now: number) {
      frame = requestAnimationFrame(animate);
      if (now - lastTime < 39) return;
      const dt = Math.min(0.052, (now - lastTime) / 1000);
      lastTime = now;
      try {
        if (!shoot.sharing(now)) {
          const sample = camera.update(now);
          if (sample) own = sample;
          if (
            sample &&
            motion?.readyState === "open" &&
            motion.bufferedAmount < 4096
          )
            motion.send(JSON.stringify(sample));
          const visible = renderer(
            now,
            dt,
            camera.frame,
            remote,
            host,
            own,
            now - receivedAt < 500 ? received : emptyMotion,
          );
          if (!connected && visible && print?.readyState === "open") {
            connected = true;
            clearTimeout(timeout);
            onState("connected");
          }
        }
        const shutter = shoot.update(now, canvas);
        if (
          shutter.countdown !== lastShutter.countdown ||
          shutter.shot !== lastShutter.shot ||
          shutter.flash !== lastShutter.flash ||
          shutter.sharing !== lastShutter.sharing
        ) {
          lastShutter = shutter;
          onShutter(shutter);
        }
      } catch (reason) {
        fail(reason);
      }
    }

    frame = requestAnimationFrame(animate);
    await connectLive({
      room,
      stream: camera.stream,
      abort: signal,
      onTrack: (stream) => {
        remote.srcObject = stream;
        remote.play().catch(fail);
      },
      onChannels: (positions, photos) => {
        motion = positions;
        print = photos;
        shoot.attach(photos);
        photos.onclose = () => {
          if (connected)
            fail(
              new Error(
                "Your partner left the live stage. Join again to reconnect.",
              ),
            );
        };
        positions.onmessage = ({ data }) => {
          try {
            const sample = readMotion(data);
            if (sample) {
              received = sample;
              receivedAt = performance.now();
            }
          } catch (reason) {
            console.warn("Ignored an invalid landmark message", reason);
          }
        };
      },
      onFailure: (message) => fail(new Error(message)),
    });
    if (!signal.aborted && !connected)
      timeout = setTimeout(
        () =>
          fail(
            new Error(
              "Your cameras could not connect. Try again on another network.",
            ),
          ),
        22_000,
      );
  }
  run().catch(fail);
  return shoot.start;
}
