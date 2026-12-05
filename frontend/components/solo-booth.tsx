"use client";

import {
  Camera,
  Check,
  ChevronLeft,
  Download,
  Plus,
  Timer,
} from "lucide-react";
import { useState } from "react";
import type { Background } from "@/lib/backgrounds";
import { frames, layouts, type Mode } from "@/lib/layouts";
import { composeSolo, downloadPhoto } from "@/lib/photos";
import { poseHint } from "@/lib/poses";
import { Capture } from "./capture";
import { Preview } from "./preview";
import { SequenceCapture } from "./sequence-capture";

export function SoloBooth({
  mode,
  background,
  artwork,
  goBack,
}: {
  mode: Exclude<Mode, "duo">;
  background: Background;
  artwork?: string;
  goBack: () => void;
}) {
  const layout = layouts[mode];
  const [photos, setPhotos] = useState<(HTMLCanvasElement | null)[]>(() =>
    layout.slots.map(() => null),
  );
  const [selected, setSelected] = useState<number | null>(null);
  const [timed, setTimed] = useState(false);
  const [poseGuide, setPoseGuide] = useState(false);
  const [frame, setFrame] = useState(frames[0].color);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const count = photos.filter(Boolean).length;
  const targets = layout.slots.flatMap((slot, row) =>
    photos[row] ? [] : [{ row, slot }],
  );

  async function save() {
    const complete = photos.filter((photo) => photo !== null);
    if (complete.length !== layout.slots.length) return;
    setError("");
    setSaving(true);
    try {
      downloadPhoto(
        await composeSolo(mode, complete, frame, background, artwork),
        `photorange-${mode}.jpg`,
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The photo could not be downloaded.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="shell inner" id="main-content" tabIndex={-1}>
      <button className="back-button" onClick={goBack}>
        <ChevronLeft size={18} /> All modes
      </button>
      <h1>
        {layout.name}
        <span className="headline-period">.</span>
      </h1>
      <p className="subhead">
        {background === "plain"
          ? "Fill every slot, choose a frame color, and save your photo."
          : "Fill your photo slots, then download the print with your chosen background."}
      </p>
      <div className="booth-layout">
        <section className="panel work-panel">
          {timed ? (
            <SequenceCapture
              targets={targets}
              poseGuide={poseGuide}
              onPoseGuide={setPoseGuide}
              onCancel={() => setTimed(false)}
              onComplete={(replacements) => {
                const next = [...photos];
                targets.forEach(({ row }, index) => {
                  next[row] = replacements[index].canvas;
                });
                setPhotos(next);
                setTimed(false);
              }}
            />
          ) : selected === null ? (
            <>
              <h2>Your photos</h2>
              <p className="panel-intro">
                {count} of {layout.slots.length} added
              </p>
              {targets.length > 0 && (
                <button
                  className="secondary timed-entry"
                  type="button"
                  onClick={() => setTimed(true)}
                >
                  <Timer size={18} /> Start timed shoot
                </button>
              )}
              <div className="shot-list">
                {photos.map((photo, index) => (
                  <button
                    className="shot-option"
                    key={index}
                    onClick={() => setSelected(index)}
                  >
                    {photo ? <Check size={18} /> : <Plus size={18} />}{" "}
                    <span>Photo {index + 1}</span>
                    <small>{photo ? "Replace" : "Add photo"}</small>
                  </button>
                ))}
              </div>
              {background === "plain" && (
                <fieldset className="colors">
                  <legend>Frame color</legend>
                  {frames.map(({ name, color }) => (
                    <button
                      key={color}
                      type="button"
                      className="swatch"
                      title={name}
                      aria-label={name}
                      aria-pressed={frame === color}
                      style={{ backgroundColor: color }}
                      onClick={() => setFrame(color)}
                    >
                      {frame === color && <Check size={16} />}
                    </button>
                  ))}
                </fieldset>
              )}
              <button
                className="primary enter-button"
                disabled={count !== layout.slots.length || saving}
                onClick={save}
              >
                <Download size={18} /> Download photo
              </button>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
            </>
          ) : (
            <Capture
              key={selected}
              slot={layout.slots[selected]}
              label={`Photo ${selected + 1}`}
              pose={{
                hint: poseHint(selected),
                enabled: poseGuide,
                onChange: setPoseGuide,
              }}
              onCancel={() => setSelected(null)}
              onSave={(photo) => {
                setPhotos((current) =>
                  current.map((old, index) =>
                    index === selected ? photo.canvas : old,
                  ),
                );
                const next = photos.findIndex(
                  (old, index) => old === null && index !== selected,
                );
                setSelected(next === -1 ? null : next);
              }}
            />
          )}
        </section>
        <Preview
          mode={mode}
          background={background}
          artwork={artwork}
          finished={count === layout.slots.length}
          photos={photos}
          color={frame}
          onSlot={timed ? undefined : setSelected}
        />
      </div>
      <div className="feature-line">
        <span>
          <Camera /> Photos stay on this device
        </span>
      </div>
    </main>
  );
}
