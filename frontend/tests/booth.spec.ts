import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";

const jpeg = (background: string, width = 560, height = 512) =>
  sharp({ create: { width, height, channels: 3, background } })
    .jpeg()
    .toBuffer();

async function addPhoto(page: Page, color: string) {
  await page.locator('input[type="file"]').setInputFiles({
    name: "photo.jpg",
    mimeType: "image/jpeg",
    buffer: await jpeg(color),
  });
  await expect(page.getByLabel("Cropped photo preview")).toBeVisible();
  await page.getByRole("button", { name: "Use photo" }).click();
}

async function downloaded(page: Page) {
  const started = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download photo" }).click();
  const file = await started;
  return readFile(await file.path());
}

async function expectPrintBackground(
  bytes: Buffer,
  theme: string,
  width: number,
  height: number,
  points = [{ left: 12, top: 12 }],
) {
  const wallpaper = await sharp(`public/booth-backgrounds/${theme}.webp`)
    .resize(width, height, { fit: "cover" })
    .toBuffer();
  for (const point of points) {
    const pixel = { ...point, width: 1, height: 1 };
    const actual = await sharp(bytes).extract(pixel).raw().toBuffer();
    const expected = await sharp(wallpaper).extract(pixel).raw().toBuffer();
    for (const channel of [0, 1, 2])
      expect(Math.abs(actual[channel] - expected[channel])).toBeLessThan(28);
  }
}

function authorization(token: string) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg" };
}

test("expired rooms reject requests and cleanup removes their photos", async ({
  request,
}) => {
  const directory = process.env.PLAYWRIGHT_DATA;
  const secret = process.env.PLAYWRIGHT_CRON_SECRET;
  test.skip(!directory || !secret, "Requires the isolated SQLite test server");
  const created = await request.post("/api/rooms");
  expect(created.status()).toBe(201);
  const { id, hostToken } = await created.json();
  const room = `/api/rooms/${id}`;
  const host = authorization(hostToken);
  expect(
    (
      await request.post(`${room}?row=0`, {
        headers: host,
        data: await jpeg("red"),
      })
    ).status(),
  ).toBe(200);

  const db = new DatabaseSync(path.resolve(directory!, "booth.sqlite"));
  try {
    db.prepare("UPDATE rooms SET expires_at = ? WHERE id = ?").run(
      new Date(Date.now() - 1_200_000).toISOString(),
      id,
    );
    expect((await request.get(room, { headers: host })).status()).toBe(410);
    expect(
      (
        await request.post(`${room}?row=0`, {
          headers: host,
          data: await jpeg("blue"),
        })
      ).status(),
    ).toBe(410);
    expect(
      (
        await request.get(`${room}/photos?side=left&row=0`, { headers: host })
      ).status(),
    ).toBe(410);
    expect((await request.post("/api/cleanup")).status()).toBe(404);
    const cleaned = await request.post("/api/cleanup", {
      headers: authorization(secret!),
    });
    expect(await cleaned.json()).toEqual({ removed: 1 });
    expect((await request.get(room, { headers: host })).status()).toBe(404);
    expect(
      db.prepare("SELECT 1 FROM photos WHERE room = ?").get(id),
    ).toBeUndefined();
  } finally {
    db.close();
  }
});

test("solo strip supports camera, uploads, replacement and frame export", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Solo Strip/ }).click();
  await page.getByRole("button", { name: "Choose a background" }).click();
  await page.getByRole("button", { name: "Start photo booth" }).click();
  await page.getByRole("button", { name: "Photo 1 Add photo" }).click();
  const poseGuide = page.getByRole("checkbox", { name: "Pose guide" });
  await expect(poseGuide).not.toBeChecked();
  await poseGuide.focus();
  await page.keyboard.press("Space");
  await expect(
    page.getByText("Look at the lens and give it a relaxed smile."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open camera" }).click();
  await expect(page.locator(".pose-framing")).toBeVisible();
  await page.getByRole("button", { name: "Take photo" }).click();
  await expect(page.getByLabel("Cropped photo preview")).toBeVisible();
  await expect(page.locator(".pose-framing")).toHaveCount(0);
  await page.getByRole("button", { name: "Use photo" }).click();
  await expect(poseGuide).toBeChecked();
  await expect(
    page.getByText("Tilt your head slightly and lift one shoulder."),
  ).toBeVisible();
  await poseGuide.uncheck();
  await expect(
    page.getByText("Tilt your head slightly and lift one shoulder."),
  ).toBeHidden();
  await addPhoto(page, "#31a4d7");
  await addPhoto(page, "#69b642");
  await page.getByRole("button", { name: "Photo 1 Replace" }).click();
  await addPhoto(page, "#e25342");
  await page.getByRole("button", { name: "Lilac" }).click();
  const bytes = await downloaded(page);
  const data = await sharp(bytes).metadata();
  expect([data.format, data.width, data.height]).toEqual(["jpeg", 720, 1500]);
});

test("themed grid fits mobile and keeps the original slot sizes in the preview and JPEG", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: /Solo Grid/ }).click();
  await page.getByRole("button", { name: "Choose a background" }).click();
  await expect(
    page
      .getByRole("group", { name: "Print background" })
      .locator(".background-name"),
  ).toHaveText([
    "Plain",
    "Nordic Storybook",
    "Coquette Postcard",
    "Y2K Chrome Pop",
    "Retro Analog Film",
    "Botanical Herbarium",
    "Birthday Riso Party",
  ]);
  const slots = page.locator(".sample-photo");
  const before = await slots.evaluateAll((images) =>
    images.map((image) => image.getAttribute("style")),
  );
  await page.getByRole("radio", { name: "Botanical Herbarium" }).check();
  await expect(page.locator(".sample-sheet")).toHaveCSS(
    "background-image",
    /botanical-herbarium\.webp/,
  );
  await expect(page.locator(".sample-sheet")).toHaveCSS(
    "border-bottom-width",
    "29px",
  );
  await expect(page.locator(".sample-sheet")).toHaveCSS(
    "background-origin",
    "border-box",
  );
  expect(
    await slots.evaluateAll((images) =>
      images.map((image) => image.getAttribute("style")),
    ),
  ).toEqual(before);
  await page.getByRole("button", { name: "Start photo booth" }).click();
  await expect(
    page.getByRole("button", { name: "Download photo" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Photo 1 Add photo" }).click();
  for (const color of ["#ff8b79", "#e8a73e", "#46898e", "#af62b6"])
    await addPhoto(page, color);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  const bytes = await downloaded(page);
  const data = await sharp(bytes).metadata();
  expect([data.width, data.height]).toEqual([1200, 1200]);
  await expectPrintBackground(bytes, "botanical-herbarium", 1200, 1200);
  const firstTile = await sharp(bytes)
    .extract({ left: 52, top: 52, width: 1, height: 1 })
    .raw()
    .toBuffer();
  expect(firstTile[0]).toBeGreaterThan(235);
  expect(firstTile[1]).toBeLessThan(155);
});

async function addDuoSet(page: Page, color: string) {
  for (let row = 0; row < 4; row += 1) await addPhoto(page, color);
}

test("legacy room links still accept one portrait per side", async ({
  request,
}) => {
  const directory = process.env.PLAYWRIGHT_DATA;
  test.skip(!directory, "Requires the isolated SQLite test server");
  const created = await request.post("/api/rooms");
  const { id, hostToken } = await created.json();
  const db = new DatabaseSync(path.resolve(directory!, "booth.sqlite"));
  try {
    db.prepare("UPDATE rooms SET shot_count = 1 WHERE id = ?").run(id);
  } finally {
    db.close();
  }
  const room = `/api/rooms/${id}`;
  const host = authorization(hostToken);
  const entry = await request.post(room, {
    headers: host,
    data: await jpeg("red", 600, 1500),
  });
  expect(entry.status()).toBe(200);
  const { guestToken, shotCount } = await entry.json();
  expect(shotCount).toBe(1);
  await request.post(room, {
    headers: authorization(guestToken),
    data: await jpeg("blue", 600, 1500),
  });
  const result = await request.get(`${room}/result`, { headers: host });
  const { width, height } = await sharp(await result.body()).metadata();
  expect([width, height]).toEqual([1200, 1500]);
});

test("shared backdrop cuts out both people and spans each pair in the JPEG", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Choose a background" }).click();
  await expect(
    page.getByRole("radio", { name: "Keep original backgrounds" }),
  ).toBeChecked();
  await page.getByRole("radio", { name: "Use a shared backdrop" }).check();
  await page
    .getByLabel("Backdrop", { exact: true })
    .selectOption("christmas-nordic-storybook");
  await expect(page.locator(".sample-sheet .print-backdrop")).toHaveCount(4);
  await page.getByRole("button", { name: "Create a Duo room" }).click();
  const invite = page.getByRole("textbox", { name: "Guest link" });
  await expect(invite).toBeVisible();
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(await invite.inputValue());
    const endpoint =
      "/api" + new URL(page.url()).pathname.replace("/room/", "/rooms/");
    const hostToken = new URL(page.url()).hash.slice(1);
    const guestToken = new URL(guest.url()).hash.slice(1);
    await fillCutoutRows(request, endpoint, [hostToken, guestToken]);
    for (const [index, participant] of [page, guest].entries()) {
      const delegateMessages: string[] = [];
      participant.on("console", (message) => {
        if (
          message
            .text()
            .includes("Created TensorFlow Lite XNNPACK delegate for CPU.")
        ) {
          delegateMessages.push(message.type());
        }
      });
      await expect(
        participant.getByText("Nordic Storybook backdrop", { exact: true }),
      ).toBeVisible();
      const layer = participant.locator(".sheet .print-backdrop").first();
      await expect(layer).toHaveCSS(
        "background-image",
        /christmas-nordic-storybook\.webp/,
      );
      await participant
        .locator('input[type="file"]')
        .setInputFiles(
          path.resolve(`public/booth-samples/portrait-${index}.webp`),
        );
      const crop = participant.getByLabel("Cropped photo preview");
      await expect(crop).toBeVisible({ timeout: 30_000 });
      const alpha = await crop.evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext("2d");
        return [
          context?.getImageData(0, 0, 1, 1).data[3],
          context?.getImageData(280, 256, 1, 1).data[3],
        ];
      });
      expect(alpha[0]).toBeLessThan(12);
      expect(alpha[1]).toBeGreaterThan(240);
      await expect.poll(() => delegateMessages).toContain("info");
      expect(delegateMessages).not.toContain("error");
      await participant.getByRole("button", { name: "Use photo" }).click();
      await expect(
        participant.getByRole("button", { name: "Share 1 photo", exact: true }),
      ).toBeVisible();
      await participant
        .getByRole("button", { name: "Share 1 photo", exact: true })
        .click();
    }
    await expect(guest.getByText("Your strip is ready")).toBeVisible();
    const photo = await request.get(`${endpoint}/photos?side=left&row=0`, {
      headers: authorization(guestToken),
    });
    expect(photo.headers()["content-type"]).toBe("image/png");
    expect((await sharp(await photo.body()).metadata()).hasAlpha).toBe(true);
    const jpeg = await downloaded(page);
    await expectContinuousBackdrop(jpeg);
  } finally {
    await guestContext.close();
  }
});

async function fillCutoutRows(
  request: import("@playwright/test").APIRequestContext,
  endpoint: string,
  tokens: string[],
) {
  const empty = await sharp({
    create: { width: 560, height: 512, channels: 4, background: "#00000000" },
  })
    .png()
    .toBuffer();
  for (const token of tokens) {
    for (const row of [1, 2, 3]) {
      const response = await request.post(`${endpoint}?row=${row}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "image/png",
        },
        data: empty,
      });
      expect(response.status()).toBe(200);
    }
  }
}

async function expectContinuousBackdrop(jpeg: Buffer) {
  const wallpaper = await sharp(
    "public/booth-backgrounds/christmas-nordic-storybook.webp",
  )
    .resize(1120, 512, { fit: "cover" })
    .toBuffer();
  for (const left of [328, 550, 558, 560, 870]) {
    const point = { left, top: 130, width: 1, height: 1 };
    const expected = await sharp(wallpaper).extract(point).raw().toBuffer();
    const actual = await sharp(jpeg)
      .extract({ ...point, left: left + 104, top: 738 })
      .raw()
      .toBuffer();
    for (const channel of [0, 1, 2])
      expect(Math.abs(actual[channel] - expected[channel])).toBeLessThan(25);
  }
}

for (const guestFirst of [true, false]) {
  test(`duo finishes with the ${guestFirst ? "guest" : "host"} submitting first`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    await page.getByRole("button", { name: "Choose a background" }).click();
    if (!guestFirst)
      await page.getByRole("radio", { name: "Nordic Storybook" }).check();
    await page.getByRole("button", { name: "Create a Duo room" }).click();
    const invite = page.getByRole("textbox", { name: "Guest link" });
    await expect(invite).toBeVisible();
    const guestContext = await browser.newContext();
    try {
      const guest = await guestContext.newPage();
      await guest.goto(await invite.inputValue());
      if (!guestFirst) {
        await expect(page.locator(".sheet")).toHaveCSS(
          "background-image",
          /christmas-nordic-storybook\.webp/,
        );
        await expect(guest.locator(".sheet")).toHaveCSS(
          "background-image",
          /christmas-nordic-storybook\.webp/,
        );
        const hostGuide = page.getByRole("checkbox", { name: "Pose guide" });
        await hostGuide.check();
        await expect(
          guest.getByRole("checkbox", { name: "Pose guide" }),
        ).not.toBeChecked();
        await page
          .getByRole("button", { name: "Photo 2", exact: true })
          .click();
        await expect(
          page.getByText(
            "Turn toward the right edge of your preview and laugh.",
          ),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Photo 1", exact: true })
          .click();
      }
      await expect(
        guest.getByText(
          "You’re filling the right side. Share four photos to finish the print.",
        ),
      ).toBeVisible();
      await expect(
        guest.getByRole("textbox", { name: "Guest link" }),
      ).toHaveCount(0);
      const [first, second] = guestFirst ? [guest, page] : [page, guest];
      const firstColor = guestFirst ? "#33e266" : "#ee3355";
      const secondColor = guestFirst ? "#ee3355" : "#33e266";
      await addDuoSet(first, firstColor);
      await expect(
        second.getByText("You shared 0 of 4.", { exact: false }),
      ).toContainText("shared 0 of 4.");
      const shareFirst = first.getByRole("button", { name: "Share 4 photos" });
      if (!guestFirst) {
        const firstUpload = /\/api\/rooms\/[^/?]+\?row=0$/;
        await first.route(firstUpload, async (route) => {
          if (route.request().method() !== "POST") return route.fallback();
          await route.fulfill({
            status: 503,
            json: { error: "Please try again." },
          });
        });
        await shareFirst.click();
        await expect(
          first.getByRole("alert").getByText("Please try again."),
        ).toBeVisible();
        await expect(
          first.getByRole("button", { name: "Photo 2 shared" }),
        ).toBeDisabled();
        await first.unroute(firstUpload);
        await first
          .getByRole("button", { name: "Share 1 photo", exact: true })
          .click();
      } else {
        await shareFirst.click();
      }
      await expect(first.getByText("Your side is submitted")).toBeVisible();
      const otherPhoto = second.getByRole("img", {
        name: guestFirst ? "Guest photo 1" : "Host photo 1",
      });
      await expect(otherPhoto).toBeVisible();
      await expect
        .poll(() =>
          otherPhoto.evaluate((img) => (img as HTMLImageElement).naturalWidth),
        )
        .toBe(560);
      await expect(
        second.getByRole("button", { name: "Download photo" }),
      ).toHaveCount(0);
      await first.reload();
      await expect(
        first.getByRole("img", { name: "Your photo 1" }),
      ).toBeVisible();
      await expect(first.getByText("Your side is submitted")).toBeVisible();
      await addDuoSet(second, secondColor);
      await second.getByRole("button", { name: "Share 4 photos" }).click();
      await expect(second.getByText("Your strip is ready")).toBeVisible();
      await first.reload();
      const [hostImage, guestImage] = await Promise.all([
        downloaded(page),
        downloaded(guest),
      ]);
      expect(createHash("sha256").update(hostImage).digest("hex")).toBe(
        createHash("sha256").update(guestImage).digest("hex"),
      );
      const data = await sharp(hostImage).metadata();
      expect([data.width, data.height]).toEqual([1328, 2344]);
      if (!guestFirst) {
        await expectPrintBackground(
          hostImage,
          "christmas-nordic-storybook",
          1328,
          2344,
          [
            { left: 72, top: 336 },
            { left: 1256, top: 336 },
            { left: 180, top: 48 },
            { left: 180, top: 2264 },
          ],
        );
      }
      for (const top of [336, 864, 1392, 1920]) {
        const left = await sharp(hostImage)
          .extract({ top, left: 663, width: 1, height: 1 })
          .raw()
          .toBuffer();
        const right = await sharp(hostImage)
          .extract({ top, left: 664, width: 1, height: 1 })
          .raw()
          .toBuffer();
        expect(left[0]).toBeGreaterThan(left[1]);
        expect(right[1]).toBeGreaterThan(right[0]);
      }
    } finally {
      await guestContext.close();
    }
  });
}

test("room API rejects bad images and links, tolerates simultaneous submissions, and protects results", async ({
  request,
}) => {
  const create = await request.post("/api/rooms");
  expect(create.status()).toBe(201);
  const { id, hostToken } = await create.json();
  const room = `/api/rooms/${id}`;
  const host = authorization(hostToken);
  const first = `${room}?row=0`;
  const preview = `${room}/photos?side=left&row=0`;
  expect((await request.get(room)).status()).toBe(404);
  expect((await request.get(preview)).status()).toBe(404);
  expect((await request.get(preview, { headers: host })).status()).toBe(404);
  expect(
    (
      await request.post(`${room}?row=4`, {
        headers: host,
        data: await jpeg("red"),
      })
    ).status(),
  ).toBe(400);
  expect(
    (await request.get(`${room}/result`, { headers: host })).status(),
  ).toBe(409);
  expect(
    (
      await request.post(first, {
        headers: host,
        data: await jpeg("red", 80, 120),
      })
    ).status(),
  ).toBe(422);
  const red = await jpeg("red");
  const blue = await jpeg("blue");
  const results = await Promise.all(
    [red, blue].map((data) => request.post(first, { headers: host, data })),
  );
  expect(results.map((result) => result.status())).toEqual([200, 200]);
  const retry = await request.post(first, {
    headers: host,
    data: await jpeg("lime"),
  });
  const { guestToken, photos, submitted } = await retry.json();
  expect(photos).toEqual({ left: [0], right: [] });
  expect(submitted).toEqual({ left: false, right: false });
  const guest = authorization(guestToken);
  const result = await request.get(preview, { headers: guest });
  expect(result.status()).toBe(200);
  expect(
    (await request.get(`${room}/result`, { headers: guest })).status(),
  ).toBe(409);
  const color = await sharp(await result.body())
    .extract({ top: 100, left: 100, width: 1, height: 1 })
    .raw()
    .toBuffer();
  expect(color[1]).toBeLessThan(10);
});

test("solo timed shoot keeps the live AR prop in the print and applies custom artwork", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const image = new Image();
        image.src = "/booth-samples/portrait-0.webp";
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d")!;
        const drawFrame = () => context.drawImage(image, 0, 0);
        drawFrame();
        const stream = canvas.captureStream(18);
        const timer = window.setInterval(drawFrame, 56);
        stream
          .getVideoTracks()[0]
          .addEventListener("ended", () => clearInterval(timer));
        return stream;
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Solo Strip/ }).click();
  await page.getByRole("button", { name: "Choose a background" }).click();
  await page.getByLabel("Choose custom artwork").setInputFiles({
    name: "art.jpg",
    mimeType: "image/jpeg",
    buffer: await jpeg("#2c86be", 640, 640),
  });
  await expect(
    page.getByRole("radio", { name: "Custom artwork" }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Start photo booth" }).click();
  await page.getByRole("button", { name: "Start timed shoot" }).click();
  await page.getByRole("button", { name: "Open camera" }).click();
  await page.getByLabel("AR filter").selectOption("hearts");
  const overlay = page.locator(".face-overlay");
  const pinkPixels = (canvas: HTMLCanvasElement) => {
    const pixels = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let matches = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (
        pixels[index] > 140 &&
        pixels[index + 1] < 90 &&
        pixels[index + 2] > 70 &&
        pixels[index + 2] < 180
      )
        matches += 1;
    }
    return matches;
  };
  await expect
    .poll(() => overlay.evaluate(pinkPixels), { timeout: 20_000 })
    .toBeGreaterThan(100);
  await page.getByRole("checkbox", { name: "Pose guide" }).check();
  await page.getByRole("button", { name: "Start countdown" }).click();
  await expect(page.getByText("3 of 3 added")).toBeVisible({ timeout: 20_000 });
  const captured = page
    .getByRole("button", { name: "Replace photo 1 in preview" })
    .locator("canvas");
  expect(await captured.evaluate(pinkPixels)).toBeGreaterThan(100);
  const print = await downloaded(page);
  expect(await sharp(print).metadata()).toMatchObject({
    width: 720,
    height: 1500,
  });
  const corner = await sharp(print)
    .extract({ left: 12, top: 12, width: 1, height: 1 })
    .raw()
    .toBuffer();
  expect(corner[2]).toBeGreaterThan(170);
  expect(corner[0]).toBeLessThan(60);
  await page.getByRole("button", { name: "Photo 2 Replace" }).click();
  await expect(page.getByRole("heading", { name: "Photo 2" })).toBeVisible();
});

test("two Duo browsers get one countdown and four reviewable shots each", async ({
  page,
  browser,
  request,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Choose a background" }).click();
  await page.getByRole("button", { name: "Create a Duo room" }).click();
  const invite = page.getByRole("textbox", { name: "Guest link" });
  await expect(invite).toBeVisible();
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(await invite.inputValue());
    const participants = [page, guest];
    await Promise.all(
      participants.map(async (side) => {
        await side.getByRole("button", { name: "Start timed shoot" }).click();
        await side.getByRole("button", { name: "Open camera" }).click();
      }),
    );
    await page.getByRole("button", { name: "Ready together" }).click();
    await expect(
      page.getByText("Waiting for your friend", { exact: false }),
    ).toBeVisible();
    await guest.getByRole("button", { name: "Ready together" }).click();
    await expect(guest.locator(".countdown")).toBeVisible();
    const times = await Promise.all(
      participants.map(async (side) => {
        const { pathname, hash } = new URL(side.url());
        const room = pathname.replace("/room/", "/api/rooms/");
        const response = await request.get(`${room}/timing`, {
          headers: authorization(hash.slice(1)),
        });
        return (await response.json()).startsAt as number | null;
      }),
    );
    expect(times[0]).toBeGreaterThan(0);
    expect(times[1]).toBe(times[0]);
    await Promise.all(
      participants.map(async (side) => {
        await expect(
          side.getByRole("button", { name: "Share 4 photos" }),
        ).toBeVisible({ timeout: 28_000 });
        await expect(
          side.getByRole("region", { name: "Print preview" }).locator("canvas"),
        ).toHaveCount(4);
        await side
          .getByRole("button", { name: "Edit photo 3", exact: true })
          .click();
        await expect(
          side.getByRole("heading", { name: "Edit photo 3" }),
        ).toBeVisible();
        await side
          .getByRole("slider", { name: "Zoom", exact: true })
          .fill("1.5");
        await side.getByRole("button", { name: "Use photo" }).click();
        await side
          .getByRole("button", { name: "Edit photo 3", exact: true })
          .click();
        await expect(
          side.getByRole("slider", { name: "Zoom", exact: true }),
        ).toHaveValue("1.5");
        await side.getByRole("button", { name: "Close photo editor" }).click();
        await side.getByRole("button", { name: "Share 4 photos" }).click();
      }),
    );
    await Promise.all(
      participants.map((side) =>
        expect(side.getByText("Your strip is ready")).toBeVisible(),
      ),
    );
  } finally {
    await guestContext.close();
  }
});

test("private Duo artwork can fill the border and bridge both cutouts", async ({
  request,
}) => {
  const master = await jpeg("#3768d0", 800, 800);
  const created = await request.post("/api/rooms", {
    data: {
      background: "custom",
      sceneBackground: "custom",
      artwork: `data:image/jpeg;base64,${master.toString("base64")}`,
    },
  });
  expect(created.status()).toBe(201);
  const { id, hostToken } = await created.json();
  const api = `/api/rooms/${id}`;
  const host = authorization(hostToken);
  const { guestToken } = await (
    await request.get(api, { headers: host })
  ).json();
  const guest = authorization(guestToken);
  expect((await request.get(`${api}/artwork`)).status()).toBe(404);
  const art = await request.get(`${api}/artwork`, { headers: guest });
  expect(art.headers()["content-type"]).toBe("image/jpeg");
  const tile = await sharp({
    create: { width: 560, height: 512, channels: 4, background: "#0000" },
  })
    .png()
    .toBuffer();
  await Promise.all(
    [host, guest].flatMap((headers) =>
      [0, 1, 2, 3].map(async (row) => {
        const response = await request.post(`${api}?row=${row}`, {
          headers: { ...headers, "Content-Type": "image/png" },
          data: tile,
        });
        expect(response.status()).toBe(200);
      }),
    ),
  );
  const result = await request.get(`${api}/result`, { headers: guest });
  expect(result.status()).toBe(200);
  const bytes = await result.body();
  expect(await sharp(bytes).metadata()).toMatchObject({
    width: 1328,
    height: 2344,
  });
  for (const point of [
    { left: 12, top: 12 },
    { left: 663, top: 160 },
    { left: 664, top: 160 },
  ]) {
    const pixel = await sharp(bytes)
      .extract({ ...point, width: 1, height: 1 })
      .raw()
      .toBuffer();
    expect(pixel[0]).toBeLessThan(70);
    expect(pixel[2]).toBeGreaterThan(190);
  }
});

test("Duo reacts to private broadcasts and stops refreshing after completion", async ({
  page,
  request,
}) => {
  const created = await request.post("/api/rooms");
  const { id, hostToken } = await created.json();
  const room = `/api/rooms/${id}`;
  const host = authorization(hostToken);
  const { guestToken } = await (
    await request.get(room, { headers: host })
  ).json();
  const guest = authorization(guestToken);
  const topic = `photorange:${id}`;
  const exp = Math.floor(Date.now() / 1000) + 600;
  const payload = Buffer.from(
    JSON.stringify({ exp, role: "authenticated" }),
  ).toString("base64url");
  await page.route(`**${room}/events`, (route) =>
    route.fulfill({
      json: {
        url: "https://photorange-realtime.test",
        publishableKey: "sb_publishable_test",
        topic,
        jwt: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`,
        expiresAt: exp * 1000,
      },
    }),
  );
  let connection: WebSocketRoute | undefined;
  await page.routeWebSocket(
    /photorange-realtime\.test\/realtime\/v1\/websocket/,
    (socket) => {
      socket.onMessage((message) => {
        const [joinRef, ref, channel, event, details] = JSON.parse(
          String(message),
        );
        if (
          event !== "phx_join" &&
          event !== "heartbeat" &&
          event !== "phx_leave"
        )
          return;
        if (event === "phx_join") {
          expect(channel).toBe(`realtime:${topic}`);
          expect(details.config.private).toBe(true);
          connection = socket;
        }
        socket.send(
          JSON.stringify([
            joinRef,
            ref,
            channel,
            "phx_reply",
            { status: "ok", response: {} },
          ]),
        );
      });
    },
  );
  const announce = () =>
    connection!.send(
      JSON.stringify([
        null,
        null,
        `realtime:${topic}`,
        "broadcast",
        { event: "photo", type: "broadcast", payload: {} },
      ]),
    );
  const tile = await jpeg("pink");
  async function submit(headers: Record<string, string>, row: number) {
    const response = await request.post(`${room}?row=${row}`, {
      headers,
      data: tile,
    });
    expect(response.status()).toBe(200);
  }

  await page.goto(`/room/${id}#${guestToken}`);
  await expect.poll(() => Boolean(connection)).toBe(true);
  await expect(
    page.getByText("You shared 0 of 4. Host shared 0 of 4."),
  ).toBeVisible();
  await submit(host, 0);
  announce();
  await expect(
    page.getByText("You shared 0 of 4. Host shared 1 of 4."),
  ).toBeVisible({ timeout: 2500 });
  await Promise.all([
    ...[1, 2, 3].map((row) => submit(host, row)),
    ...[0, 1, 2, 3].map((row) => submit(guest, row)),
  ]);
  announce();
  await expect(
    page.getByRole("button", { name: "Download photo" }),
  ).toBeEnabled();
  await expect(
    page.waitForRequest(
      (incoming) =>
        incoming.method() === "GET" &&
        new URL(incoming.url()).pathname === room,
      { timeout: 5500 },
    ),
  ).rejects.toThrow(/Timeout/);
});
