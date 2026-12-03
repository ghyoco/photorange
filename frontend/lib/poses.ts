import type { Role } from "./layouts";

const poses = [
  "Look at the lens and give it a relaxed smile.",
  "Tilt your head slightly and lift one shoulder.",
  "Make a little heart with your hands.",
  "Finish with your funniest face.",
] as const;

export function poseHint(index: number, side?: Role): string {
  if (index === 1 && side) {
    const direction = side === "left" ? "right" : "left";
    return `Turn toward the ${direction} edge of your preview and laugh.`;
  }
  return poses[index % poses.length];
}
