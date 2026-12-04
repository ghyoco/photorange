export const backgrounds = {
  plain: { name: "Plain", color: "#fff4fa" },
  valentine: { name: "Valentine’s", color: "#f7d6e5" },
  christmas: { name: "Christmas", color: "#f4eadd" },
  halloween: { name: "Halloween", color: "#ddd0ef" },
  "kpop-idol": { name: "K-pop Idol", color: "#deddf8" },
  custom: { name: "Custom artwork", color: "#fff4fa" },
} as const;

export type Background = keyof typeof backgrounds;

export const backdropName = (background: Background) =>
  background === "plain" ? "Studio Blush" : backgrounds[background].name;

export function isBackground(value: unknown): value is Background {
  return typeof value === "string" && Object.hasOwn(backgrounds, value);
}

export function backgroundAsset(background: Background, thumbnail = false) {
  if (background === "plain" || background === "custom") return null;
  return `/booth-backgrounds/${background}${thumbnail ? "-thumb" : ""}.webp`;
}

export function backgroundStyle(
  background: Background,
  thumbnail = false,
  artwork?: string,
) {
  const asset =
    background === "custom" ? artwork : backgroundAsset(background, thumbnail);
  return {
    backgroundColor: backgrounds[background].color,
    backgroundImage: asset ? `url("${asset}")` : undefined,
  };
}
