import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { DesktopAssetDownloadReceipt } from "../lib/desktop-client";
import { graphiteFixture } from "./helpers/graphite-fixture";
import { settledScreenshot } from "./helpers/settled-visual";

test.use({ viewport: { width: 1600, height: 1000 }, video: "off", trace: "off" });
type ReceiptWindow = Window & {
  __downloadReceiptFixture?: {
    request?: { id: string; url: string };
    revealed?: string;
    emit: (state: DesktopAssetDownloadReceipt["state"]) => void;
  };
};
async function capture(page: Page, info: TestInfo, name: string) {
  const folder = process.env.P3_DOWNLOAD_ATLAS_DIR ?? (process.env.P2_ATLAS_DIR
    ? join(process.env.P2_ATLAS_DIR, "brief09-downloads") : info.outputPath("download-receipts"));
  await mkdir(folder, { recursive: true });
  await settledScreenshot(page, { path: join(folder, `${name}.png`),
    style: "nextjs-portal { visibility:hidden!important; }" }, info, name);
}

for (const theme of ["dark", "light"] as const) {
  test(`下载完成、取消与中断回执机位 ${theme}`, async ({ page }, info) => {
    await page.addInitScript(() => {
      const w = window as ReceiptWindow;
      let receive: (receipt: DesktopAssetDownloadReceipt) => void = () => {};
      const fixture: NonNullable<ReceiptWindow["__downloadReceiptFixture"]> = {
        emit: state => {
          if (!fixture.request) throw new Error("No download was initiated through the real UI");
          receive({ id: fixture.request.id, state, filename: "青蓝花器-原始结果.png", receivedBytes: state === "completed" ? 1024 : 0 });
        },
      };
      const listen = () => () => {};
      w.__downloadReceiptFixture = fixture;
      w.superCanvasDesktop = {
        onPrepareExit: listen, onDraining: listen, onOpenUpdate: listen, onUpdate: listen,
        getUpdate: async () => ({ phase: "idle", currentVersion: "0.2.145", enabled: false }),
        registerAssetDownload: async (request: { id: string; url: string }) => { fixture.request = request; },
        onAssetDownload: (callback: (receipt: DesktopAssetDownloadReceipt) => void) => { receive = callback; return () => {}; },
        revealAssetDownload: async (id: string) => { fixture.revealed = id; },
      } as unknown as typeof window.superCanvasDesktop;
    });
    const f = await graphiteFixture(page, { theme, count: 2, running: true, reducedMotion: "no-preference" });
    try {
      await f.open();
      await f.finishRun();
      const result = page.locator('.generated-result-node[data-generated-status="succeeded"]').first();
      await expect(result.locator("img").first()).toBeVisible();
      await result.locator("img").first().evaluate(element => (element as HTMLImageElement).decode());
      const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
      const island = page.locator("[data-dynamic-island]");
      const emit = (state: DesktopAssetDownloadReceipt["state"]) => page.evaluate(value => {
        (window as ReceiptWindow).__downloadReceiptFixture!.emit(value);
      }, state);
      const openPreview = async () => {
        if (await island.getAttribute("data-open") === "true") await island.getByRole("button", { name: /^任务与保存状态/u }).click();
        await result.locator(".previewable-image").dblclick({ delay: 100 });
        await expect(preview).toBeVisible();
        await preview.locator(".asset-stage img").evaluate(element => (element as HTMLImageElement).decode());
      };
      const initiate = async () => {
        await preview.getByRole("button", { name: "下载原图", exact: true }).click();
        await expect(preview.getByRole("status", { name: "下载状态", exact: true })).toHaveAttribute("data-download-state", "pending");
      };
      const showIsland = async () => {
        if (await island.getAttribute("data-open") !== "true") await island.getByRole("button", { name: /^任务与保存状态/u }).click();
        await expect(island.getByRole("status", { name: "下载状态", exact: true })).toBeVisible();
      };
      await openPreview(); await initiate(); await emit("completed");
      const feedback = preview.getByRole("status", { name: "下载状态", exact: true });
      await expect(feedback).toContainText("下载完成"); await expect(feedback).toContainText("青蓝花器-原始结果.png");
      await expect(feedback.getByRole("button", { name: "打开所在文件夹", exact: true })).toBeVisible();
      await capture(page, info, `download-01-completed-preview-${theme}`);
      await feedback.getByRole("button", { name: "打开所在文件夹", exact: true }).click();
      expect(await page.evaluate(() => {
        const fixture = (window as ReceiptWindow).__downloadReceiptFixture!; return fixture.revealed === fixture.request!.id;
      })).toBe(true);
      await preview.getByRole("button", { name: "关闭", exact: true }).click(); await showIsland();
      await capture(page, info, `download-02-completed-island-${theme}`);
      for (const [state, caption, number] of [["cancelled", "已取消下载", "03"], ["interrupted", "下载中断", "04"]] as const) {
        await openPreview(); await initiate(); await emit(state);
        await preview.getByRole("button", { name: "关闭", exact: true }).click(); await showIsland();
        const status = island.getByRole("status", { name: "下载状态", exact: true });
        await expect(status).toHaveAttribute("data-download-state", state); await expect(status).toContainText(caption);
        await expect(status.getByRole("button", { name: "打开所在文件夹", exact: true })).toHaveCount(0);
        await capture(page, info, `download-${number}-${state}-${theme}`);
      }
      await info.attach("download-receipt-atlas-scope", { body: JSON.stringify({ theme,
        evidence: "Synthetic offline preload receipts for UI state only. Genuine native files, done events and ownership are covered separately by packaged smoke.",
        source: "graphiteFixture", supplierRequests: 0 }), contentType: "application/json" });
      expect(f.submitted).toHaveLength(0); f.clean();
    } finally { await page.close(); }
  });
}
