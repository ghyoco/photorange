import { backgrounds, backgroundAsset, type Background } from "./backgrounds";
import { liveStage } from "./layouts";
import {
  contact,
  emptyMotion,
  foregroundArm,
  foregroundHand,
  mapped,
  palmsMeet,
  place,
  type Contact,
  type Motion,
  type Point,
} from "./live-motion";

const { width: stageWidth, height: stageHeight } = liveStage;

const vertex = `#version 300 es
out vec2 stage;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  stage = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D mediaTexture;
uniform vec3 placement;
uniform vec4 deformation;
uniform vec2 arm[3];
uniform bool armOnly;
in vec2 stage;
out vec4 pixel;

float segment(vec2 p, vec2 a, vec2 b) {
  p -= a;
  b -= a;
  return length(p - b * clamp(dot(p, b) / max(dot(b, b), 0.0001), 0.0, 1.0));
}

vec3 sampleHalf(vec2 uv, float halfStart) {
  vec2 edge = 0.5 / vec2(textureSize(mediaTexture, 0));
  return texture(mediaTexture, clamp(vec2(uv.x * 0.5 + halfStart, uv.y),
    vec2(halfStart, 0.0) + edge, vec2(halfStart + 0.5, 1.0) - edge)).rgb;
}

float matte(vec2 uv) {
  return dot(sampleHalf(uv, 0.5), vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  float r = length((stage - deformation.xy) * vec2(1.0, 0.75));
  vec2 p = stage - deformation.zw * exp(-r * r / 0.0023);
  vec2 uv = (p - placement.xy) / (placement.z * vec2(1.0, 1.333333));
  uv.x = 1.0 - uv.x;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
  float a = matte(uv);
  if (a < 0.035) discard;
  vec3 color = clamp(sampleHalf(uv, 0.0) / max(a, 0.08), 0.0, 1.0);
  float alpha = smoothstep(0.055, 0.94, a);
  if (a > 0.06 && a < 0.94) {
    vec2 stepSize = vec2(2.0, 1.0) / vec2(textureSize(mediaTexture, 0));
    float weight = 1.0;
    float sum = alpha;
    for (int i = 0; i < 4; i++) {
      vec2 dir = i < 2 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
      vec2 nearUV = uv + dir * stepSize * (i % 2 == 0 ? -1.0 : 1.0) * 2.0;
      float nearAlpha = matte(nearUV);
      vec3 nearColor = clamp(sampleHalf(nearUV, 0.0) / max(nearAlpha, 0.08), 0.0, 1.0);
      float w = 0.45 * exp(-dot(color - nearColor, color - nearColor) * 15.0);
      sum += w * smoothstep(0.055, 0.94, nearAlpha);
      weight += w;
    }
    alpha = sum / weight;
    color = mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), (1.0 - alpha) * 0.25);
  }
  if (armOnly) {
    float d = min(segment(stage, mix(arm[0], arm[1], 0.3), arm[1]),
      segment(stage, arm[1], arm[2]));
    alpha *= 1.0 - smoothstep(0.05, 0.072, d);
  }
  pixel = vec4(color * alpha, alpha);
}`;

function shaderProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Could not create the live stage shader.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const details = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      console.error(details);
      throw new Error("The live stage shader could not start.");
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error("Could not link the live stage shader.");
  gl.useProgram(program);
  return program;
}

function layer(gl: WebGL2RenderingContext, center: number) {
  const placement = { x: center - 0.34, y: 0.03, scale: 0.68 };
  const warp: Contact = { center: [0, 0], push: [0, 0], velocity: [0, 0] };
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  return {
    placement,
    warp,
    texture,
    update(motion: Motion) {
      place(placement, motion.face, center);
      const map = (point: Point) => mapped(point, placement);
      return {
        targets: motion.face.slice(2).map(map),
        hands: motion.hands.map((h) => h.map(map)),
        arms: motion.arms.map((a) => a.map(map)),
      };
    },
  };
}

function backdrop(
  ctx: CanvasRenderingContext2D,
  background: Background,
  artwork?: string,
) {
  const source =
    background === "custom" ? artwork : backgroundAsset(background);
  const image = new Image();
  if (source) image.src = source;
  return () => {
    ctx.fillStyle = backgrounds[background].color;
    ctx.fillRect(0, 0, stageWidth, stageHeight);
    if (!image.naturalWidth) return;
    const scale = Math.max(
      stageWidth / image.naturalWidth,
      stageHeight / image.naturalHeight,
    );
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.drawImage(image, (stageWidth - w) / 2, (stageHeight - h) / 2, w, h);
  };
}

export function liveRenderer(
  canvas: HTMLCanvasElement,
  background: Background,
  artwork: string | undefined,
  abort: AbortSignal,
  onFailure: () => void,
) {
  const surface = document.createElement("canvas");
  surface.width = stageWidth;
  surface.height = stageHeight;
  const gl = surface.getContext("webgl2", { antialias: false, depth: false });
  const ctx = canvas.getContext("2d");
  if (!gl || !ctx)
    throw new Error(
      "Live Duo needs WebGL 2. You can still use the Split Duo editor.",
    );
  surface.addEventListener("webglcontextlost", onFailure, { signal: abort });
  const program = shaderProgram(gl);
  const [transform, warp, armPath, armOnly] = [
    "placement",
    "deformation",
    "arm[0]",
    "armOnly",
  ].map((key) => gl.getUniformLocation(program, key));
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const left = layer(gl, 0.3);
  const right = layer(gl, 0.7);
  const drawBackdrop = backdrop(ctx, background, artwork);
  abort.addEventListener(
    "abort",
    () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
    { once: true },
  );
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let ring: Point | undefined;
  let ringTime = -Infinity;
  let overlapping = false;

  function draw(person: typeof left, source?: TexImageSource, arm?: Point[]) {
    if (!gl) return;
    gl.bindTexture(gl.TEXTURE_2D, person.texture);
    if (source)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        source,
      );
    gl.uniform3f(
      transform,
      person.placement.x,
      person.placement.y,
      person.placement.scale,
    );
    gl.uniform4f(warp, ...person.warp.center, ...person.warp.push);
    gl.uniform1i(armOnly, arm ? 1 : 0);
    if (arm) gl.uniform2fv(armPath, arm.flat());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return (
    time: number,
    dt: number,
    local: HTMLCanvasElement,
    remote: HTMLVideoElement,
    host: boolean,
    own: Motion,
    other = emptyMotion,
  ) => {
    const remoteFrame = remote.readyState >= 2 ? remote : undefined;
    const first = host ? local : remoteFrame;
    const second = host ? remoteFrame : local;
    const a = left.update(host ? own : other);
    const b = right.update(host ? other : own);
    contact(left.warp, a.targets, b.hands, dt);
    contact(right.warp, b.targets, a.hands, dt);
    const front =
      foregroundArm(a.arms, b.arms) ?? foregroundHand(a.hands, b.targets);
    const hit = palmsMeet(a.hands, b.hands);
    if (hit && !overlapping) {
      ring = hit;
      ringTime = time;
    }
    overlapping = Boolean(hit);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (first) draw(left, first);
    if (second) draw(right, second);
    if (first && second && front) draw(left, undefined, front);
    drawBackdrop();
    ctx.drawImage(surface, 0, 0);
    const age = (time - ringTime) / 450;
    if (ring && age < 1 && !reducedMotion.matches) {
      ctx.beginPath();
      ctx.arc(
        ring[0] * stageWidth,
        ring[1] * stageHeight,
        10 + age * 48,
        0,
        Math.PI * 2,
      );
      ctx.strokeStyle = `rgba(255, 224, 151, ${1 - age})`;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    return Boolean(remoteFrame);
  };
}
