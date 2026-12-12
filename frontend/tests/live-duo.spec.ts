import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import {
  contact,
  foregroundArm,
  foregroundHand,
  palmsMeet,
  type Contact,
  type Point,
} from "../lib/live-motion";

test("mapped landmarks drive contact, layer placement, and spring release", () => {
  const cheek: Point = [0.5, 0.4];
  const hand: Point[] = [
    [0.49, 0.4],
    [0.46, 0.4],
  ];
  const state: Contact = { center: [0, 0], push: [0, 0], velocity: [0, 0] };
  for (let frame = 0; frame < 12; frame++)
    contact(state, [cheek], [hand], 1 / 24);
  expect(state.center).toEqual(cheek);
  expect(state.push[0]).toBeGreaterThan(0.006);
  expect(foregroundHand([hand], [cheek])).toEqual([hand[1], hand[1], hand[0]]);
  expect(
    palmsMeet(
      [hand],
      [
        [
          [0.49, 0.42],
          [0.48, 0.4],
        ],
      ],
    )?.[0],
  ).toBeCloseTo(0.47);
  const arm: Point[] = [
    [0.3, 0.52],
    [0.42, 0.6],
    [0.6, 0.52],
  ];
  expect(foregroundArm([arm], [[[0.64, 0.52]]])).toEqual(arm);
  for (let frame = 0; frame < 40; frame++) contact(state, [cheek], [], 1 / 24);
  expect(Math.abs(state.push[0])).toBeLessThan(0.0001);
  const forehead: Point = [0.46, 0.37];
  contact(state, [[0.6, 0.5], [0.8, 0.5], forehead], [hand], 1 / 24);
  expect(state.center).toEqual(forehead);
  expect(state.push[1]).toBeGreaterThan(0);
});

async function liveDownload(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download live strip" }).click();
  return readFile(await (await download).path());
}

async function livePreviewDigest(page: Page) {
  const image = page.getByRole("img", {
    name: "Four photos from your Live Duo shoot",
  });
  await expect(image).toBeVisible();
  return image.evaluate(async (node: HTMLImageElement) => {
    await node.decode();
    const response = await fetch(node.currentSrc);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await response.arrayBuffer(),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  });
}

async function usePortraitCamera(page: Page, index: number) {
  await page.evaluate(async (index) => {
    const portrait = new Image();
    portrait.src = `/booth-samples/portrait-${index}.webp`;
    await portrait.decode();
    navigator.mediaDevices.getUserMedia = async () => {
      const source = document.createElement("canvas");
      source.width = 640;
      source.height = 480;
      const ctx = source.getContext("2d")!;
      const stream = source.captureStream(24);
      const [track] = stream.getVideoTracks();
      const scale = source.height / portrait.height;
      const width = portrait.width * scale;
      const draw = () => {
        ctx.fillStyle = "#315c49";
        ctx.fillRect(0, 0, source.width, source.height);
        ctx.drawImage(
          portrait,
          (source.width - width) / 2,
          0,
          width,
          source.height,
        );
      };
      draw();
      const timer = setInterval(() => {
        if (track.readyState === "ended") clearInterval(timer);
        else draw();
      }, 42);
      return stream;
    };
  }, index);
}

async function expectBothCutouts(strip: Buffer) {
  for (const top of [24, 580, 1136, 1692]) {
    for (const left of [64, 544]) {
      const { data, info } = await sharp(strip)
        .extract({ left, top, width: 400, height: 540 })
        .resize(20, 27)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      let subjectPixels = 0;
      for (let i = 0; i < data.length; i += info.channels) {
        if (Math.abs(data[i + 1] - 244) > 30) subjectPixels++;
      }
      expect(subjectPixels).toBeGreaterThan(18);
      expect(subjectPixels).toBeLessThan(500);
    }
  }
}

test("both Live Duo participants preview and download the same four-shot PNG", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  test.setTimeout(145_000);
  const response = await request.post("/api/rooms");
  expect(response.status()).toBe(201);
  const { id, hostToken } = await response.json();
  expect((await request.get(`/api/rooms/${id}/live`)).status()).toBe(404);
  await page.goto(`/room/${id}#${hostToken}`);
  const guestUrl = await page
    .getByRole("textbox", { name: "Guest link" })
    .inputValue();
  const guestContext = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  try {
    const guest = await guestContext.newPage();
    await guest.goto(guestUrl);
    await Promise.all([
      usePortraitCamera(page, 0),
      usePortraitCamera(guest, 1),
    ]);
    const join = guest.getByRole("button", { name: "Join Live Duo" });
    await join.focus();
    await guest.keyboard.press("Enter");
    await page.getByRole("button", { name: "Join Live Duo" }).click();
    await expect(page.getByText("Both cameras connected.")).toBeVisible({
      timeout: 60_000,
    });
    await expect(guest.getByText("Both cameras connected.")).toBeVisible();
    for (const participant of [page, guest]) {
      await expect(
        participant.getByLabel("Shared camera preview"),
      ).toBeVisible();
      await expect(
        participant.getByRole("region", { name: "Live strip preview" }),
      ).toContainText(
        "Your four shared photos will appear here after the shoot.",
      );
      await expect(
        participant.getByRole("region", { name: "Print preview", exact: true }),
      ).toHaveCount(0);
    }
    expect(
      await guest.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await expect(
      guest.getByRole("button", { name: "Take four live photos" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Take four live photos" }).click();
    await expect(guest.getByText("Taking photo 1 of 4")).toBeVisible();
    await expect(
      guest.getByRole("button", { name: "Download live strip" }),
    ).toBeVisible({ timeout: 75_000 });
    await guest
      .getByRole("button", { name: "View live strip preview" })
      .click();
    await expect(
      guest.getByRole("region", { name: "Live strip preview" }),
    ).toBeFocused();
    const [hostPreview, guestPreview, hostStrip, guestStrip] =
      await Promise.all([
        livePreviewDigest(page),
        livePreviewDigest(guest),
        liveDownload(page),
        liveDownload(guest),
      ]);
    expect(hostStrip.equals(guestStrip)).toBe(true);
    const stripDigest = createHash("sha256").update(hostStrip).digest("hex");
    expect([hostPreview, guestPreview]).toEqual([stripDigest, stripDigest]);
    const { format, width, height } = await sharp(guestStrip).metadata();
    expect([format, width, height]).toEqual(["png", 1008, 2256]);
    await expectBothCutouts(guestStrip);
    await guest.getByRole("button", { name: "Leave live stage" }).click();
    await expect(
      guest.getByRole("button", { name: "Join Live Duo" }),
    ).toBeVisible();
    await expect(
      guest.getByRole("region", { name: "Print preview", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Leave live stage" }).click();
    await expect(
      page.getByRole("button", { name: "Join Live Duo" }),
    ).toBeVisible();
  } finally {
    await guestContext.close();
  }
});
