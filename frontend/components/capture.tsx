"use client";

import { Camera, Check, ImagePlus, RotateCcw, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { videoStyle, type Slot } from "@/lib/layouts";
import { backgroundStyle, type Background } from "@/lib/backgrounds";
import { removePersonBackground } from "@/lib/segmentation";
import {
  applyProp,
  captureFrame,
  initialCrop,
  openCameraStream,
  paintCrop,
  photoDraft,
  uploadedPhoto,
  type PhotoDraft,
} from "@/lib/photos";
import { FaceFilter, useFaceFilter } from "./face-filter";

export function Capture({
  slot,
  onSave,
  onCancel,
  label,
  pose,
  sceneBackground,
  artwork,
  initialPhoto,
}: {
  slot: Slot;
  onSave: (photo: PhotoDraft) => void;
  onCancel?: () => void;
  label: string;
  sceneBackground?: Background;
  artwork?: string;
  initialPhoto?: PhotoDraft;
  pose: {
    hint: string;
    enabled: boolean;
    onChange: (enabled: boolean) => void;
  };
}) {
  const [source, setSource] = useState(initialPhoto?.source ?? null);
  const [camera, setCamera] = useState<"off" | "starting" | "on">("off");
  const [countdown, setCountdown] = useState<number | null>(null);
  const [crop, setCrop] = useState(initialPhoto?.crop ?? initialCrop);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);
  const countTimer = useRef<number | undefined>(undefined);
  const hintId = useId();
  const filter = useFaceFilter(video, overlay, camera === "on");

  useEffect(
    () => () => {
      request.current += 1;
      stream.current?.getTracks().forEach((track) => track.stop());
      window.clearTimeout(countTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (source && preview.current)
      paintCrop(preview.current, source, crop, sceneBackground !== undefined);
  }, [source, crop, sceneBackground]);

  function stopCamera() {
    request.current += 1;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    window.clearTimeout(countTimer.current);
    setCountdown(null);
    setCamera("off");
  }

  async function openCamera() {
    const current = ++request.current;
    setError("");
    setCamera("starting");
    try {
      const media = await openCameraStream();
      if (current !== request.current || !video.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      video.current.srcObject = media;
      await video.current.play();
      if (current === request.current) setCamera("on");
    } catch (failure) {
      if (current !== request.current) return;
      stopCamera();
      setError(
        failure instanceof DOMException
          ? "Camera access failed. Check permissions or upload a photo."
          : failure instanceof Error
            ? failure.message
            : "Camera access failed.",
      );
    }
  }

  function takePhoto(remaining = 3) {
    if (remaining > 0) {
      setCountdown(remaining);
      countTimer.current = window.setTimeout(
        () => takePhoto(remaining - 1),
        1000,
      );
      return;
    }
    try {
      if (!video.current)
        throw new Error(
          "The camera stopped. Open it again to retake the photo.",
        );
      const { photo, prop } = captureFrame(
        video.current,
        filter.prop === "none" ? null : overlay.current,
      );
      stopCamera();
      void preparePhoto(() => photo, prop);
    } catch (failure) {
      setCountdown(null);
      setError(
        failure instanceof Error
          ? failure.message
          : "The photo could not be taken.",
      );
    }
  }

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    stopCamera();
    void preparePhoto(() => uploadedPhoto(file));
  }

  async function preparePhoto(
    load: () => HTMLCanvasElement | Promise<HTMLCanvasElement>,
    prop?: HTMLCanvasElement,
  ) {
    const current = request.current;
    setError("");
    setBusy(true);
    try {
      const photo = await load();
      if (current !== request.current) return;
      const prepared =
        sceneBackground === undefined
          ? photo
          : await removePersonBackground(photo);
      if (current !== request.current) return;
      setCrop(initialCrop);
      setSource(applyProp(prepared, prop));
    } catch (failure) {
      if (current === request.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "The photo could not be opened.",
        );
    } finally {
      if (current === request.current) setBusy(false);
    }
  }

  function reset() {
    setSource(null);
    setCrop(initialCrop);
    setError("");
  }

  function save() {
    if (!source) return;
    try {
      onSave(photoDraft(source, crop, slot, sceneBackground !== undefined));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The crop could not be saved.",
      );
    }
  }

  return (
    <section className="editor" aria-label={label}>
      <header className="editor-heading">
        <div>
          <h2>{label}</h2>
          <p>
            {source
              ? "Adjust the crop, then use this photo."
              : "Take a new photo or choose one from your device."}
          </p>
        </div>
        {onCancel && (
          <button
            className="icon-button"
            type="button"
            onClick={onCancel}
            aria-label="Close photo editor"
          >
            <X size={20} />
          </button>
        )}
      </header>
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Choose photo file"
        hidden
        onChange={upload}
      />
      {source ? (
        <div className="crop-editor">
          <canvas
            ref={preview}
            width={slot.width}
            height={slot.height}
            aria-label="Cropped photo preview"
            style={
              sceneBackground === undefined
                ? undefined
                : backgroundStyle(sceneBackground, false, artwork)
            }
          />
          <div className="crop-controls">
            {(
              [
                ["zoom", "Zoom", 1, 3],
                ["x", "Horizontal position", -1, 1],
                ["y", "Vertical position", -1, 1],
              ] as const
            ).map(([key, name, min, max]) => (
              <label key={key}>
                {name}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step="0.01"
                  value={crop[key]}
                  onChange={(event) =>
                    setCrop({ ...crop, [key]: Number(event.target.value) })
                  }
                />
              </label>
            ))}
            <button className="primary" onClick={save}>
              <Check size={18} /> Use photo
            </button>
            <button className="secondary" onClick={reset}>
              <RotateCcw size={16} />{" "}
              {initialPhoto ? "Replace photo" : "Start over"}
            </button>
          </div>
        </div>
      ) : (
        <>
          <label className="pose-toggle">
            <input
              type="checkbox"
              checked={pose.enabled}
              aria-describedby={pose.enabled ? hintId : undefined}
              onChange={(event) => pose.onChange(event.target.checked)}
            />
            Pose guide
          </label>
          <p className="pose-hint" id={hintId} hidden={!pose.enabled}>
            {pose.hint}
          </p>
          {camera !== "off" && (
            <div className="video-wrap" style={videoStyle(slot)}>
              <video ref={video} autoPlay playsInline muted />
              <canvas
                className="face-overlay"
                ref={overlay}
                aria-hidden="true"
              />
              {pose.enabled && (
                <div className="pose-framing" aria-hidden="true" />
              )}
              {countdown !== null && (
                <span className="countdown" aria-live="polite">
                  {countdown}
                </span>
              )}
            </div>
          )}
          {camera === "on" && (
            <FaceFilter filter={filter} disabled={countdown !== null} />
          )}
          <div className="editor-actions">
            {camera === "off" && (
              <button className="primary" disabled={busy} onClick={openCamera}>
                <Camera size={18} /> Open camera
              </button>
            )}
            {camera === "starting" && (
              <button className="primary" disabled>
                Starting camera…
              </button>
            )}
            {camera === "on" && (
              <button
                className="primary"
                disabled={countdown !== null}
                onClick={() => takePhoto()}
              >
                <Camera size={18} /> Take photo
              </button>
            )}
            <button
              className="secondary"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <ImagePlus size={18} />{" "}
              {busy
                ? sceneBackground === undefined
                  ? "Opening photo…"
                  : "Removing background…"
                : "Upload photo"}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
