import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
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
  const { background, sceneBackground } = await requestedBackgrounds(request);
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
  return json({ id, hostToken: host }, 201);
}

async function requestedBackgrounds(request: Request): Promise<{
  background: Background;
  sceneBackground: Background | null;
}> {
  const body = (await request.text()).trim();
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
  return { background, sceneBackground };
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
  );
  const backdrop = room.scene_background;
  const rowLayers =
    backdrop === null
      ? []
      : await renderRowBackdrops(duoPanels(layout.slots), backdrop);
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

async function renderRowBackdrops(rows: Slot[], background: Background) {
  const surface = await roomCanvas(
    rows[0],
    background,
    backgrounds[background].color,
  );
  const input = await surface.png().toBuffer();
  return rows.map(({ x, y }) => ({ input, left: x, top: y }));
}

async function roomCanvas(
  { width, height }: { width: number; height: number },
  background: Background,
  plainColor: string,
) {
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
