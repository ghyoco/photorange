export const firstShotDelay = 4000;
export const shotInterval = 4000;
export const duoReadyWindow = 45_000;
export const duoStartDelay = 8000;
export const duoRoundWindow = duoStartDelay + shotInterval * 3 + 2000;

export type DuoTiming = {
  armedAt: number | null;
  startsAt: number | null;
  serverNow: number;
  serverReceived: number;
};
