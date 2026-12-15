import { test, expect, type TestInfo } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";
import { startActionRecording } from "./helpers/action-recording";
import { nativeDownloadOrigin } from "./helpers/native-download-origin";
import type { AssetView } from "../components/types";

test.use({ viewport: { width: 1600, height: 1000 }, video: "off", trace: "off" });
const directory = (info: TestInfo) => process.env.S5_FINAL_ATLAS_DIR ?? (process.env.LIUGUANG_ATLAS_DIR
  ? join(process.env.LIUGUANG_ATLAS_DIR, "S5") : info.outputPath("s5-final"));
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("最终深色十秒 运行、离线结果显现、原图预览与原文件下载", async ({ page, request, baseURL }, info) => {
  test.setTimeout(180_000);
  const originalBytes = await readFile(process.env.P2_REFERENCE_IMAGE ?? new URL("../../assets/icon.png", import.meta.url));
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") throw new Error("Recording requires its owned isolated production server");
  const uploaded = await request.post("/api/assets/upload", { multipart: { file: {
    name: "青蓝花器 · 离线结果演示.png", mimeType: "image/png", buffer: originalBytes,
  } } });
  expect(uploaded.ok(), "Register the actual original in isolated production storage").toBe(true);
  const storedResultAsset = await uploaded.json() as AssetView;
  await uploaded.dispose();
  const readback = await request.get(`/api/assets/${storedResultAsset.id}/content`);
  expect(readback.ok()).toBe(true);
  expect(await readback.body(), "Registration must preserve every original byte").toEqual(originalBytes);
  await readback.dispose();
  const dimensionResponse = await request.get(`/api/assets/${storedResultAsset.id}?dimensions=1`);
  expect(dimensionResponse.ok()).toBe(true);
  const { actualDimensions } = await dimensionResponse.json() as { actualDimensions: { width: number; height: number } | null };
  await dimensionResponse.dispose();
  expect(actualDimensions).not.toBeNull();
  storedResultAsset.metadata = { ...storedResultAsset.metadata, ...actualDimensions };
  const proxy = await nativeDownloadOrigin(baseURL, storedResultAsset.id, "supercanvas-isolated-e2e-session");
  try {
    const f = await graphiteFixture(page, { theme: "dark", count: 2, reducedMotion: "no-preference", simulateRun: true,
      storedResultAsset, appOrigin: proxy.origin });
    await f.open(); await page.bringToFront();
    const downloadPath = `/api/assets/${f.resultAsset.id}/content?download=1`;
    // Both plain /content preview and the native attachment request go through
    // the owned origin to the real production route and registered original.
    // Only task generation and business lists remain the explicit offline mock.
    await page.locator('.react-flow__node[data-id="input"] img').first().evaluate(image => (image as HTMLImageElement).decode());
    const run = f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true });
    await expect(run).toBeEnabled();
    const output = directory(info); await mkdir(output, { recursive: true });
    const recording = await startActionRecording(page, info.outputPath("s5-final-recording-source-dark"));
    try {
      await recording.waitUntil(350);
      recording.mark("run-click"); await run.click();
      await expect.poll(() => f.submitted.length).toBe(1);
      await expect(f.panel().locator(".node-config-feedback")).toHaveAttribute("data-phase", "running");
      recording.mark("offline-task-running");
      await recording.waitUntil(2500);
      await f.finishRun(); recording.mark("offline-result-released");
      const result = page.locator('.generated-result-node[data-generated-status="succeeded"]').first();
      const image = result.locator("img").first();
      await expect(image).toBeVisible(); await image.evaluate(element => (element as HTMLImageElement).decode());
      // Observe actual reveal completion; never suppress animations in a video.
      await expect.poll(() => page.getByTestId("canvas-liuguang-effects").evaluate(element => {
        const metrics = (element as HTMLCanvasElement & { getLiuguangMetrics(): { successBursts: number; pendingImageReveals: number; activeNodeAnimations: number } }).getLiuguangMetrics();
        return metrics.successBursts >= 1 && metrics.pendingImageReveals === 0 && metrics.activeNodeAnimations === 0;
      })).toBe(true);
      recording.mark("result-visible-decoded-and-revealed");
      await recording.waitUntil(4300);
      recording.mark("open-original-preview"); await result.locator(".previewable-image").dblclick({ delay: 100 });
      const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
      await expect(preview).toBeVisible();
      await preview.locator(".asset-stage img").evaluate(element => (element as HTMLImageElement).decode());
      await expect(preview.locator(".asset-stage img")).toHaveAttribute("src", `/api/assets/${f.resultAsset.id}/content`);
      expect(await preview.locator(".asset-stage img").evaluate(element => ({ width: (element as HTMLImageElement).naturalWidth,
        height: (element as HTMLImageElement).naturalHeight }))).toMatchObject({ width: f.resultAsset.metadata.width, height: f.resultAsset.metadata.height });
      await expect(preview.getByRole("heading", { name: f.resultAsset.name, exact: true })).toBeVisible();
      recording.mark("original-preview-ready");
      const originalDownload = preview.getByRole("button", { name: "下载原图", exact: true });
      await expect(originalDownload).toBeEnabled();
      await recording.waitUntil(6500);
      const downloaded = page.waitForEvent("download");
      recording.mark("download-original-click"); await originalDownload.click();
      const download = await downloaded;
      expect(await download.failure()).toBeNull();
      expect(download.url()).toBe(new URL(downloadPath, page.url()).toString());
      const saved = info.outputPath("original-result-download.png"); await download.saveAs(saved);
      const bytes = await readFile(saved); expect(bytes).toEqual(originalBytes);
      expect(download.suggestedFilename()).toBe(f.resultAsset.name);
      const downloadTransfers = proxy.transfers.filter(transfer => transfer.download);
      expect(downloadTransfers).toHaveLength(1);
      expect(downloadTransfers[0]).toMatchObject({ method: "GET", status: 200, completed: true,
        bytes: originalBytes.length, sha256: sha256(originalBytes), contentType: f.resultAsset.mimeType });
      expect(proxy.transfers.some(transfer => !transfer.download && transfer.status === 200 && transfer.completed)).toBe(true);
      expect(proxy.denied).toEqual([]);
      await expect(page.getByRole("dialog", { name: "下载图片", exact: true })).toHaveCount(0);
      await expect(preview).toBeVisible();
      recording.mark("original-file-downloaded-and-byte-verified");
      await writeFile(join(output, "S5-final-original-download-proof.json"), JSON.stringify({
        offlineFixture: true, providerRequests: 0, generationSource: "Explicit mock task success referencing an isolated production-uploaded original",
        transferSource: "Owned loopback proxy streams the unchanged production content response; Chrome native download saved an actual file",
        request: download.url(), assetId: f.resultAsset.id, filename: download.suggestedFilename(),
        proxyTransfer: downloadTransfers[0],
        originalBytes: originalBytes.length, downloadedBytes: bytes.length, originalSha256: sha256(originalBytes), downloadedSha256: sha256(bytes),
        equalBytes: true, converted: false, downloadCompletedAtMs: recording.elapsed(),
      }, null, 2), "utf8");
      expect(recording.elapsed(), "All actions and byte verification must finish before 9s; never cut or speed up incomplete actions").toBeLessThan(9000);
      await recording.waitUntil(10_000); f.clean();
    } finally { await recording.stop(); }
    // If an action misses the deadline, retain the full raw recording and fail;
    // this export is reached only after the entire real action chain completed.
    await recording.exportWebm(join(output, "S5-final-run-preview-download-dark-10s.webm"), 10);
  } finally {
    await proxy.close();
    await mkdir(info.outputPath(), { recursive: true });
    await writeFile(info.outputPath("native-download-origin.json"), JSON.stringify({
      upstream: baseURL, origin: proxy.origin, assetId: storedResultAsset.id, transfers: proxy.transfers, denied: proxy.denied,
      productionResponseReencoded: false, injectedHeader: "Existing isolated test token (value omitted)",
      nativeDownloadRequired: true,
    }, null, 2), "utf8");
    const removed = await request.delete(`/api/assets/${storedResultAsset.id}`);
    expect(removed.ok(), "Only the isolated uploaded fixture asset is removed").toBe(true);
    await removed.dispose();
  }
});
