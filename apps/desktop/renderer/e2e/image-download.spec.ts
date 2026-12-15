import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import { settledScreenshot } from "./helpers/settled-visual";

const width = 800;
const height = 400;
const filename = "generated-download.v1.png";

async function fixture(request: APIRequestContext) {
  // Larger than the canvas thumbnail, with both transparent and opaque pixels.
  const pixels = Buffer.alloc(width * height * 4);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = 180;
    pixels[index + 1] = 40;
    pixels[index + 2] = 70;
    pixels[index + 3] = (index / 4) % width < width / 2 ? 0 : 255;
  }
  const bytes = await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const uploaded = await request.post(`/api/assets/upload?name=${filename}`, {
    headers: { "content-type": "image/png" },
    data: bytes,
  });
  expect(uploaded.status()).toBe(201);
  const asset = await uploaded.json() as { id: string };
  const id = `image-download-${randomUUID()}`;
  const created = await request.post("/api/canvas", {
    data: {
      id,
      title: id,
      graph: {
        schemaVersion: 1,
        viewport: { x: 20, y: 20, zoom: 1 },
        nodes: [{
          id: "picture", type: "workflow", position: { x: 60, y: 90 },
          style: { width: 400, height: 200 },
          data: {
            nodeType: "asset-input", label: "格式下载验收", assetId: asset.id,
            assetKind: "image", mediaAspectRatio: width / height,
            generatedResult: true, generatedStatus: "succeeded",
            generatedFromNodeId: "source", generatedFromRunId: "download-fixture",
            generatedOutputIndex: 0,
            outputs: [{ id: "asset", kind: "image", label: "图片" }],
          },
        }],
        edges: [],
      },
    },
  });
  expect(created.status()).toBe(201);
  return { id, asset, bytes };
}

async function openCanvas(page: Page, id: string) {
  await page.goto(`/canvas/${id}`);
  const picture = page.locator('.react-flow__node[data-id="picture"]');
  await expect(picture.locator("img")).toBeVisible();
  await expect.poll(() => picture.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  return picture;
}

type ConversionFormat = "png" | "jpg" | "webp";
const formatLabel = (format: ConversionFormat) => format === "webp" ? "WebP" : format.toUpperCase();

async function chooseConversion(preview: Locator, format: ConversionFormat) {
  await preview.getByRole("combobox", { name: "转换格式", exact: true }).click();
  await preview.getByRole("listbox", { name: "转换格式选项", exact: true })
    .getByRole("option", { name: formatLabel(format), exact: true }).click();
}

async function downloadImage(page: Page, testInfo: TestInfo, format: ConversionFormat, outputName: string) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("dialog", { name: "素材预览", exact: true })
    .getByRole("button", { name: `转换为 ${formatLabel(format)}`, exact: true }).click();
  const download = await downloaded;
  expect(await download.failure()).toBeNull();
  const path = testInfo.outputPath(outputName);
  await download.saveAs(path);
  return { filename: download.suggestedFilename(), bytes: await readFile(path) };
}

test("生成图片原图直下，预览内转换 PNG、JPG 和 WebP，真实编码与原始尺寸一致", async ({ page, request }, testInfo) => {
  const { id, asset, bytes } = await fixture(request);
  try {
    const picture = await openCanvas(page, id);
    await picture.locator(".previewable-image").click();
    const originalDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载 格式下载验收", exact: true }).click();
    const original = await originalDownload;
    await expect(page.getByRole("dialog", { name: "下载图片", exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "素材预览", exact: true })).toHaveCount(0);
    const originalPath = `/api/assets/${asset.id}/content?download=1`;
    // Native downloads do not inherit this browser harness's desktop token.
    // Assert the real UI target and authenticated original bytes separately;
    // smoke.mjs verifies the actual Electron authenticated file transfer.
    expect(original.url()).toBe(new URL(originalPath, page.url()).toString());
    const originalResponse = await request.get(originalPath);
    expect(originalResponse.ok()).toBe(true);
    expect(originalResponse.headers()["content-type"]).toContain("image/png");
    expect(originalResponse.headers()["content-disposition"]).toContain(filename);
    expect(await originalResponse.body()).toEqual(bytes);
    const handoff = page.getByRole("status", { name: "下载状态", exact: true });
    await expect(handoff).toHaveAttribute("data-download-state", "browser-handed-off");
    await expect(handoff).toContainText("已交给浏览器下载");
    await expect(handoff.getByRole("button", { name: "打开所在文件夹", exact: true })).toHaveCount(0);

    await picture.locator(".previewable-image").dblclick({ delay: 100 });
    const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
    await expect(preview).toBeVisible();
    // Previewing is a read: it must not request download archival.
    await expect(preview.locator(".asset-stage img")).toHaveAttribute("src", `/api/assets/${asset.id}/content`);
    await expect.poll(() => preview.locator(".asset-stage img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(width);
    await expect(preview.getByRole("button", { name: "下载原图", exact: true })).toBeVisible();
    for (const extension of ["png", "jpg", "webp"] as const) {
      await chooseConversion(preview, extension);
      const responsePromise = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === `/api/assets/${asset.id}/content`
          && url.searchParams.get("download") === "1"
          && url.searchParams.get("format") === extension;
      });
      const result = await downloadImage(page, testInfo, extension, `converted.${extension}`);
      const response = await responsePromise;
      expect(response.ok()).toBe(true);
      expect(response.headers()["content-type"]).toContain(`image/${extension === "jpg" ? "jpeg" : extension}`);
      expect(result.filename).toBe(`generated-download.v1.${extension}`);
      expect(await sharp(result.bytes).metadata()).toMatchObject({
        format: extension === "jpg" ? "jpeg" : extension,
        width, height, hasAlpha: extension !== "jpg",
      });
      const sample = await sharp(result.bytes).ensureAlpha().extract({ left: 10, top: 10, width: 1, height: 1 }).raw().toBuffer();
      if (extension === "jpg") expect([...sample]).toEqual([255, 255, 255, 255]);
      else expect(sample[3]).toBe(0);
      await expect(preview).toBeVisible();
      await expect(page.getByRole("dialog", { name: "下载图片", exact: true })).toHaveCount(0);
    }
    // Converted copies must never replace the original saved asset.
    expect(await (await request.get(`/api/assets/${asset.id}/content`)).body()).toEqual(bytes);
  } finally {
    await page.close();
    await request.delete(`/api/projects/${id}`);
    await request.delete(`/api/assets/${asset.id}`);
  }
});

test("下载回执界面在预览关闭后保留，完成、取消、中断不混用", async ({ page, request }) => {
  // UI-only receipt simulation. Real native transfers and IPC ownership are
  // independently checked by the isolated packaged smoke, never inferred here.
  await page.addInitScript(() => {
    type Receipt = { id: string; state: "unconfirmed" | "progressing" | "completed" | "cancelled" | "interrupted"; filename: string; receivedBytes: number };
    const testWindow = window as typeof window & {
      __receiptInput?: { id: string; url: string }; __revealId?: string; __emitReceipt?: (state: Receipt["state"], id?: string) => void;
    };
    let receive: (receipt: Receipt) => void = () => {};
    const listen = () => () => {};
    testWindow.superCanvasDesktop = {
      onPrepareExit: listen, onDraining: listen, onOpenUpdate: listen, onUpdate: listen,
      getUpdate: async () => ({ phase: "idle", currentVersion: "0.2.145", enabled: false }),
      registerAssetDownload: async (input: { id: string; url: string }) => { testWindow.__receiptInput = input; },
      onAssetDownload: (callback: (receipt: Receipt) => void) => { receive = callback; return () => {}; },
      revealAssetDownload: async (id: string) => { testWindow.__revealId = id; },
    } as unknown as typeof window.superCanvasDesktop;
    testWindow.__emitReceipt = (state, id) => receive({ id: id ?? testWindow.__receiptInput!.id, state, filename: "用户选择的原图.png", receivedBytes: state === "completed" ? 4 : 0 });
  });
  const { id, asset } = await fixture(request);
  try {
    const picture = await openCanvas(page, id);
    await picture.locator(".previewable-image").dblclick({ delay: 100 });
    const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
    const emit = async (state: "unconfirmed" | "progressing" | "completed" | "cancelled" | "interrupted", downloadId?: string) => page.evaluate(value => {
      (window as typeof window & { __emitReceipt: (state: typeof value.state, id?: string) => void }).__emitReceipt(value.state, value.downloadId);
    }, { state, downloadId });
    await preview.getByRole("button", { name: "转换为 PNG", exact: true }).click();
    const previewFeedback = preview.getByRole("status", { name: "下载状态", exact: true });
    await expect(previewFeedback).toHaveAttribute("data-download-state", "pending");
    const firstId = (await previewFeedback.getAttribute("data-download-id"))!;
    await preview.getByRole("button", { name: "转换为 PNG", exact: true }).click();
    await expect(previewFeedback).not.toHaveAttribute("data-download-id", firstId);
    const secondId = (await previewFeedback.getAttribute("data-download-id"))!;
    await emit("completed", secondId);
    await expect(previewFeedback).toHaveAttribute("data-download-state", "completed");
    await expect(previewFeedback).toHaveAttribute("data-download-id", secondId);
    await preview.getByRole("button", { name: "关闭", exact: true }).click();
    const feedback = page.getByRole("status", { name: "下载状态", exact: true });
    await emit("unconfirmed", firstId); await expect(feedback).toContainText("尚未收到下载回执");
    await emit("progressing", firstId); await expect(feedback).toContainText("正在下载");
    await emit("completed", firstId); await expect(feedback).toContainText("下载完成"); await expect(feedback).toContainText("用户选择的原图.png");
    await expect(feedback).toHaveAttribute("data-download-id", firstId);
    await feedback.getByRole("button", { name: "打开所在文件夹", exact: true }).click();
    expect(await page.evaluate(() => (window as typeof window & { __revealId: string }).__revealId)).toBe(firstId);
    await picture.locator(".previewable-image").dblclick({ delay: 100 });
    await expect(previewFeedback).toHaveAttribute("data-download-id", firstId);
    await expect(previewFeedback).toHaveAttribute("data-download-state", "completed");
    await preview.getByRole("button", { name: "关闭", exact: true }).click();
    for (const state of ["cancelled", "interrupted"] as const) {
      await picture.locator(".previewable-image").dblclick({ delay: 100 });
      await preview.getByRole("button", { name: "转换为 PNG", exact: true }).click();
      await expect(preview.getByRole("status", { name: "下载状态", exact: true })).toHaveAttribute("data-download-state", "pending");
      await preview.getByRole("button", { name: "关闭", exact: true }).click(); await emit(state);
      await expect(feedback).toHaveAttribute("data-download-state", state);
      await expect(feedback).toContainText(state === "cancelled" ? "已取消下载" : "下载中断");
      await expect(feedback.getByRole("button", { name: "打开所在文件夹", exact: true })).toHaveCount(0);
    }
  } finally {
    await page.close();
    await request.delete(`/api/projects/${id}`);
    await request.delete(`/api/assets/${asset.id}`);
  }
});

test("原图预览内转换副本，Escape 逐层关闭筛选与预览并返回焦点", async ({ page, request }, testInfo) => {
  const { id, asset } = await fixture(request);
  try {
    const picture = await openCanvas(page, id);
    const previewTrigger = picture.locator("[data-result-preview-trigger]");
    await expect(previewTrigger).toHaveAttribute("role", "button");
    await expect(previewTrigger).toHaveAttribute("tabindex", "0");
    await previewTrigger.focus();
    await expect(previewTrigger).toBeFocused();
    await previewTrigger.press("Enter");
    const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
    await expect(preview).toBeVisible();
    const format = preview.getByRole("combobox", { name: "转换格式", exact: true });
    await chooseConversion(preview, "jpg");
    await expect(preview.getByRole("region", { name: "图片格式转换", exact: true })).toContainText(/透明.*白/);
    await settledScreenshot(page, { path: testInfo.outputPath("download-format-preview.png") }, testInfo, "download-format-preview");
    await page.setViewportSize({ width: 390, height: 844 });
    const bounds = await preview.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    expect(await preview.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await settledScreenshot(page, { path: testInfo.outputPath("download-format-mobile.png") }, testInfo, "download-format-mobile");
    await format.click();
    await expect(preview.getByRole("listbox", { name: "转换格式选项", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview.getByRole("listbox", { name: "转换格式选项", exact: true })).toHaveCount(0);
    await expect(preview).toBeVisible();
    await expect(format).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(previewTrigger).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 720 });
    await previewTrigger.press("Space");
    await expect(preview).toBeVisible();
    await chooseConversion(preview, "png");
    const result = await downloadImage(page, testInfo, "png", "preview-download.png");
    expect(result.filename).toBe(filename);
    expect(await sharp(result.bytes).metadata()).toMatchObject({ format: "png", width, height, hasAlpha: true });
    await expect(preview).toBeVisible();
  } finally {
    await page.close();
    await request.delete(`/api/projects/${id}`);
    await request.delete(`/api/assets/${asset.id}`);
  }
});

test("转换失败在当前预览保留格式与原图，用户可重试下载", async ({ page, request }, testInfo) => {
  const { id, asset, bytes } = await fixture(request);
  let attempts = 0;
  await page.route(`**/api/assets/${asset.id}/content?*`, route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("format") !== "webp") return route.continue();
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: "图片转换暂时失败，请重试\n    at convertImageDownload (C:/internal/image-handler.ts:42:7)" } });
    return route.continue();
  });
  try {
    const picture = await openCanvas(page, id);
    await picture.locator(".previewable-image").dblclick({ delay: 100 });
    const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
    await chooseConversion(preview, "webp");
    await preview.getByRole("button", { name: "转换为 WebP", exact: true }).click();
    await expect(preview.getByRole("alert")).toContainText("图片转换暂时失败，请重试");
    await expect(preview.getByRole("alert")).not.toContainText("image-handler.ts");
    await expect(preview.getByRole("alert")).not.toContainText("at convertImageDownload");
    await expect(preview.getByRole("combobox", { name: "转换格式", exact: true })).toHaveAttribute("data-value", "webp");
    await expect(preview.getByRole("button", { name: "转换为 WebP", exact: true })).toBeEnabled();
    await expect(preview.locator(".asset-stage img")).toBeVisible();
    expect(attempts).toBe(1);
    const result = await downloadImage(page, testInfo, "webp", "retried.webp");
    expect(attempts).toBe(2);
    expect(result.filename).toBe("generated-download.v1.webp");
    expect(await sharp(result.bytes).metadata()).toMatchObject({ format: "webp", width, height });
    await expect(preview.getByRole("alert")).toHaveCount(0);
    await expect(preview).toBeVisible();
    expect(await (await request.get(`/api/assets/${asset.id}/content`)).body()).toEqual(bytes);
  } finally {
    await page.close();
    await request.delete(`/api/projects/${id}`);
    await request.delete(`/api/assets/${asset.id}`);
  }
});
