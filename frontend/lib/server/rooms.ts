import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { after } from "next/server";
import type { RoomChange } from "@/lib/room-events";
import {
  backgroundAsset,
  backgrounds,
  isBackground,
  type Background,
} from "@/lib/backgrounds";
import {
  duoLayout,
  duoPanels,
  duoPrintColor,
  duoRoles,
  maxUploadBytes,
  photoKey,
  type Role,
  type PhotoFormat,
  type RoomStatus,
  type Slot,
} from "@/lib/layouts";
import { boothStore } from "./store";
import { validSignal } from "@/lib/live-signal";
import { realtimeConfig, roomEventAccess } from "./realtime";
import { duoReadyWindow, duoStartDelay, type DuoTiming } from "@/lib/shoot";

class RoomError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const digest = (value: string) => createHash("sha256").update(value);
const hash = (value: string) => digest(value).digest("hex");
const guestToken = (host: string) =>
  digest(`photorange-guest:${host}`).digest("base64url");
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const headers = { "Cache-Control": "private, no-store" };

function matches(tokenHash: string, expected: string) {
  return timingSafeEqual(
    Buffer.from(tokenHash, "hex"),
    Buffer.from(expected, "hex"),
  );
}

export async function respond(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof RoomError)
      return json({ error: error.message }, error.status);
    console.error("Photobooth service operation failed");
    return json(
      {
        error: "The room service is temporarily unavailable. Please try again.",
      },
      503,
    );
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

export async function createRoom(request: Request) {
  const store = boothStore();
  const address =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ??
    "local";
  if (!(await store.allow(`create:${hash(address)}`, 20, 3600)))
    throw new RoomError(429, "Too many new rooms. Try again later.");
  const { background, sceneBackground, artwork } =
    await requestedBackgrounds(request);
  const id = randomUUID();
  const host = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  await store.create({
    id,
    left_hash: hash(host),
    right_hash: hash(guestToken(host)),
    expires_at: expiresAt,
    shot_count: 4,
    background,
    scene_background: sceneBackground,
  });
  if (artwork) await store.put(id, "artwork", artwork, "jpeg");
  return json({ id, hostToken: host }, 201);
}

async function requestedBackgrounds(request: Request): Promise<{
  background: Background;
  sceneBackground: Background | null;
  artwork?: Buffer;
}> {
  const maxBody = Math.ceil(maxUploadBytes / 3) * 4 + 512;
  if (Number(request.headers.get("content-length")) > maxBody)
    throw new RoomError(413, "The artwork is too large.");
  const body = (await request.text()).trim();
  if (body.length > maxBody)
    throw new RoomError(413, "The artwork is too large.");
  if (!body) return { background: "plain", sceneBackground: null };
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw new RoomError(400, "Choose a valid background.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new RoomError(400, "Choose a valid background.");
  const background = "background" in value ? value.background : "plain";
  const sceneBackground =
    "sceneBackground" in value ? value.sceneBackground : null;
  if (
    !isBackground(background) ||
    (sceneBackground !== null && !isBackground(sceneBackground))
  )
    throw new RoomError(400, "Choose a valid background.");
  const artwork =
    background === "custom" || sceneBackground === "custom"
      ? await cleanArtwork("artwork" in value ? value.artwork : null)
      : undefined;
  return { background, sceneBackground, artwork };
}

async function cleanArtwork(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    throw new RoomError(400, "Upload your custom artwork first.");
  const source = Buffer.from(
    value.slice("data:image/jpeg;base64,".length),
    "base64",
  );
  if (source.length > maxUploadBytes)
    throw new RoomError(413, "The artwork is too large.");
  try {
    const image = sharp(source, { limitInputPixels: 2400 * 2400 })
      .resize(2400, 2400, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#fff4fa" });
    if ((await image.metadata()).format !== "jpeg")
      throw new Error("Invalid artwork");
    const normalized = await image.clone().jpeg({ quality: 88 }).toBuffer();
    if (normalized.length <= maxUploadBytes) return normalized;
    const smaller = await image.jpeg({ quality: 65 }).toBuffer();
    if (smaller.length <= maxUploadBytes) return smaller;
  } catch {
    throw new RoomError(400, "The artwork could not be opened.");
  }
  throw new RoomError(413, "The artwork is too large.");
}

async function identify(request: Request, id: string) {
  const token =
    request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? "";
  if (!tokenPattern.test(token) || !idPattern.test(id))
    throw new RoomError(404, "This room link is unavailable.");
  const store = boothStore();
  const room = await store.room(id);
  if (!room) throw new RoomError(404, "This room link is unavailable.");
  const tokenHash = hash(token);
  const role = matches(tokenHash, room.left_hash)
    ? "left"
    : matches(tokenHash, room.right_hash)
      ? "right"
      : null;
  if (!role) throw new RoomError(404, "This room link is unavailable.");
  if (Date.parse(room.expires_at) <= Date.now())
    throw new RoomError(410, "This room has expired.");
  return { store, room, role, token } satisfies {
    store: ReturnType<typeof boothStore>;
    room: typeof room;
    role: Role;
    token: string;
  };
}

async function status(context: Awaited<ReturnType<typeof identify>>) {
  const { store, room, role, token } = context;
  const photos = await store.photos(room.id);
  return {
    role,
    expiresAt: room.expires_at,
    shotCount: room.shot_count,
    background: room.background,
    sceneBackground: room.scene_background,
    photos,
    submitted: {
      left: photos.left.length === room.shot_count,
      right: photos.right.length === room.shot_count,
    },
    guestToken: role === "left" ? guestToken(token) : undefined,
  } satisfies RoomStatus;
}

export async function getRoom(request: Request, id: string) {
  return json(await status(await identify(request, id)));
}

function iceServers(room: string) {
  const stun = { urls: "stun:stun.l.google.com:19302" };
  const urls = process.env.PHOTO_TURN_URLS?.split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  const secret = process.env.PHOTO_TURN_SECRET;
  if (!urls?.length || !secret) return [stun];
  const username = `${Math.floor(Date.now() / 1000) + 3600}:${room}`;
  return [
    stun,
    {
      urls,
      username,
      credential: createHmac("sha1", secret).update(username).digest("base64"),
    },
  ];
}

export async function liveRoomSignal(request: Request, id: string) {
  const { store, role } = await identify(request, id);
  if (!(await store.allow(`live:${id}:${role}`, 160, 60)))
    throw new RoomError(
      429,
      "Too many live connection attempts. Try again shortly.",
    );
  if (request.method === "GET") {
    return json({
      peer: await store.liveSignal(id, role === "left" ? "right" : "left"),
    });
  }
  if (Number(request.headers.get("content-length")) > 32_000)
    throw new RoomError(413, "Live connection message is too large.");
  const body = await request.text();
  const signal: unknown =
    body.length <= 32_000
      ? await new Response(body).json().catch(() => null)
      : null;
  if (
    !validSignal(signal) ||
    (signal.description &&
      signal.description.type !== (role === "left" ? "offer" : "answer"))
  )
    throw new RoomError(400, "Invalid live connection message.");
  await store.putLiveSignal(id, role, signal);
  return json({ iceServers: signal.description ? undefined : iceServers(id) });
}

export async function getRoomEvents(request: Request, id: string) {
  const config = realtimeConfig();
  if (!config) return new Response(null, { status: 204, headers });
  const { room } = await identify(request, id);
  return json(roomEventAccess(config, room.id, room.expires_at));
}

function notifyRoom(
  store: ReturnType<typeof boothStore>,
  id: string,
  change: RoomChange,
) {
  const notify = store.notify;
  if (!notify) return;
  after(async () => {
    try {
      await notify(id, change);
    } catch {
      console.warn("Duo update could not be broadcast.");
    }
  });
}

export async function getRoomArtwork(request: Request, id: string) {
  const { store } = await identify(request, id);
  const artwork = await store.photo(id, "artwork", "jpeg");
  if (!artwork) throw new RoomError(404, "This room has no custom artwork.");
  return new Response(new Uint8Array(artwork), {
    headers: { ...headers, "Content-Type": "image/jpeg" },
  });
}

export async function roomTiming(request: Request, id: string) {
  const serverReceived = Date.now();
  const { store, room, role } = await identify(request, id);
  const now = Date.now();
  if (request.method === "POST") {
    await store.setReady(id, role, now);
    notifyRoom(store, id, "timing");
  }
  const at = Number(new URL(request.url).searchParams.get("at"));
  if (request.method === "DELETE" && Number.isSafeInteger(at) && at > 0) {
    await store.clearReady(id, role, at);
    notifyRoom(store, id, "timing");
  }
  const current = request.method === "GET" ? room : await store.room(id);
  if (!current) throw new RoomError(404, "This room link is unavailable.");
  const left = current.left_ready_at ?? null;
  const right = current.right_ready_at ?? null;
  const paired =
    left !== null && right !== null && Math.abs(left - right) < duoReadyWindow;
  return json({
    armedAt: role === "left" ? left : right,
    startsAt: paired ? Math.max(left, right) + duoStartDelay : null,
    serverNow: Date.now(),
    serverReceived,
  } satisfies DuoTiming);
}

const photoFormat = (background: Background | null): PhotoFormat =>
  background === null ? "jpeg" : "png";

async function readPhoto(request: Request, format: PhotoFormat) {
  if (request.headers.get("content-type") !== `image/${format}`)
    throw new RoomError(
      415,
      format === "png"
        ? "Submit a transparent PNG cutout."
        : "Submit a JPEG image.",
    );
  if (
    !request.body ||
    Number(request.headers.get("content-length")) > maxUploadBytes
  )
    throw new RoomError(413, "Choose a photo under 2 MB.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxUploadBytes) {
        await reader.cancel();
        throw new RoomError(413, "Choose a photo under 2 MB.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

async function cleanPhoto(
  bytes: Buffer,
  { width, height }: Slot,
  format: PhotoFormat,
) {
  try {
    const image = sharp(bytes, {
      limitInputPixels: width * height,
      failOn: "warning",
    });
    const meta = await image.metadata();
    if (
      meta.format !== format ||
      meta.width !== width ||
      meta.height !== height ||
      (format === "png" && !meta.hasAlpha)
    )
      throw new Error("Invalid crop");
    return await (
      format === "png"
        ? image.png()
        : image.jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
    ).toBuffer();
  } catch {
    throw new RoomError(
      422,
      "This crop could not be read. Try taking or uploading the photo again.",
    );
  }
}

function requestRow(params: URLSearchParams, shotCount: number) {
  const row = params.get("row") ?? (shotCount === 1 ? "0" : "");
  if (!/^[0-3]$/.test(row) || Number(row) >= shotCount)
    throw new RoomError(400, "Choose a valid photo slot.");
  return Number(row);
}

export async function submitRoom(request: Request, id: string) {
  const context = await identify(request, id);
  const { store, room, role } = context;
  const row = requestRow(new URL(request.url).searchParams, room.shot_count);
  const before = await status(context);
  if (before.photos[role].includes(row)) return json(before);
  if (!(await store.allow(`submit:${id}:${role}:${row}`, 10, 600)))
    throw new RoomError(429, "Too many attempts. Try again in a few minutes.");
  const slot = duoLayout(room.shot_count).slots[
    row * 2 + (role === "right" ? 1 : 0)
  ];
  const format = photoFormat(room.scene_background);
  const bytes = await cleanPhoto(
    await readPhoto(request, format),
    slot,
    format,
  );
  if (Date.parse(room.expires_at) <= Date.now())
    throw new RoomError(410, "This room has expired.");
  await store.put(id, photoKey(role, row), bytes, format);
  notifyRoom(store, id, "photo");
  return json(await status(context));
}

export async function getRoomPhoto(request: Request, id: string) {
  const { store, room } = await identify(request, id);
  const params = new URL(request.url).searchParams;
  const row = requestRow(params, room.shot_count);
  const side = params.get("side");
  if (side !== "left" && side !== "right")
    throw new RoomError(400, "Choose a valid side.");
  const format = photoFormat(room.scene_background);
  const photo = await store.photo(id, photoKey(side, row), format);
  if (!photo) throw new RoomError(404, "This photo hasn’t been shared yet.");
  return new Response(new Uint8Array(photo), {
    headers: { ...headers, "Content-Type": `image/${format}` },
  });
}

export async function roomResult(request: Request, id: string) {
  const context = await identify(request, id);
  const { store, room } = context;
  const { submitted } = await status(context);
  if (!submitted.left || !submitted.right)
    throw new RoomError(409, "Both sides must share every photo first.");
  const layout = duoLayout(room.shot_count);
  const artwork =
    room.background === "custom" || room.scene_background === "custom"
      ? await store.photo(id, "artwork", "jpeg")
      : null;
  if (
    (room.background === "custom" || room.scene_background === "custom") &&
    !artwork
  )
    throw new Error("Room artwork is unavailable");
  const format = photoFormat(room.scene_background);
  const tiles = await Promise.all(
    layout.slots.map(async ({ x, y }, index) => {
      const input = await store.photo(
        id,
        photoKey(duoRoles[index % 2], Math.floor(index / 2)),
        format,
      );
      if (!input) throw new Error("Shared photo is unavailable");
      return { input, left: x, top: y };
    }),
  );
  const canvas = await roomCanvas(
    layout,
    room.background,
    room.shot_count === 1 ? "#ffffff" : duoPrintColor,
    artwork,
  );
  const backdrop = room.scene_background;
  const rowLayers =
    backdrop === null
      ? []
      : await renderRowBackdrops(duoPanels(layout.slots), backdrop, artwork);
  const jpeg = await canvas
    .composite([...rowLayers, ...tiles])
    .jpeg({ quality: 92 })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: {
      ...headers,
      "Content-Type": "image/jpeg",
      "Content-Disposition": 'attachment; filename="photorange-duo.jpg"',
    },
  });
}

async function renderRowBackdrops(
  rows: Slot[],
  background: Background,
  artwork: Buffer | null,
) {
  const surface = await roomCanvas(
    rows[0],
    background,
    backgrounds[background].color,
    artwork,
  );
  const input = await surface.png().toBuffer();
  return rows.map(({ x, y }) => ({ input, left: x, top: y }));
}

async function roomCanvas(
  { width, height }: { width: number; height: number },
  background: Background,
  plainColor: string,
  artwork: Buffer | null,
) {
  if (background === "custom" && artwork)
    return sharp(artwork).resize(width, height, { fit: "cover" });
  const asset = backgroundAsset(background);
  if (!asset)
    return sharp({
      create: { width, height, channels: 3, background: plainColor },
    });
  const bytes = await readFile(
    path.join(
      process.cwd(),
      "public",
      "booth-backgrounds",
      path.basename(asset),
    ),
  );
  return sharp(bytes).resize(width, height, { fit: "cover" });
}

export async function cleanupRooms(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !matches(hash(auth), hash(`Bearer ${secret}`)))
    throw new RoomError(404, "Unavailable.");
  const before = new Date(Date.now() - 600_000).toISOString();
  return json({ removed: await boothStore().cleanup(before) });
}
