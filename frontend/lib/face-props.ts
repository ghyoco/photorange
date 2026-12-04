import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

export const faceProps = {
  none: "No filter",
  hearts: "Heart glasses",
  antlers: "Reindeer antlers",
  ghost: "Ghost hat",
  idol: "Idol cheek stickers",
} as const;

export type FaceProp = keyof typeof faceProps;

export async function loadFaceTracker() {
  const { FaceLandmarker, FilesetResolver } =
    await import("@mediapipe/tasks-vision");
  return FaceLandmarker.createFromOptions(
    await FilesetResolver.forVisionTasks("/vision-wasm"),
    {
      baseOptions: {
        modelAssetPath: "/models/face-landmarker.task",
        delegate: "CPU",
      },
      runningMode: "VIDEO",
      numFaces: 2,
    },
  );
}

export function drawFaceProp(
  context: CanvasRenderingContext2D,
  face: NormalizedLandmark[],
  prop: Exclude<FaceProp, "none">,
  width: number,
  height: number,
) {
  const [left, right] = [face[33], face[263]];
  const dx = (right.x - left.x) * width;
  const dy = (right.y - left.y) * height;
  context.save();
  context.translate(
    ((left.x + right.x) * width) / 2,
    ((left.y + right.y) * height) / 2,
  );
  context.rotate(Math.atan2(dy, dx));
  const scale = Math.hypot(dx, dy) / 100;
  context.scale(scale, scale);
  context.lineCap = "round";
  context.lineJoin = "round";
  props[prop](context);
  context.restore();
}

function hearts(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#f96da7bd";
  ctx.strokeStyle = "#a51f5a";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.quadraticCurveTo(0, -6, 8, 0);
  ctx.stroke();
  for (const x of [-27, 27]) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.bezierCurveTo(x - 43, -16, x - 11, -31, x, -15);
    ctx.bezierCurveTo(x + 11, -31, x + 43, -16, x, 16);
    ctx.fill();
    ctx.stroke();
  }
}

function antlers(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = "#8b462d";
  ctx.lineWidth = 7;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(30, -37);
    ctx.quadraticCurveTo(62, -57, 57, -94);
    ctx.moveTo(53, -63);
    ctx.quadraticCurveTo(34, -69, 34, -83);
    ctx.moveTo(58, -77);
    ctx.quadraticCurveTo(72, -81, 76, -98);
    ctx.stroke();
    ctx.restore();
  }
}

function ghost(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#fff4fa";
  ctx.strokeStyle = "#523474";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-27, -46);
  ctx.quadraticCurveTo(-36, -93, 0, -96);
  ctx.quadraticCurveTo(30, -96, 29, -48);
  ctx.quadraticCurveTo(24, -39, 13, -48);
  ctx.quadraticCurveTo(1, -36, -10, -47);
  ctx.quadraticCurveTo(-20, -38, -27, -46);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#523474";
  ctx.beginPath();
  ctx.arc(-10, -71, 4, 0, Math.PI * 2);
  ctx.arc(10, -71, 4, 0, Math.PI * 2);
  ctx.fill();
}

function idol(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#ff79ae";
  ctx.strokeStyle = "#fff3fb";
  ctx.lineWidth = 2;
  for (const x of [-39, 39]) {
    ctx.beginPath();
    ctx.moveTo(x, 15);
    ctx.quadraticCurveTo(x + 2, 25, x + 11, 27);
    ctx.quadraticCurveTo(x + 2, 29, x, 39);
    ctx.quadraticCurveTo(x - 2, 29, x - 11, 27);
    ctx.quadraticCurveTo(x - 2, 25, x, 15);
    ctx.fill();
    ctx.stroke();
  }
}

const props = { hearts, antlers, ghost, idol };
