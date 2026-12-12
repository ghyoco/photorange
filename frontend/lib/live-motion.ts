export type Point = [number, number];
export type Motion = { face: Point[]; hands: Point[][]; arms: Point[][] };
export type Placement = { x: number; y: number; scale: number };
export type Contact = { center: Point; push: Point; velocity: Point };

export const emptyMotion: Motion = { face: [], hands: [], arms: [] };

function isPoint(value: unknown): value is Point {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(
      (n) => typeof n === "number" && Number.isFinite(n) && n >= -1 && n <= 2,
    )
  );
}

export function readMotion(raw: unknown): Motion | undefined {
  if (typeof raw !== "string" || raw.length > 2800) return;
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object") return;
  const { face, hands, arms } = value as Motion;
  const group = (points: unknown, length: number) =>
    Array.isArray(points) && points.length === length && points.every(isPoint);
  if (
    !(group(face, 0) || group(face, 5)) ||
    !Array.isArray(hands) ||
    hands.length > 2 ||
    !hands.every((points) => group(points, 2)) ||
    !Array.isArray(arms) ||
    arms.length > 2 ||
    !arms.every((points) => group(points, 3))
  )
    return;
  return { face, hands, arms };
}

export function mapped(point: Point, placement: Placement): Point {
  return [
    placement.x + (1 - point[0]) * placement.scale,
    placement.y + (point[1] * placement.scale * 4) / 3,
  ];
}

export function place(placement: Placement, face: Point[], center: number) {
  if (face.length === 0) return;
  const [left, right] = face;
  const eyes: Point = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
  const scale = Math.min(
    0.93,
    Math.max(0.56, 0.115 / Math.max(Math.abs(left[0] - right[0]), 0.01)),
  );
  placement.scale += (scale - placement.scale) * 0.1;
  // Let leaning move the subject instead of pinning both faces to fixed marks.
  placement.x +=
    (center - scale / 2 + (0.5 - eyes[0]) * 0.18 - placement.x) * 0.1;
  placement.y +=
    (Math.max(-0.22, Math.min(0.18, 0.37 - (eyes[1] * scale * 4) / 3)) -
      placement.y) *
    0.1;
}

const distance = (a: Point, b: Point) =>
  Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.75);

export function contact(
  state: Contact,
  targets: Point[],
  hands: Point[][],
  dt: number,
) {
  let desired: Point = [0, 0];
  for (const [i, target] of targets.entries()) {
    for (const [tip, palm] of hands) {
      const hand = i === 2 ? palm : tip;
      const radius = i === 2 ? 0.045 : 0.032;
      const overlap = Math.max(0, 1 - distance(target, hand) / radius);
      if (!overlap) continue;
      state.center = target;
      desired =
        i === 2
          ? [0, 0.022 * overlap]
          : [
              Math.sign(target[0] - palm[0]) * 0.018 * overlap,
              (target[1] - tip[1]) * 0.4,
            ];
      break;
    }
    if (desired[0] || desired[1]) break;
  }
  for (const axis of [0, 1] as const) {
    state.velocity[axis] +=
      ((desired[axis] - state.push[axis]) * 210 - state.velocity[axis] * 18) *
      dt;
    state.push[axis] += state.velocity[axis] * dt;
  }
}

export function palmsMeet(a: Point[][], b: Point[][]) {
  for (const [, left] of a)
    for (const [, right] of b) {
      if (distance(left, right) < 0.047)
        return [
          (left[0] + right[0]) / 2,
          (left[1] + right[1]) / 2,
        ] satisfies Point;
    }
}

export function foregroundArm(left: Point[][], right: Point[][]) {
  return left.find(
    ([, elbow, wrist]) =>
      wrist[0] > elbow[0] + 0.025 &&
      right.some(
        ([shoulder]) =>
          distance(wrist, shoulder) < 0.16 && wrist[1] > shoulder[1] - 0.08,
      ),
  );
}

export function foregroundHand(hands: Point[][], targets: Point[]) {
  const hand = hands.find(([tip, palm]) =>
    targets.some(
      (target, index) =>
        distance(index === 2 ? palm : tip, target) <
        (index === 2 ? 0.045 : 0.032),
    ),
  );
  return hand && [hand[1], hand[1], hand[0]];
}
