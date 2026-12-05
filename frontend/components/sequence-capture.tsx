"use client";

import { Camera, Timer, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { videoStyle, type Role, type Slot } from "@/lib/layouts";
import {
  applyProp,
  captureFrame,
  initialCrop,
  openCameraStream,
  photoDraft,
  type CameraFrame,
  type PhotoDraft,
} from "@/lib/photos";
import { poseHint } from "@/lib/poses";
import { removePersonBackground } from "@/lib/segmentation";
import { firstShotDelay, shotInterval } from "@/lib/shoot";
import {
  pairedStart,
  pause,
  playCue,
  type DuoCredentials,
} from "@/lib/timed-camera";
import { FaceFilter, useFaceFilter } from "./face-filter";

type Target = { row: number; slot: Slot };
type CameraState = "off" | "opening" | "on";
type Phase = "idle" | "waiting" | "taking" | "processing";

function release(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

async function prepareFrames(
  frames: CameraFrame[],
  targets: Target[],
  cutout: boolean,
  signal: AbortSignal,
) {
  const photos: PhotoDraft[] = [];
  for (const [{ photo, prop }, { slot }] of frames.map(
    (frame, index) => [frame, targets[index]] as const,
  )) {
    signal.throwIfAborted();
    const subject = cutout ? await removePersonBackground(photo) : photo;
    photos.push(
      photoDraft(applyProp(subject, prop), initialCrop, slot, cutout),
    );
  }
  return photos;
}

export function SequenceCapture({
  targets,
  role,
  duo,
  cutout = false,
  poseGuide,
  onPoseGuide,
  onComplete,
  onCancel,
}: {
  targets: Target[];
  role?: Role;
  duo?: DuoCredentials;
  cutout?: boolean;
  poseGuide: boolean;
  onPoseGuide: (enabled: boolean) => void;
  onComplete: (photos: PhotoDraft[]) => void;
  onCancel: () => void;
}) {
  const [camera, setCamera] = useState<CameraState>("off");
  const [phase, setPhase] = useState<Phase>("idle");
  const [step, setStep] = useState(0);
  const [count, setCount] = useState<number>();
  const [flash, setFlash] = useState(0);
  const [sound, setSound] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const media = useRef<MediaStream>(null);
  const action = useRef<AbortController>(null);
  const audio = useRef<AudioContext>(null);
  const filter = useFaceFilter(
    video,
    overlay,
    camera === "on" && phase !== "processing",
  );
  const busy = phase !== "idle";

  useEffect(
    () => () => {
      action.current?.abort();
      release(media.current);
      if (audio.current && audio.current.state !== "closed")
        void audio.current
          .close()
          .catch((error) =>
            console.warn("Could not close booth audio.", error),
          );
    },
    [],
  );

  async function startCamera() {
    const attempt = new AbortController();
    action.current = attempt;
    setCamera("opening");
    setError("");
    try {
      const stream = await openCameraStream();
      if (attempt.signal.aborted || !video.current) {
        release(stream);
        return;
      }
      media.current = stream;
      video.current.srcObject = stream;
      await video.current.play();
      if (!attempt.signal.aborted) setCamera("on");
    } catch {
      release(media.current);
      if (!attempt.signal.aborted) {
        setCamera("off");
        setError("Camera access failed. Check your browser permissions.");
      }
    }
  }

  function enableAudio() {
    if (!sound || !window.AudioContext) return;
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => setSound(false));
    } catch {
      setSound(false);
    }
  }

  async function countTo(deadline: number, signal: AbortSignal) {
    let previous = -1;
    while (true) {
      signal.throwIfAborted();
      if (document.hidden)
        throw new Error("Keep this tab visible while taking photos.");
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const second = Math.ceil(remaining / 1000);
      if (second !== previous) {
        setCount(second);
        if (second <= 3 && sound) playCue(audio.current);
        previous = second;
      }
      await pause(Math.min(remaining, 100), signal);
    }
    setCount(undefined);
  }

  async function collect(start: number, signal: AbortSignal) {
    const frames: CameraFrame[] = [];
    for (let index = 0; index < targets.length; index += 1) {
      setStep(index);
      await countTo(start + index * shotInterval, signal);
      if (
        !video.current ||
        video.current.readyState < 2 ||
        !media.current?.active
      )
        throw new Error(
          "The camera stopped. Close the shoot and reopen the camera.",
        );
      frames.push(
        captureFrame(
          video.current,
          filter.prop === "none" ? null : overlay.current,
        ),
      );
      setFlash((previous) => previous + 1);
      if (sound) playCue(audio.current, true);
    }
    return frames;
  }

  async function shoot(together?: DuoCredentials) {
    if (busy || camera !== "on") return;
    const attempt = new AbortController();
    action.current = attempt;
    const { signal } = attempt;
    enableAudio();
    setError("");
    setStep(0);
    setPhase(together ? "waiting" : "taking");
    try {
      const start = together
        ? await pairedStart(together, signal)
        : Date.now() + firstShotDelay;
      signal.throwIfAborted();
      setPhase("taking");
      const frames = await collect(start, signal);
      setPhase("processing");
      const photos = await prepareFrames(frames, targets, cutout, signal);
      if (!signal.aborted) onComplete(photos);
    } catch (error) {
      if (!signal.aborted)
        setError(
          error instanceof Error
            ? error.message
            : "The timed shoot stopped. Try again.",
        );
    } finally {
      if (!signal.aborted) {
        setPhase("idle");
        setCount(undefined);
      }
    }
  }

  const target = targets[step] ?? targets[0];
  return (
    <section className="editor" aria-label="Timed shoot">
      <header className="editor-heading">
        <div>
          <h2>Timed shoot</h2>
          <p>
            {targets.length} {targets.length === 1 ? "shot" : "shots"}. Review
            them before sharing or downloading.
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close timed shoot"
          onClick={onCancel}
        >
          <X size={20} />
        </button>
      </header>
      {camera !== "off" && (
        <div className="video-wrap" style={videoStyle(target.slot)}>
          <video ref={video} autoPlay playsInline muted />
          <canvas className="face-overlay" ref={overlay} aria-hidden="true" />
          {poseGuide && <div className="pose-framing" aria-hidden="true" />}
          {flash > 0 && (
            <span key={flash} className="shutter-flash" aria-hidden="true" />
          )}
          {count !== undefined && (
            <span className="countdown" aria-live="polite">
              {count}
            </span>
          )}
        </div>
      )}
      {poseGuide && (
        <p className="pose-hint" aria-live="polite">
          Photo {target.row + 1}. {poseHint(target.row, role)}
        </p>
      )}
      <fieldset className="shoot-settings" disabled={busy}>
        <label className="pose-toggle">
          <input
            type="checkbox"
            checked={poseGuide}
            onChange={(event) => onPoseGuide(event.target.checked)}
          />
          Pose guide
        </label>
        <label className="pose-toggle">
          <input
            type="checkbox"
            checked={sound}
            onChange={(event) => setSound(event.target.checked)}
          />
          Countdown sound
        </label>
        {camera === "on" && <FaceFilter filter={filter} />}
      </fieldset>
      <div className="editor-actions">
        {camera !== "on" ? (
          <button
            className="primary"
            type="button"
            disabled={camera === "opening"}
            onClick={startCamera}
          >
            <Camera size={18} />{" "}
            {camera === "opening" ? "Starting camera…" : "Open camera"}
          </button>
        ) : (
          <>
            <button
              className="primary"
              type="button"
              disabled={busy}
              onClick={() => void shoot()}
            >
              <Timer size={18} /> {duo ? "Shoot on my own" : "Start countdown"}
            </button>
            {duo && (
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={() => void shoot(duo)}
              >
                <UsersRound size={18} /> Ready together
              </button>
            )}
          </>
        )}
      </div>
      {phase === "waiting" && (
        <p role="status">Waiting for your friend to tap Ready together…</p>
      )}
      {phase === "processing" && <p role="status">Preparing your photos…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
