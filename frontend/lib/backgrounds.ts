export const backgrounds = {
  plain: { name: "Plain", color: "#fff4fa" },
  "christmas-nordic-storybook": { name: "Nordic Storybook", color: "#183828" },
  "valentine-coquette-postcard": {
    name: "Coquette Postcard",
    color: "#f8e8e8",
  },
  "y2k-chrome-pop": { name: "Y2K Chrome Pop", color: "#e8e8f8" },
  "retro-analog-film": { name: "Retro Analog Film", color: "#181818" },
  "botanical-herbarium": { name: "Botanical Herbarium", color: "#f4f1df" },
  "birthday-riso-party": { name: "Birthday Riso Party", color: "#f8f8d8" },
  valentine: { name: "Valentine’s", color: "#f7d6e5" },
  christmas: { name: "Christmas", color: "#f4eadd" },
  halloween: { name: "Halloween", color: "#ddd0ef" },
  "kpop-idol": { name: "K-pop Idol", color: "#deddf8" },
  custom: { name: "Custom artwork", color: "#fff4fa" },
} as const;

export type Background = keyof typeof backgrounds;

export const selectableBackgrounds = [
  "plain",
  "christmas-nordic-storybook",
  "valentine-coquette-postcard",
  "y2k-chrome-pop",
  "retro-analog-film",
  "botanical-herbarium",
  "birthday-riso-party",
] as const satisfies readonly Background[];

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
