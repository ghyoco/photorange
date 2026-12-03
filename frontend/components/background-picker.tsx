"use client";

import { Camera, Check, ChevronLeft, UsersRound } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  backgrounds,
  backdropName,
  backgroundStyle,
  isBackground,
  type Background,
} from "@/lib/backgrounds";
import { layouts, type Mode } from "@/lib/layouts";
import { SamplePrint } from "./sample-print";

const options = Object.keys(backgrounds) as Background[];

export function BackgroundPicker({
  mode,
  background,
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
  sceneBackground: Background | null;
  onSceneChange: (background: Background | null) => void;
  onChange: (background: Background) => void;
  onBack: () => void;
  onStart: () => void;
  creating: boolean;
  error: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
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
          disabled={creating}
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
                style={backgroundStyle(id, true)}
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
          disabled={creating}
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
        sceneBackground={
          mode === "duo" ? (sceneBackground ?? undefined) : undefined
        }
      />
    </main>
  );
}
