import type { ImageSegmenter, MPMask } from "@mediapipe/tasks-vision";

let segmenter: Promise<ImageSegmenter> | undefined;

function loadSegmenter() {
  segmenter ??= import("@mediapipe/tasks-vision")
    .then(async ({ FilesetResolver, ImageSegmenter }) =>
      ImageSegmenter.createFromOptions(
        await FilesetResolver.forVisionTasks("/vision-wasm"),
        {
          baseOptions: {
            modelAssetPath: "/models/selfie-segmenter.tflite",
            delegate: "CPU",
          },
          runningMode: "IMAGE",
          outputConfidenceMasks: true,
        },
      ),
    )
    .catch(() => {
      segmenter = undefined;
      throw new Error(
        "Background removal couldn’t start. Try again or create a room with original backgrounds.",
      );
    });
  return segmenter;
}

function canvasContext(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  return context;
}

function alphaMask(mask: MPMask) {
  const context = canvasContext(mask.width, mask.height);
  const image = context.createImageData(mask.width, mask.height);
  const values = mask.getAsFloat32Array();
  let foreground = 0;
  for (let index = 0; index < values.length; index += 1) {
    const strength = Math.min(1, Math.max(0, (values[index] - 0.28) / 0.58));
    image.data[index * 4 + 3] = strength * 255;
    if (strength > 0.65) foreground += 1;
  }
  if (foreground < values.length * 0.02)
    throw new Error(
      "No person was detected. Try a clearer photo of your face and shoulders.",
    );
  context.putImageData(image, 0, 0);
  return context.canvas;
}

export async function removePersonBackground(source: HTMLCanvasElement) {
  const model = await loadSegmenter();
  const scale = Math.min(1, 512 / Math.max(source.width, source.height));
  const input = canvasContext(
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  );
  input.drawImage(source, 0, 0, input.canvas.width, input.canvas.height);
  let alpha: HTMLCanvasElement | undefined;
  model.segment(input.canvas, ({ confidenceMasks }) => {
    const person = confidenceMasks?.[1] ?? confidenceMasks?.[0];
    if (person) alpha = alphaMask(person);
  });
  if (!alpha)
    throw new Error(
      "The cutout couldn’t be created. Try taking or uploading the photo again.",
    );
  const output = canvasContext(source.width, source.height);
  output.drawImage(source, 0, 0);
  output.globalCompositeOperation = "destination-in";
  output.drawImage(alpha, 0, 0, source.width, source.height);
  return output.canvas;
}
