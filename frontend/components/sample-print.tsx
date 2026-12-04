import { duoPanels, layouts, slotStyle, type Mode } from "@/lib/layouts";
import {
  backgrounds,
  backgroundStyle,
  backdropName,
  type Background,
} from "@/lib/backgrounds";
import Image from "next/image";
import { Flower2, Heart, Sparkles } from "lucide-react";

const examples = {
  duo: [0, 1, 2, 3, 4, 1, 0, 3],
  strip: [0, 2, 4],
  grid: [0, 1, 2, 3],
} satisfies Record<Mode, number[]>;

export function SamplePrint({
  mode,
  background = "plain",
  artwork,
  sceneBackground,
}: {
  mode: Mode;
  background?: Background;
  artwork?: string;
  sceneBackground?: Background;
}) {
  const layout = layouts[mode];
  return (
    <figure className={`sample sample-${mode}`}>
      <div className="sample-stickers" aria-hidden="true">
        <span className="sticker sticker-heart">
          <Heart />
        </span>
        <span className="sticker sticker-flower">
          <Flower2 />
        </span>
        <Sparkles className="sticker-sparks" />
        <span className="sticker-dot" />
      </div>
      <div className="sample-paper" aria-hidden="true">
        <div
          className={`sample-sheet${background === "custom" ? " sample-full-sheet" : ""}`}
          style={{
            aspectRatio: layout.width / layout.height,
            ...backgroundStyle(background, false, artwork),
          }}
        >
          {sceneBackground !== undefined &&
            duoPanels(layout.slots).map((row) => (
              <div
                key={row.y}
                className="print-backdrop"
                style={{
                  ...slotStyle(layout, row),
                  ...backgroundStyle(sceneBackground, false, artwork),
                }}
              />
            ))}
          {layout.slots.map((slot, index) => (
            <Image
              key={index}
              className={`sample-photo${sceneBackground === undefined ? "" : " sample-cutout"}`}
              src={`/booth-samples/portrait-${examples[mode][index]}${sceneBackground === undefined ? "" : "-cutout"}.webp`}
              alt=""
              width={512}
              height={512}
              unoptimized
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : undefined}
              style={slotStyle(layout, slot)}
            />
          ))}
        </div>
      </div>
      <figcaption aria-live="polite">
        <span>Sample print</span>
        <strong>
          {sceneBackground !== undefined
            ? backdropName(sceneBackground)
            : background === "plain"
              ? layout.name
              : backgrounds[background].name}
        </strong>
      </figcaption>
    </figure>
  );
}
