import { duoPrintColor, liveStripLayout } from "./layouts";

const maxPrintSize = 12 * 1024 * 1024;
const chunkSize = 16 * 1024;
const marks = [3000, 6500, 10000, 13500];

export type Shutter = {
  countdown: number;
  shot: number;
  flash: boolean;
  sharing?: boolean;
};
export const idleShutter: Shutter = { countdown: 0, shot: 0, flash: false };
const sharingShutter: Shutter = { ...idleShutter, sharing: true };

function printCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = liveStripLayout.width;
  canvas.height = liveStripLayout.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not open the photo strip.");
  ctx.fillStyle = duoPrintColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return ctx;
}

async function sendPrint(
  channel: RTCDataChannel,
  blob: Blob,
  abort: AbortSignal,
) {
  if (blob.size > maxPrintSize)
    throw new Error("The live photo strip was too large to share.");
  const bytes = await blob.arrayBuffer();
  abort.throwIfAborted();
  channel.send(JSON.stringify({ kind: "print", size: blob.size }));
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const deadline = performance.now() + 15_000;
    while (
      channel.bufferedAmount > chunkSize * 16 &&
      performance.now() < deadline &&
      !abort.aborted
    ) {
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    abort.throwIfAborted();
    if (channel.bufferedAmount > chunkSize * 16)
      throw new Error(
        "The guest connection stopped receiving the photo strip.",
      );
    channel.send(bytes.slice(offset, offset + chunkSize));
  }
}

export function livePrint(
  host: boolean,
  abort: AbortSignal,
  onPrint: (blob: Blob) => void,
  onError: (reason: unknown) => void,
) {
  let channel: RTCDataChannel;
  let started = 0;
  let shot = 0;
  let last = idleShutter;
  let print: CanvasRenderingContext2D | undefined;
  let sending = false;
  let waitingUntil = 0;
  let receivedPrint = false;
  let offset = 0;
  let bestRoundTrip = Infinity;
  let incoming = 0;
  let chunks: ArrayBuffer[] = [];

  function binary(data: ArrayBuffer) {
    if (
      host ||
      incoming <= 0 ||
      !data.byteLength ||
      data.byteLength > chunkSize
    )
      return;
    incoming -= data.byteLength;
    if (incoming < 0) {
      chunks = [];
      return;
    }
    chunks.push(data);
    if (incoming === 0) {
      waitingUntil = 0;
      receivedPrint = true;
      onPrint(new Blob(chunks, { type: "image/png" }));
      chunks = [];
    }
  }

  function receive(data: unknown) {
    if (data instanceof ArrayBuffer) return binary(data);
    if (typeof data !== "string" || data.length > 400) return;
    const message = JSON.parse(data);
    const now = performance.now();
    if (message.kind === "ping" && host) {
      if (Number.isFinite(message.at))
        channel.send(
          JSON.stringify({ kind: "pong", at: message.at, host: now }),
        );
    } else if (
      message.kind === "pong" &&
      !host &&
      Number.isFinite(message.at) &&
      Number.isFinite(message.host)
    ) {
      const rtt = now - message.at;
      if (rtt >= 0 && rtt < bestRoundTrip) {
        bestRoundTrip = rtt;
        offset = message.host - (message.at + rtt / 2);
      }
    } else if (
      message.kind === "start" &&
      !host &&
      Number.isFinite(message.at)
    ) {
      started =
        bestRoundTrip === Infinity
          ? now
          : Math.min(now + 500, Math.max(now - 500, message.at - offset));
      shot = 0;
      receivedPrint = false;
    } else if (
      message.kind === "print" &&
      !host &&
      Number.isInteger(message.size) &&
      message.size > 0 &&
      message.size <= maxPrintSize
    ) {
      incoming = message.size;
      chunks = [];
    }
  }

  function attach(next: RTCDataChannel) {
    channel = next;
    next.binaryType = "arraybuffer";
    next.onopen = () => {
      if (!host)
        next.send(JSON.stringify({ kind: "ping", at: performance.now() }));
    };
    next.onmessage = ({ data }) => {
      try {
        receive(data);
      } catch (reason) {
        console.warn("Ignored an invalid live print message", reason);
      }
    };
  }

  function start() {
    if (!host || channel?.readyState !== "open" || started || print || sending)
      return;
    print = printCanvas();
    shot = 0;
    started = performance.now();
    channel.send(JSON.stringify({ kind: "start", at: started }));
  }

  function finish(ctx: CanvasRenderingContext2D) {
    sending = true;
    ctx.canvas.toBlob((blob) => {
      print = undefined;
      if (abort.aborted) return;
      if (!blob) {
        sending = false;
        onError(new Error("Could not encode the live photo strip."));
        return;
      }
      onPrint(blob);
      sendPrint(channel, blob, abort)
        .catch(onError)
        .finally(() => {
          sending = false;
        });
    }, "image/png");
  }

  function sharing(time: number) {
    if (!waitingUntil || time < waitingUntil)
      return sending || waitingUntil > 0;
    waitingUntil = 0;
    chunks = [];
    incoming = 0;
    onError(
      new Error(
        "The photo strip did not arrive. Your partner can download their copy.",
      ),
    );
    return false;
  }

  function update(time: number, canvas: HTMLCanvasElement) {
    if (!started || time < started)
      return sharing(time) ? sharingShutter : last;
    const elapsed = time - started;
    if (shot < marks.length && elapsed >= marks[shot]) {
      const { x, y } = liveStripLayout.slots[shot];
      print?.drawImage(canvas, x, y);
      shot += 1;
      return (last = { countdown: 0, shot, flash: true });
    }
    if (shot === marks.length && elapsed > marks[shot - 1] + 150) {
      started = 0;
      if (print) finish(print);
      if (!host && !receivedPrint) waitingUntil = time + 75_000;
      last = idleShutter;
      return sharing(time) ? sharingShutter : last;
    }
    const flash = shot > 0 && elapsed < marks[shot - 1] + 150;
    const countdown =
      shot < marks.length
        ? Math.max(0, Math.ceil((marks[shot] - elapsed) / 1000))
        : 0;
    return (last = {
      countdown: flash ? 0 : Math.min(3, countdown),
      shot,
      flash,
    });
  }

  return { attach, start, update, sharing };
}
