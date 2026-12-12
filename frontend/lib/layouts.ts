import type { Background } from "./backgrounds";

export type Mode = "duo" | "strip" | "grid";
export type Role = "left" | "right";
export type DuoShotCount = 1 | 4;
export type RoomPhotos = Record<Role, number[]>;
export type PhotoKey = Role | `${Role}-${number}` | "artwork";
export type PhotoFormat = "jpeg" | "png";
export type Slot = { x: number; y: number; width: number; height: number };

const slot = (x: number, y: number, width: number, height: number): Slot => ({
  x,
  y,
  width,
  height,
});

export const duoRoles = ["left", "right"] as const;
export const duoRows = [0, 1, 2, 3] as const;
export const duoPrintColor = "#fff4fa";

export const liveStage = { width: 960, height: 540 };
const liveStripBorder = 24;
const liveStripGap = 16;
export const liveStripLayout = {
  width: liveStage.width + 2 * liveStripBorder,
  height:
    duoRows.length * liveStage.height +
    (duoRows.length - 1) * liveStripGap +
    2 * liveStripBorder,
  slots: duoRows.map((row) =>
    slot(
      liveStripBorder,
      liveStripBorder + row * (liveStage.height + liveStripGap),
      liveStage.width,
      liveStage.height,
    ),
  ),
};

const duoPhoto = { width: 560, height: 512 };
const duoBorder = { side: 104, top: 80, bottom: 168 };
const duoRowGap = 16;

export const photoKey = (side: Role, row: number): PhotoKey =>
  row === 0 ? side : `${side}-${row + 1}`;

export function roomPhotos(keys: ReadonlySet<string>): RoomPhotos {
  return {
    left: duoRows.filter((row) => keys.has(photoKey("left", row))),
    right: duoRows.filter((row) => keys.has(photoKey("right", row))),
  };
}

export const layouts = {
  duo: {
    name: "Split Duo",
    description: "Four shots each, one shared strip",
    width: 2 * (duoBorder.side + duoPhoto.width),
    height:
      duoBorder.top +
      duoRows.length * duoPhoto.height +
      (duoRows.length - 1) * duoRowGap +
      duoBorder.bottom,
    slots: duoRows.flatMap((row) =>
      duoRoles.map((_, column) =>
        slot(
          duoBorder.side + column * duoPhoto.width,
          duoBorder.top + row * (duoPhoto.height + duoRowGap),
          duoPhoto.width,
          duoPhoto.height,
        ),
      ),
    ),
  },
  strip: {
    name: "Solo Strip",
    description: "Three shots in a strip",
    width: 720,
    height: 1500,
    slots: [0, 1, 2].map((row) => slot(36, 36 + row * 464, 648, 440)),
  },
  grid: {
    name: "Solo Grid",
    description: "Four shots in a grid",
    width: 1200,
    height: 1200,
    slots: [0, 1, 2, 3].map((index) =>
      slot(36 + (index % 2) * 576, 36 + Math.floor(index / 2) * 576, 552, 552),
    ),
  },
} satisfies Record<
  Mode,
  {
    name: string;
    description: string;
    width: number;
    height: number;
    slots: Slot[];
  }
>;

const legacyDuo = {
  ...layouts.duo,
  width: 1200,
  height: 1500,
  slots: [slot(0, 0, 600, 1500), slot(600, 0, 600, 1500)],
};

export const duoLayout = (shotCount: DuoShotCount) =>
  shotCount === 1 ? legacyDuo : layouts.duo;

export function duoPanels(slots: Slot[]): Slot[] {
  return slots.flatMap((photo, index) =>
    index % 2 === 0
      ? [{ ...photo, width: photo.width + slots[index + 1].width }]
      : [],
  );
}

export function slotStyle(
  layout: { width: number; height: number },
  slot: Slot,
) {
  return {
    left: `${(slot.x / layout.width) * 100}%`,
    top: `${(slot.y / layout.height) * 100}%`,
    width: `${(slot.width / layout.width) * 100}%`,
    height: `${(slot.height / layout.height) * 100}%`,
  };
}

export const frames = [
  { name: "Paper", color: "#fffaf0" },
  { name: "Blush", color: "#f7c9df" },
  { name: "Butter", color: "#fff0b9" },
  { name: "Lilac", color: "#e8d9f7" },
];

export function videoStyle(slot: Slot) {
  const ratio = slot.width / slot.height;
  return {
    aspectRatio: ratio,
    width: `min(100%, ${330 * ratio}px, ${48 * ratio}vh)`,
  };
}

export const maxUploadBytes = 2 * 1024 * 1024;

export type RoomStatus = {
  role: Role;
  expiresAt: string;
  shotCount: DuoShotCount;
  background: Background;
  sceneBackground: Background | null;
  photos: RoomPhotos;
  submitted: Record<Role, boolean>;
  guestToken?: string;
};
