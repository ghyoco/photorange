"use client";

import { Flower2, Heart, ImagePlus } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  backgrounds,
  backgroundStyle,
  backdropName,
  type Background,
} from "@/lib/backgrounds";
import {
  duoLayout,
  duoPanels,
  duoPrintColor,
  duoRoles,
  layouts,
  liveStripLayout,
  slotStyle,
  type DuoShotCount,
  type Mode,
  type Role,
  type RoomPhotos,
  type Slot,
} from "@/lib/layouts";
import { roomRequest } from "@/lib/room-client";

export function LivePrintPreview({ result }: { result?: string }) {
  const { width, height, slots } = liveStripLayout;
  return (
    <section
      className="stage"
      id="duo-print-preview"
      aria-label="Live strip preview"
      tabIndex={-1}
    >
      <div className="stage-label">Live strip preview</div>
      <div className="photo-frame frame-live">
        <div
          className="sheet"
          style={{
            aspectRatio: width / height,
            backgroundColor: duoPrintColor,
          }}
        >
          {result ? (
            <Image
              className="live-strip-image print-finished"
              src={result}
              width={width}
              height={height}
              alt="Four photos from your Live Duo shoot"
              loading="eager"
              unoptimized
            />
          ) : (
            slots.map((slot) => (
              <div
                key={slot.y}
                className="photo-slot"
                style={slotStyle(liveStripLayout, slot)}
                aria-hidden="true"
              />
            ))
          )}
        </div>
      </div>
      {!result && (
        <p className="panel-note">
          Your four shared photos will appear here after the shoot.
        </p>
      )}
    </section>
  );
}

export function TilePhoto({
  source,
  decorative = false,
}: {
  source: HTMLCanvasElement;
  decorative?: boolean;
}) {
  const target = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = target.current?.getContext("2d");
    context?.clearRect(0, 0, source.width, source.height);
    context?.drawImage(source, 0, 0);
  }, [source]);
  return (
    <canvas
      ref={target}
      width={source.width}
      height={source.height}
      aria-label={decorative ? undefined : "Selected photo crop"}
      aria-hidden={decorative || undefined}
    />
  );
}

type PreviewProps = {
  mode: Mode;
  background?: Background;
  artwork?: string;
  finished?: boolean;
  sceneBackground?: Background;
  photos?: (HTMLCanvasElement | null)[];
  shared?: { id: string; token: string; photos: RoomPhotos };
  shotCount?: DuoShotCount;
  role?: Role;
  color?: string;
  onSlot?: (slot: number) => void;
  result?: string;
};

export function Preview({
  mode,
  background = "plain",
  artwork,
  finished,
  sceneBackground,
  photos = [],
  shared,
  shotCount = 4,
  role,
  color,
  onSlot,
  result,
}: PreviewProps) {
  const layout = mode === "duo" ? duoLayout(shotCount) : layouts[mode];
  const duoStrip = mode === "duo" && shotCount === 4;
  const fullSheet = duoStrip || background === "custom";
  const paper =
    background === "plain"
      ? { backgroundColor: color ?? (duoStrip ? duoPrintColor : undefined) }
      : backgroundStyle(background, false, artwork);
  return (
    <section
      className={`stage stage-${mode}`}
      aria-label="Print preview"
      id={mode === "duo" ? "duo-print-preview" : undefined}
      tabIndex={mode === "duo" ? -1 : undefined}
    >
      <div className="stage-label">
        Print preview
        {background !== "plain" && (
          <span className="stage-theme">{backgrounds[background].name}</span>
        )}
        {sceneBackground !== undefined && (
          <span className="stage-theme">
            {backdropName(sceneBackground)} backdrop
          </span>
        )}
      </div>
      {mode === "duo" && (
        <div className="stage-stickers" aria-hidden="true">
          <Heart className="stage-heart" />
          <Flower2 className="stage-flower" />
        </div>
      )}
      <div
        className={`photo-frame frame-${mode}${duoStrip ? " frame-duo-strip" : ""}${fullSheet ? " frame-full-sheet" : ""}`}
        style={fullSheet ? undefined : paper}
      >
        {mode === "duo" && (
          <div className="print-columns" aria-hidden="true">
            {duoRoles.map((side) => (
              <span key={side}>
                {side === role ? "You" : side === "left" ? "Host" : "Guest"}
              </span>
            ))}
          </div>
        )}
        <div
          className={finished ? "sheet print-finished" : "sheet"}
          style={{
            aspectRatio: layout.width / layout.height,
            ...(fullSheet ? paper : {}),
          }}
        >
          {!result &&
            sceneBackground !== undefined &&
            duoPanels(layout.slots).map((row) => (
              <div
                key={row.y}
                className="print-backdrop"
                aria-hidden="true"
                style={{
                  ...slotStyle(layout, row),
                  ...backgroundStyle(sceneBackground, false, artwork),
                }}
              />
            ))}
          {result ? (
            <div
              className="result-image"
              role="img"
              aria-label={
                shotCount === 4
                  ? "Finished four-row Duo strip"
                  : "Finished two-person portrait"
              }
              style={{ backgroundImage: `url("${result}")` }}
            />
          ) : (
            layout.slots.map((slot, index) => {
              const side = duoRoles[index % 2];
              const row = Math.floor(index / 2);
              const photo = photos[index];
              const saved =
                mode === "duo" && shared?.photos[side].includes(row);
              const active =
                onSlot && (mode !== "duo" || (role === side && !saved));
              const label = `Photo ${(mode === "duo" ? row : index) + 1}`;
              const participant =
                side === role ? "Your" : side === "left" ? "Host" : "Guest";
              const style = slotStyle(layout, slot);
              const content =
                saved && shared ? (
                  <SharedTile
                    {...shared}
                    side={side}
                    row={row}
                    slot={slot}
                    label={`${participant} photo ${row + 1}`}
                  />
                ) : photo ? (
                  <TilePhoto source={photo} />
                ) : (
                  <div className="slot-content">
                    <span className="slot-icon">
                      <ImagePlus aria-hidden="true" />
                    </span>
                    <span>{label}</span>
                  </div>
                );
              const className = `photo-slot slot-${mode === "duo" ? index % 2 : index}${sceneBackground === undefined ? "" : " cutout-slot"}`;
              return active ? (
                <button
                  key={index}
                  style={style}
                  className={className}
                  onClick={() => onSlot(index)}
                  aria-label={`${photo ? "Replace" : "Add"} ${label.toLowerCase()} in preview`}
                >
                  {content}
                </button>
              ) : (
                <div key={index} style={style} className={className}>
                  {content}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}

function SharedTile({
  id,
  token,
  side,
  row,
  slot,
  label,
}: {
  id: string;
  token: string;
  side: Role;
  row: number;
  slot: Slot;
  label: string;
}) {
  const [src, setSrc] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState(-1);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    roomRequest(id, token, {
      photo: { side, row },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    })
      .then((response) => response.blob())
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedAttempt(attempt);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, token, side, row, attempt]);

  if (src)
    return (
      <Image
        className="shared-photo"
        src={src}
        alt={label}
        width={slot.width}
        height={slot.height}
        unoptimized
      />
    );
  if (failedAttempt === attempt)
    return (
      <button
        type="button"
        className="retry-tile"
        onClick={() => setAttempt(attempt + 1)}
        aria-label={`Retry preview for ${label.toLowerCase()}`}
      >
        Retry preview
      </button>
    );
  return <span className="tile-loading">Loading photo…</span>;
}
