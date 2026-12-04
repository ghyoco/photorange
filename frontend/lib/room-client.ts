import type { Role, RoomStatus } from "./layouts";
import type { DuoTiming } from "./shoot";

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function roomRequest(
  id: string,
  token: string,
  options: {
    body?: Blob;
    row?: number;
    result?: boolean;
    artwork?: boolean;
    events?: boolean;
    timing?: { method: "GET" | "POST" | "DELETE"; at?: number };
    photo?: { side: Role; row: number };
    signal?: AbortSignal;
  } = {},
) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (options.body) headers["Content-Type"] = options.body.type;
  const endpoint = options.events
    ? "/events"
    : options.timing
      ? `/timing${options.timing.at ? `?at=${options.timing.at}` : ""}`
      : options.artwork
        ? "/artwork"
        : options.photo
          ? `/photos?side=${options.photo.side}&row=${options.photo.row}`
          : options.result
            ? "/result"
            : options.row !== undefined
              ? `?row=${options.row}`
              : "";
  const response = await fetch(
    `/api/rooms/${encodeURIComponent(id)}${endpoint}`,
    {
      method: options.timing?.method ?? (options.body ? "POST" : "GET"),
      headers,
      body: options.body,
      cache: "no-store",
      signal: options.signal,
    },
  );
  if (!response.ok) {
    const data = await response
      .json()
      .catch(() => ({ error: "The room service could not be reached." }));
    throw new RequestError(response.status, data.error);
  }
  return response;
}

export async function fetchTiming(
  id: string,
  token: string,
  timing: { method: "GET" | "POST" | "DELETE"; at?: number },
): Promise<DuoTiming & { offset: number }> {
  const sent = Date.now();
  const response = await roomRequest(id, token, {
    timing,
    signal: AbortSignal.timeout(5000),
  });
  const data: DuoTiming = await response.json();
  const received = Date.now();
  const transit = Math.max(
    0,
    received - sent - (data.serverNow - data.serverReceived),
  );
  return { ...data, offset: data.serverNow - (received - transit / 2) };
}

export async function fetchStatus(
  id: string,
  token: string,
  options?: { body?: Blob; row?: number; signal?: AbortSignal },
): Promise<RoomStatus> {
  const response = await roomRequest(id, token, options);
  return response.json();
}

export function mergeStatus(
  previous: RoomStatus | null,
  next: RoomStatus,
): RoomStatus {
  return {
    ...next,
    photos: {
      left: [
        ...new Set([...(previous?.photos.left ?? []), ...next.photos.left]),
      ],
      right: [
        ...new Set([...(previous?.photos.right ?? []), ...next.photos.right]),
      ],
    },
    submitted: {
      left: next.submitted.left || Boolean(previous?.submitted.left),
      right: next.submitted.right || Boolean(previous?.submitted.right),
    },
  };
}
