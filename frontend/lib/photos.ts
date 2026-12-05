import { layouts, maxUploadBytes, type Mode, type Slot } from "./layouts";
import { backgroundAsset, type Background } from "./backgrounds";

export type Crop = { zoom: number; x: number; y: number };
export type PhotoDraft = {
  source: HTMLCanvasElement;
  crop: Crop;
  canvas: HTMLCanvasElement;
};
export const initialCrop: Crop = { zoom: 1, x: 0, y: 0 };

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function paintCrop(
  canvas: HTMLCanvasElement,
  source: HTMLCanvasElement,
  crop: Crop,
  transparent = false,
) {
  const { width, height } = canvas;
  const scale =
    Math.max(width / source.width, height / source.height) * crop.zoom;
  const drawWidth = source.width * scale;
  const drawHeight = source.height * scale;
  const origin = (size: number, drawSize: number, pan: number) =>
    ((size - drawSize) * (1 + pan)) / 2;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  context.clearRect(0, 0, width, height);
  if (!transparent) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(
    source,
    origin(width, drawWidth, crop.x),
    origin(height, drawHeight, crop.y),
    drawWidth,
    drawHeight,
  );
}

function resizeSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  mirror = false,
) {
  const scale = Math.min(1, 2400 / Math.max(width, height));
  const canvas = surface(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale)),
  );
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  if (mirror) {
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function cameraPhoto(video: HTMLVideoElement) {
  if (!video.videoWidth || !video.videoHeight)
    throw new Error("Wait for the camera to start.");
  return resizeSource(video, video.videoWidth, video.videoHeight, true);
}

export async function openCameraStream() {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error(
      "Camera access is unavailable here. Upload a photo instead.",
    );
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: "user",
      width: { ideal: 1920 },
      height: { ideal: 1440 },
    },
  });
}

export type CameraFrame = {
  photo: HTMLCanvasElement;
  prop?: HTMLCanvasElement;
};

export function captureFrame(
  video: HTMLVideoElement,
  overlay: HTMLCanvasElement | null,
): CameraFrame {
  const photo = cameraPhoto(video);
  const prop =
    overlay?.width && overlay.height
      ? resizeSource(overlay, overlay.width, overlay.height, true)
      : undefined;
  return { photo, prop };
}

export function applyProp(photo: HTMLCanvasElement, prop?: HTMLCanvasElement) {
  if (prop) {
    const context = photo.getContext("2d");
    if (!context)
      throw new Error("Image editing is unavailable in this browser.");
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(prop, 0, 0, photo.width, photo.height);
    context.restore();
  }
  return photo;
}

export async function uploadedPhoto(file: File) {
  if (file.size > 25 * 1024 * 1024)
    throw new Error("Choose an image under 25 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return resizeSource(image, image.naturalWidth, image.naturalHeight);
  } catch {
    throw new Error(
      "This photo could not be opened. Try a JPEG, PNG, or WebP image.",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encodePhoto(
  canvas: HTMLCanvasElement,
  quality: number,
  format: "image/jpeg" | "image/png" = "image/jpeg",
) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("The photo could not be exported.")),
      format,
      quality,
    );
  });
}

export async function duoCrop(canvas: HTMLCanvasElement, transparent: boolean) {
  const photo = await encodePhoto(
    canvas,
    0.92,
    transparent ? "image/png" : "image/jpeg",
  );
  if (photo.size <= maxUploadBytes) return photo;
  if (!transparent) {
    const compressed = await encodePhoto(canvas, 0.75);
    if (compressed.size <= maxUploadBytes) return compressed;
  }
  throw new Error("This photo exceeds the 2 MB submission limit.");
}

export async function readArtwork(file: File) {
  const canvas = await uploadedPhoto(file);
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#fff4fa";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const image = await encodePhoto(canvas, 0.88);
  const smaller =
    image.size > maxUploadBytes ? await encodePhoto(canvas, 0.68) : image;
  if (smaller.size > maxUploadBytes)
    throw new Error("Choose a less detailed artwork image.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The artwork couldn’t be read."));
    reader.readAsDataURL(smaller);
  });
}

export async function composeSolo(
  mode: Exclude<Mode, "duo">,
  photos: HTMLCanvasElement[],
  color: string,
  background: Background,
  artwork?: string,
) {
  const layout = layouts[mode];
  const canvas = surface(layout.width, layout.height);
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  context.fillStyle = color;
  context.fillRect(0, 0, layout.width, layout.height);
  const asset = background === "custom" ? artwork : backgroundAsset(background);
  if (asset) await paintBackground(context, asset, layout.width, layout.height);
  layout.slots.forEach(({ x, y }, index) =>
    context.drawImage(photos[index], x, y),
  );
  return encodePhoto(canvas, 0.94);
}

async function paintBackground(
  context: CanvasRenderingContext2D,
  asset: string,
  width: number,
  height: number,
) {
  const image = new Image();
  image.src = asset;
  await image.decode().catch(() => {
    throw new Error(
      "The background couldn’t be loaded. Try downloading again.",
    );
  });
  const scale = Math.max(
    width / image.naturalWidth,
    height / image.naturalHeight,
  );
  const scaledWidth = image.naturalWidth * scale;
  const scaledHeight = image.naturalHeight * scale;
  context.drawImage(
    image,
    (width - scaledWidth) / 2,
    (height - scaledHeight) / 2,
    scaledWidth,
    scaledHeight,
  );
}

export function cropSurface(
  source: HTMLCanvasElement,
  crop: Crop,
  slot: Slot,
  transparent = false,
) {
  const canvas = surface(slot.width, slot.height);
  paintCrop(canvas, source, crop, transparent);
  return canvas;
}

export function photoDraft(
  source: HTMLCanvasElement,
  crop: Crop,
  slot: Slot,
  transparent: boolean,
): PhotoDraft {
  return { source, crop, canvas: cropSurface(source, crop, slot, transparent) };
}

export function downloadPhoto(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
