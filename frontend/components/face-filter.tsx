"use client";

import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import { useEffect, useState, type RefObject } from "react";
import {
  drawFaceProp,
  faceProps,
  loadFaceTracker,
  type FaceProp,
} from "@/lib/face-props";

type FilterStatus = "loading" | "searching" | "tracking" | "failed";

export function useFaceFilter(
  video: RefObject<HTMLVideoElement | null>,
  overlay: RefObject<HTMLCanvasElement | null>,
  active: boolean,
) {
  const [prop, setProp] = useState<FaceProp>("none");
  const [status, setStatus] = useState<FilterStatus>("loading");

  useEffect(() => {
    const camera = video.current;
    const canvas = overlay.current;
    const context = canvas?.getContext("2d");
    if (!camera || !canvas || !context || !active || prop === "none") return;
    let stopped = false;
    let animation = 0;
    let tracker: FaceLandmarker | undefined;
    let lastFrame = -1;
    let lastRun = -Infinity;

    function fail() {
      if (stopped) return;
      if (canvas) context?.clearRect(0, 0, canvas.width, canvas.height);
      setStatus("failed");
    }

    function update(now: number) {
      if (
        stopped ||
        !tracker ||
        !camera ||
        !canvas ||
        !context ||
        prop === "none"
      )
        return;
      animation = requestAnimationFrame(update);
      if (
        document.hidden ||
        camera.readyState < 2 ||
        camera.currentTime === lastFrame ||
        now - lastRun < 75
      )
        return;
      lastFrame = camera.currentTime;
      lastRun = now;
      const width = Math.min(960, camera.videoWidth);
      const height = Math.round(
        (width * camera.videoHeight) / camera.videoWidth,
      );
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.clearRect(0, 0, width, height);
      try {
        const { faceLandmarks } = tracker.detectForVideo(camera, now);
        for (const face of faceLandmarks)
          drawFaceProp(context, face, prop, canvas.width, canvas.height);
        setStatus(faceLandmarks.length ? "tracking" : "searching");
      } catch {
        cancelAnimationFrame(animation);
        fail();
      }
    }

    void loadFaceTracker()
      .then((model) => {
        if (stopped) {
          model.close();
          return;
        }
        tracker = model;
        animation = requestAnimationFrame(update);
      })
      .catch(fail);

    return () => {
      stopped = true;
      cancelAnimationFrame(animation);
      tracker?.close();
      context.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [active, overlay, prop, video]);

  return {
    prop,
    status,
    setProp: (next: FaceProp) => {
      setStatus("loading");
      setProp(next);
    },
  };
}

const messages = {
  loading: "Loading filter…",
  searching: "Move your face into view.",
  tracking: "",
  failed:
    "This filter couldn’t load. Choose another filter or continue without one.",
};

export function FaceFilter({
  filter,
  disabled,
}: {
  filter: ReturnType<typeof useFaceFilter>;
  disabled?: boolean;
}) {
  return (
    <div className="filter-control">
      <label>
        AR filter
        <select
          disabled={disabled}
          value={filter.prop}
          onChange={(event) => filter.setProp(event.target.value as FaceProp)}
        >
          {Object.entries(faceProps).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {filter.prop !== "none" && messages[filter.status] && (
        <p className="panel-note" role="status">
          {messages[filter.status]}
        </p>
      )}
    </div>
  );
}
