import type { Role } from "./layouts";
import type { LiveSignal } from "./live-signal";

export type LiveRoom = { id: string; token: string; role: Role };

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function signalRequest(room: LiveRoom, abort: AbortSignal) {
  return async (
    message?: LiveSignal,
  ): Promise<{ peer?: LiveSignal; iceServers?: RTCIceServer[] }> => {
    const response = await fetch(
      `/api/rooms/${encodeURIComponent(room.id)}/live`,
      {
        method: message ? "POST" : "GET",
        body: message ? JSON.stringify(message) : undefined,
        headers: { Authorization: `Bearer ${room.token}` },
        signal: AbortSignal.any([abort, AbortSignal.timeout(8000)]),
      },
    );
    if (!response.ok)
      throw new Error(
        "The room could not set up the live connection. Try joining again.",
      );
    return response.json();
  };
}

async function describe(
  peer: RTCPeerConnection,
  type: "offer" | "answer",
  signal: AbortSignal,
) {
  await peer.setLocalDescription(
    type === "offer" ? await peer.createOffer() : await peer.createAnswer(),
  );
  const end = performance.now() + 7000;
  // Send one complete SDP so the mailbox never needs to queue ICE candidates.
  while (peer.iceGatheringState !== "complete" && performance.now() < end) {
    signal.throwIfAborted();
    await delay(100);
  }
  signal.throwIfAborted();
  const sdp = peer.localDescription?.sdp;
  if (!sdp)
    throw new Error("The browser did not create a live connection offer.");
  return { type, sdp };
}

type ConnectionOptions = {
  room: LiveRoom;
  stream: MediaStream;
  abort: AbortSignal;
  onTrack: (stream: MediaStream) => void;
  onChannels: (motion: RTCDataChannel, print: RTCDataChannel) => void;
  onFailure: (message: string) => void;
};

function createPeer(options: ConnectionOptions, iceServers: RTCIceServer[]) {
  const { stream, abort, onTrack, onChannels, onFailure } = options;
  const peer = new RTCPeerConnection({ iceServers });
  let disconnected: ReturnType<typeof setTimeout> | undefined;
  abort.addEventListener(
    "abort",
    () => {
      clearTimeout(disconnected);
      peer.close();
    },
    { once: true },
  );
  peer.ontrack = ({ streams: [remote] }) => {
    if (remote) onTrack(remote);
  };
  peer.onconnectionstatechange = () => {
    clearTimeout(disconnected);
    const failure = () =>
      onFailure(
        "The live connection dropped. Both people can leave and rejoin.",
      );
    if (peer.connectionState === "failed") failure();
    if (peer.connectionState === "disconnected")
      disconnected = setTimeout(failure, 8000);
  };
  for (const track of stream.getVideoTracks()) peer.addTrack(track, stream);
  onChannels(
    peer.createDataChannel("motion", {
      negotiated: true,
      id: 0,
      ordered: false,
      maxRetransmits: 0,
    }),
    peer.createDataChannel("print", { negotiated: true, id: 1 }),
  );
  return peer;
}

export async function connectLive(options: ConnectionOptions) {
  const { room, abort } = options;
  const request = signalRequest(room, abort);
  const session = crypto.randomUUID();
  const { iceServers = [] } = await request({ session });
  let connection: RTCPeerConnection | undefined;
  let offeredTo: string | undefined;
  let refreshed = performance.now();
  for (;;) {
    abort.throwIfAborted();
    const { peer: remote } = await request();
    if (room.role === "left" && remote && remote.session !== offeredTo) {
      connection?.close();
      connection = createPeer(options, iceServers);
      offeredTo = remote.session;
      const description = await describe(connection, "offer", abort);
      await request({ session, target: offeredTo, description });
      refreshed = performance.now();
    } else if (
      room.role === "left" &&
      connection &&
      remote?.session === offeredTo &&
      remote?.target === session &&
      remote.description?.type === "answer"
    ) {
      await connection.setRemoteDescription(remote.description);
      return;
    } else if (
      room.role === "right" &&
      remote?.target === session &&
      remote.description?.type === "offer"
    ) {
      const peer = createPeer(options, iceServers);
      await peer.setRemoteDescription(remote.description);
      const description = await describe(peer, "answer", abort);
      await request({ session, target: remote.session, description });
      return;
    } else if (performance.now() - refreshed > 45_000) {
      await request({ session });
      if (connection) offeredTo = undefined;
      refreshed = performance.now();
    }
    await delay(850);
  }
}
