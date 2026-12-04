"use client";

import {
  Camera,
  Check,
  ChevronLeft,
  ImagePlus,
  UsersRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  backgrounds,
  backdropName,
  backgroundStyle,
  isBackground,
  type Background,
} from "@/lib/backgrounds";
import { layouts, type Mode } from "@/lib/layouts";
import { readArtwork } from "@/lib/photos";
import { SamplePrint } from "./sample-print";

const themes = (Object.keys(backgrounds) as Background[]).filter(
  (id) => id !== "custom",
);

export function BackgroundPicker({
  mode,
  background,
  artwork,
  onArtwork,
  sceneBackground,
  onSceneChange,
  onChange,
  onBack,
  onStart,
  creating,
  error,
}: {
  mode: Mode;
  background: Background;
  artwork?: string;
  onArtwork: (image: string) => void;
  sceneBackground: Background | null;
  onSceneChange: (background: Background | null) => void;
  onChange: (background: Background) => void;
  onBack: () => void;
  onStart: () => void;
  creating: boolean;
  error: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [artworkError, setArtworkError] = useState("");
  const options = artwork ? [...themes, "custom" as const] : themes;
  useEffect(() => {
    heading.current?.focus();
  }, []);

  async function upload(file?: File) {
    if (!file) return;
    setLoading(true);
    setArtworkError("");
    try {
      onArtwork(await readArtwork(file));
      onChange("custom");
    } catch (error) {
      setArtworkError(
        error instanceof Error
          ? error.message
          : "Choose another artwork image.",
      );
    } finally {
      setLoading(false);
    }
  }
  return (
    <main
      className="shell landing background-step"
      id="main-content"
      tabIndex={-1}
    >
      <div className="landing-copy">
        <button
          className="back-button"
          type="button"
          onClick={onBack}
          disabled={creating || loading}
        >
          <ChevronLeft aria-hidden="true" size={18} /> Change layout
        </button>
        <h1 ref={heading} tabIndex={-1}>
          Choose a background
        </h1>
        <p className="subhead">
          Pick what goes around the photos in your {layouts[mode].name} print.
        </p>
        <fieldset className="background-options" disabled={creating}>
          <legend className="visually-hidden">Print background</legend>
          {options.map((id) => (
            <label className="background-option" key={id}>
              <input
                type="radio"
                name="background"
                value={id}
                checked={background === id}
                onChange={() => onChange(id)}
              />
              <span
                className="background-swatch"
                aria-hidden="true"
                style={backgroundStyle(id, true, artwork)}
              />
              <span className="background-name">{backgrounds[id].name}</span>
              {background === id && (
                <Check
                  className="background-check"
                  aria-hidden="true"
                  size={17}
                />
              )}
            </label>
          ))}
        </fieldset>
        <div className="artwork-control">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Choose custom artwork"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void upload(file);
            }}
          />
          <button
            className="secondary"
            type="button"
            disabled={loading || creating}
            onClick={() => fileInput.current?.click()}
          >
            <ImagePlus size={18} aria-hidden="true" />
            {loading
              ? "Opening artwork…"
              : artwork
                ? "Replace artwork"
                : "Upload artwork"}
          </button>
          <p className="panel-note">
            A 2400 × 2400 image works across all layouts. The crop stays
            centered.
          </p>
          {artworkError && (
            <p className="error" role="alert">
              {artworkError}
            </p>
          )}
        </div>
        {mode === "duo" && (
          <fieldset className="scene-options" disabled={creating}>
            <legend>Background behind the people</legend>
            <label>
              <input
                type="radio"
                name="duo-scene"
                checked={sceneBackground === null}
                onChange={() => onSceneChange(null)}
              />{" "}
              Keep original backgrounds
            </label>
            <label>
              <input
                type="radio"
                name="duo-scene"
                checked={sceneBackground !== null}
                onChange={() => onSceneChange("plain")}
              />{" "}
              Use a shared backdrop
            </label>
            {sceneBackground !== null && (
              <>
                <label htmlFor="scene-background">Backdrop</label>
                <select
                  id="scene-background"
                  value={sceneBackground}
                  onChange={(event) => {
                    if (isBackground(event.target.value))
                      onSceneChange(event.target.value);
                  }}
                >
                  {options.map((id) => (
                    <option key={id} value={id}>
                      {backdropName(id)}
                    </option>
                  ))}
                </select>
                <p>
                  Your device removes the original background before you share
                  each photo.
                </p>
              </>
            )}
          </fieldset>
        )}
        <button
          className="primary enter-button"
          type="button"
          onClick={onStart}
          disabled={creating || loading}
        >
          {mode === "duo" ? (
            <UsersRound size={20} aria-hidden="true" />
          ) : (
            <Camera size={20} aria-hidden="true" />
          )}
          {creating
            ? "Creating room…"
            : mode === "duo"
              ? "Create a Duo room"
              : "Start photo booth"}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="panel-note">
          {mode === "duo"
            ? "Your friend will see the same background."
            : "Your photos stay on this device."}
        </p>
      </div>
      <SamplePrint
        mode={mode}
        background={background}
        artwork={artwork}
        sceneBackground={
          mode === "duo" ? (sceneBackground ?? undefined) : undefined
        }
      />
    </main>
  );
}
