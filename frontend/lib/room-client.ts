import type { Role, RoomStatus } from "./layouts";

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
    photo?: { side: Role; row: number };
    signal?: AbortSignal;
  } = {},
) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (options.body) headers["Content-Type"] = options.body.type;
  const endpoint = options.photo
    ? `/photos?side=${options.photo.side}&row=${options.photo.row}`
    : options.result
      ? "/result"
      : options.row !== undefined
        ? `?row=${options.row}`
        : "";
  const response = await fetch(
    `/api/rooms/${encodeURIComponent(id)}${endpoint}`,
    {
      method: options.body ? "POST" : "GET",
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
