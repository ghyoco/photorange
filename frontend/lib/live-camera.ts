import type {
  ImageSegmenter,
  MPMask,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import type { Motion, Point } from "./live-motion";

const width = 480;
const height = 360;

function context(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const result = canvas.getContext("2d");
  if (!result)
    throw new Error("The browser could not open the live camera canvas.");
  return result;
}

export function liveVideo() {
  const video = document.createElement("video");
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  return video;
}

function crop(source: HTMLVideoElement, ctx: CanvasRenderingContext2D) {
  const scale = Math.max(
    width / source.videoWidth,
    height / source.videoHeight,
  );
  const w = width / scale;
  const h = height / scale;
  ctx.drawImage(
    source,
    (source.videoWidth - w) / 2,
    (source.videoHeight - h) / 2,
    w,
    h,
    0,
    0,
    width,
    height,
  );
}

function maskPainter() {
  let matte: CanvasRenderingContext2D | undefined;
  let image: ImageData;
  let previous: Float32Array;
  return (mask: MPMask) => {
    if (
      !matte ||
      matte.canvas.width !== mask.width ||
      matte.canvas.height !== mask.height
    ) {
      matte = context(mask.width, mask.height);
      image = matte.createImageData(mask.width, mask.height);
      previous = mask.getAsFloat32Array().slice();
      image.data.fill(255);
    }
    const values = mask.getAsFloat32Array();
    for (let i = 0; i < values.length; i += 1) {
      const current = values[i];
      const strength =
        Math.abs(current - previous[i]) > 0.32
          ? current
          : 0.72 * current + 0.28 * previous[i];
      previous[i] = strength;
      const t = Math.min(1, Math.max(0, (strength - 0.23) / 0.62));
      image.data[4 * i + 3] = 255 * t * t * (3 - 2 * t);
    }
    matte.putImageData(image, 0, 0);
    return matte.canvas;
  };
}

function pack(
  ctx: CanvasRenderingContext2D,
  frame: HTMLCanvasElement,
  mask: HTMLCanvasElement,
) {
  ctx.clearRect(0, 0, width * 2, height);
  ctx.drawImage(frame, 0, 0);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(mask, 0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(mask, width, 0, width, height);
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width * 2, height);
  ctx.globalCompositeOperation = "source-over";
}

function point(landmark: NormalizedLandmark): Point {
  return [landmark.x, landmark.y];
}

async function loadModels() {
  const {
    FilesetResolver,
    ImageSegmenter,
    FaceLandmarker,
    HandLandmarker,
    PoseLandmarker,
  } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks("/vision-wasm");
  const options = (name: string) => ({
    baseOptions: {
      modelAssetPath: `/models/${name}`,
      delegate: "CPU" as const,
    },
    runningMode: "VIDEO" as const,
  });
  const settled = await Promise.allSettled([
    ImageSegmenter.createFromOptions(files, {
      ...options("selfie-segmenter.tflite"),
      outputConfidenceMasks: true,
    }),
    FaceLandmarker.createFromOptions(files, options("face-landmarker.task")),
    HandLandmarker.createFromOptions(files, {
      ...options("hand-landmarker.task"),
      numHands: 2,
    }),
    PoseLandmarker.createFromOptions(
      files,
      options("pose-landmarker-lite.task"),
    ),
  ]);
  const [mask, face, hand, pose] = settled;
  if (
    mask.status !== "fulfilled" ||
    face.status !== "fulfilled" ||
    hand.status !== "fulfilled" ||
    pose.status !== "fulfilled"
  ) {
    for (const model of settled)
      if (model.status === "fulfilled") model.value.close();
    throw new Error(
      "Could not load the live camera models. Try opening the stage again.",
    );
  }
  return {
    mask: mask.value,
    face: face.value,
    hand: hand.value,
    pose: pose.value,
  };
}

function paintMask(
  model: ImageSegmenter,
  frame: HTMLCanvasElement,
  time: number,
  matte: ReturnType<typeof maskPainter>,
  output: CanvasRenderingContext2D,
) {
  model.segmentForVideo(frame, time, ({ confidenceMasks }) => {
    const foreground = confidenceMasks?.[1] ?? confidenceMasks?.[0];
    if (!foreground)
      throw new Error("The live camera could not create a foreground mask.");
    pack(output, frame, matte(foreground));
  });
}

function tracker(models: Awaited<ReturnType<typeof loadModels>>) {
  let tick = 0;
  const motion: Motion = { face: [], hands: [], arms: [] };
  return (frame: HTMLCanvasElement, time: number) => {
    switch (tick++ % 3) {
      case 0: {
        const [face] = models.face.detectForVideo(frame, time).faceLandmarks;
        motion.face = face
          ? [33, 263, 205, 425, 10].map((i) => point(face[i]))
          : [];
        break;
      }
      case 1:
        motion.hands = models.hand
          .detectForVideo(frame, time)
          .landmarks.map((hand) => [point(hand[8]), point(hand[9])]);
        break;
      case 2: {
        const [pose] = models.pose.detectForVideo(frame, time).landmarks;
        motion.arms = pose
          ? [
              [11, 13, 15],
              [12, 14, 16],
            ].flatMap((side) =>
              side.every((i) => pose[i].visibility > 0.45)
                ? [side.map((i) => point(pose[i]))]
                : [],
            )
          : [];
        break;
      }
    }
    return motion;
  };
}

export async function liveCamera(abort: AbortSignal) {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    !HTMLCanvasElement.prototype.captureStream
  )
    throw new Error(
      "Live Duo needs a camera-enabled browser on HTTPS or localhost.",
    );
  const camera = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: "user",
    },
  });
  const video = liveVideo();
  const stop = () => {
    camera.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  if (abort.aborted) {
    stop();
    abort.throwIfAborted();
  }
  abort.addEventListener("abort", stop, { once: true });
  video.srcObject = camera;
  const [, models] = await Promise.all([
    video.play(),
    loadModels().then((loaded) => {
      const close = () =>
        Object.values(loaded).forEach((model) => model.close());
      if (abort.aborted) close();
      else abort.addEventListener("abort", close, { once: true });
      return loaded;
    }),
  ]);
  abort.throwIfAborted();
  const input = context(width, height);
  const output = context(width * 2, height);
  const matte = maskPainter();
  const track = tracker(models);
  const stream = output.canvas.captureStream(24);
  abort.addEventListener(
    "abort",
    () => stream.getTracks().forEach((track) => track.stop()),
    { once: true },
  );
  let lastFrame = -1;
  return {
    stream,
    frame: output.canvas,
    update(time: number) {
      if (video.readyState < 2 || video.currentTime === lastFrame) return;
      lastFrame = video.currentTime;
      crop(video, input);
      paintMask(models.mask, input.canvas, time, matte, output);
      return track(input.canvas, time);
    },
  };
}
