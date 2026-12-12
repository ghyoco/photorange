import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@supabase/supabase-js";
import type { Background } from "@/lib/backgrounds";
import type { RoomChange } from "@/lib/room-events";
import type { LiveSignal } from "@/lib/live-signal";
import { realtimeConfig } from "./realtime";
import { duoReadyWindow, duoRoundWindow } from "@/lib/shoot";
import {
  duoRoles,
  duoRows,
  photoKey,
  roomPhotos,
  type DuoShotCount,
  type PhotoKey,
  type PhotoFormat,
  type RoomPhotos,
  type Role,
} from "@/lib/layouts";

export type Room = {
  id: string;
  left_hash: string;
  right_hash: string;
  expires_at: string;
  shot_count: DuoShotCount;
  background: Background;
  scene_background: Background | null;
  left_ready_at?: number | null;
  right_ready_at?: number | null;
};

type Store = {
  liveSignal(id: string, role: Role): Promise<unknown>;
  putLiveSignal(id: string, role: Role, signal: LiveSignal): Promise<void>;
  create(room: Room): Promise<void>;
  room(id: string): Promise<Room | null>;
  notify?: (id: string, change: RoomChange) => Promise<void>;
  setReady(id: string, role: Role, at: number): Promise<void>;
  clearReady(id: string, role: Role, at: number): Promise<void>;
  photos(id: string): Promise<RoomPhotos>;
  put(
    id: string,
    key: PhotoKey,
    bytes: Buffer,
    format: PhotoFormat,
  ): Promise<void>;
  photo(id: string, key: PhotoKey, format: PhotoFormat): Promise<Buffer | null>;
  allow(key: string, limit: number, windowSeconds: number): Promise<boolean>;
  cleanup(before: string): Promise<number>;
};

let database: DatabaseSync | undefined;

function localDatabase() {
  if (database) return database;
  const directory = path.resolve(
    /* turbopackIgnore: true */
    process.cwd(),
    process.env.PHOTO_DATA_DIRECTORY || ".data",
  );
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, "booth.sqlite"));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, left_hash TEXT, right_hash TEXT, expires_at TEXT);
    CREATE TABLE IF NOT EXISTS photos (
      room TEXT REFERENCES rooms(id) ON DELETE CASCADE, side TEXT, bytes BLOB,
      PRIMARY KEY (room, side)
    );
    CREATE TABLE IF NOT EXISTS limits (key TEXT PRIMARY KEY, hits INTEGER, reset_at INTEGER);
    CREATE TABLE IF NOT EXISTS live_signals (
      room TEXT REFERENCES rooms(id) ON DELETE CASCADE,
      role TEXT, payload TEXT NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (room, role)
    );
  `);
  migrateLocalRooms(db);
  database = db;
  return db;
}

function migrateLocalRooms(db: DatabaseSync) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const columns = db.prepare("PRAGMA table_info(rooms)").all();
    if (!columns.some(({ name }) => name === "shot_count")) {
      db.exec(
        "ALTER TABLE rooms ADD COLUMN shot_count INTEGER NOT NULL DEFAULT 1 CHECK (shot_count IN (1, 4))",
      );
    }
    if (!columns.some(({ name }) => name === "background")) {
      db.exec(
        "ALTER TABLE rooms ADD COLUMN background TEXT NOT NULL DEFAULT 'plain'",
      );
    }
    if (!columns.some(({ name }) => name === "scene_background")) {
      db.exec("ALTER TABLE rooms ADD COLUMN scene_background TEXT");
    }
    for (const role of duoRoles) {
      const name = `${role}_ready_at`;
      if (!columns.some((column) => column.name === name))
        db.exec(`ALTER TABLE rooms ADD COLUMN ${name} INTEGER`);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function localStore(): Store {
  const db = localDatabase();
  return {
    async liveSignal(id, role) {
      const row = db
        .prepare(
          "SELECT payload FROM live_signals WHERE room = ? AND role = ? AND updated_at > ?",
        )
        .get(id, role, Date.now() - 120_000);
      return typeof row?.payload === "string" ? JSON.parse(row.payload) : null;
    },
    async putLiveSignal(id, role, signal) {
      db.prepare(
        `INSERT INTO live_signals VALUES (?, ?, ?, ?)
        ON CONFLICT(room, role) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
      `,
      ).run(id, role, JSON.stringify(signal), Date.now());
    },
    async create(room) {
      db.prepare(
        "INSERT INTO rooms (id, left_hash, right_hash, expires_at, shot_count, background, scene_background) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(
        room.id,
        room.left_hash,
        room.right_hash,
        room.expires_at,
        room.shot_count,
        room.background,
        room.scene_background,
      );
    },
    async room(id) {
      return (
        (db.prepare("SELECT * FROM rooms WHERE id = ?").get(id) as
          Room | undefined) ?? null
      );
    },
    async setReady(id, role, at) {
      const field = `${role}_ready_at`;
      const partner = role === "left" ? "right_ready_at" : "left_ready_at";
      const paired =
        "COALESCE(ABS(left_ready_at - right_ready_at) < $window, 0)";
      db.prepare(
        `
        UPDATE rooms SET
          ${field} = CASE WHEN ${paired} OR ${field} IS NULL OR ${field} <= $expires THEN $now ELSE ${field} END,
          ${partner} = CASE WHEN ${paired} OR ${partner} <= $expires THEN NULL ELSE ${partner} END
        WHERE id = $id AND (NOT ${paired} OR MAX(left_ready_at, right_ready_at) <= $previousRound)
      `,
      ).run({
        $id: id,
        $now: at,
        $window: duoReadyWindow,
        $expires: at - duoReadyWindow,
        $previousRound: at - duoRoundWindow,
      });
    },
    async clearReady(id, role, at) {
      const field = `${role}_ready_at`;
      const partner = role === "left" ? "right_ready_at" : "left_ready_at";
      db.prepare(
        `UPDATE rooms SET ${field} = NULL WHERE id = ? AND ${field} = ? AND (${partner} IS NULL OR ABS(${partner} - ?) >= ?)`,
      ).run(id, at, at, duoReadyWindow);
    },
    async photos(id) {
      const rows = db.prepare("SELECT side FROM photos WHERE room = ?").all(id);
      return roomPhotos(new Set(rows.map((row) => String(row.side))));
    },
    async put(id, side, bytes) {
      db.prepare("INSERT OR IGNORE INTO photos VALUES (?, ?, ?)").run(
        id,
        side,
        bytes,
      );
    },
    async photo(id, side) {
      const row = db
        .prepare("SELECT bytes FROM photos WHERE room = ? AND side = ?")
        .get(id, side);
      return row?.bytes instanceof Uint8Array ? Buffer.from(row.bytes) : null;
    },
    async allow(key, limit, windowSeconds) {
      const now = Math.floor(Date.now() / 1000);
      const row = db
        .prepare(
          `
        INSERT INTO limits VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET
        hits = CASE WHEN reset_at <= ? THEN 1 ELSE hits + 1 END,
        reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
        RETURNING hits
      `,
        )
        .get(key, now + windowSeconds, now, now);
      return Number(row?.hits) <= limit;
    },
    async cleanup(before) {
      db.prepare("DELETE FROM limits WHERE reset_at <= ?").run(
        Math.floor(Date.now() / 1000),
      );
      return Number(
        db.prepare("DELETE FROM rooms WHERE expires_at <= ?").run(before)
          .changes,
      );
    },
  };
}

const objectKey = (id: string, key: PhotoKey, format: PhotoFormat) =>
  `${id}/${key}.${format === "jpeg" ? "jpg" : "png"}`;

function hostedStore(url: string, key: string): Store {
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const images = client.storage.from("duo-photos");
  const notify: Store["notify"] = realtimeConfig()
    ? async (id, change) => {
        const { error } = await client.rpc("booth_notify", {
          room_id: id,
          change,
        });
        if (error) throw error;
      }
    : undefined;
  return {
    notify,
    async liveSignal(id, role) {
      const { data, error } = await client
        .from("booth_live_signals")
        .select("payload")
        .eq("room", id)
        .eq("role", role)
        .gt("updated_at", new Date(Date.now() - 120_000).toISOString())
        .maybeSingle();
      if (error) throw error;
      return data?.payload ?? null;
    },
    async putLiveSignal(id, role, signal) {
      const { error } = await client.from("booth_live_signals").upsert({
        room: id,
        role,
        payload: signal,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    },
    async create(room) {
      const { error } = await client.from("booth_rooms").insert(room);
      if (error) throw error;
    },
    async room(id) {
      const { data, error } = await client
        .from("booth_rooms")
        .select()
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data as Room | null;
    },
    async setReady(id, role, at) {
      const { error } = await client.rpc("booth_arm", {
        room_id: id,
        side: role,
        stamp: at,
        ready_ms: duoReadyWindow,
        round_ms: duoRoundWindow,
      });
      if (error) throw error;
    },
    async clearReady(id, role, at) {
      const field = `${role}_ready_at`;
      const partner = role === "left" ? "right_ready_at" : "left_ready_at";
      const { error } = await client
        .from("booth_rooms")
        .update({ [field]: null })
        .eq("id", id)
        .eq(field, at)
        .or(
          `${partner}.is.null,${partner}.lte.${at - duoReadyWindow},${partner}.gte.${at + duoReadyWindow}`,
        );
      if (error) throw error;
    },
    async photos(id) {
      const { data, error } = await images.list(id);
      if (error) throw error;
      return roomPhotos(
        new Set(data.map(({ name }) => name.replace(/\.(jpg|png)$/, ""))),
      );
    },
    async put(id, key, bytes, format) {
      const object = objectKey(id, key, format);
      const { error } = await images.upload(object, bytes, {
        contentType: `image/${format}`,
        upsert: false,
      });
      if (error) {
        const existing = await images.exists(object);
        if (!existing.data || existing.error) throw error;
      }
    },
    async photo(id, side, format) {
      const object = objectKey(id, side, format);
      const { data, error } = await images.download(object);
      if (error) {
        const existing = await images.exists(object);
        if (!existing.data) return null;
        throw error;
      }
      return Buffer.from(await data.arrayBuffer());
    },
    async allow(key, limit, windowSeconds) {
      const { data, error } = await client.rpc("booth_allow", {
        bucket_key: key,
        max_hits: limit,
        window_seconds: windowSeconds,
      });
      if (error) throw error;
      return data === true;
    },
    async cleanup(before) {
      const { data, error } = await client
        .from("booth_rooms")
        .select("id,background,scene_background")
        .lte("expires_at", before)
        .order("expires_at")
        .limit(500);
      if (error) throw error;
      const settled = await Promise.allSettled(
        data.map(async ({ id, background, scene_background }) => {
          const format = scene_background === null ? "jpeg" : "png";
          const removed = await images.remove([
            ...duoRoles.flatMap((side) =>
              duoRows.map((row) => objectKey(id, photoKey(side, row), format)),
            ),
            ...(background === "custom" || scene_background === "custom"
              ? [objectKey(id, "artwork", "jpeg")]
              : []),
          ]);
          if (removed.error) throw removed.error;
          const deleted = await client
            .from("booth_rooms")
            .delete()
            .eq("id", id);
          if (deleted.error) throw deleted.error;
        }),
      );
      if (settled.some((result) => result.status === "rejected"))
        throw new Error("Room cleanup incomplete");
      return settled.length;
    },
  };
}

export function boothStore(): Store {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) return hostedStore(url, key);
  if (
    !process.env.VERCEL &&
    !url &&
    !key &&
    (process.env.NODE_ENV === "development" ||
      process.env.PHOTO_STORAGE === "local")
  ) {
    return localStore();
  }
  throw new Error("Room storage is unavailable");
}
