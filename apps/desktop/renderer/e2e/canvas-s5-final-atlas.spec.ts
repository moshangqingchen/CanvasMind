import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";
import { settledScreenshot } from "./helpers/settled-visual";

test.use({ viewport: { width: 1600, height: 1000 }, video: "off", trace: "off" });
async function capture(page: Page, info: TestInfo, name: string) {
  const output = process.env.S5_FINAL_ATLAS_DIR ?? (process.env.LIUGUANG_ATLAS_DIR
    ? join(process.env.LIUGUANG_ATLAS_DIR, "S5") : info.outputPath("s5-final"));
  await mkdir(output, { recursive: true });
  await settledScreenshot(page, { path: join(output, `${name}.png`),
    style: "nextjs-portal { visibility:hidden!important; }" }, info, name);
}

for (const theme of ["dark", "light"] as const) {
  test(`S5 最终状态机位 排队、运行与失败 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 2, running: true, initialRunStatus: "queued", reducedMotion: "no-preference" });
    await f.open();
    const result = page.locator('.react-flow__node[data-id="result"] .generated-result-node');
    await expect(result).toHaveAttribute("data-generated-status", "queued");
    await capture(page, info, `S5-01-queued-${theme}`);
    await f.setRunStatus("running");
    await expect(result).toHaveAttribute("data-generated-status", "running");
    await capture(page, info, `S5-02-running-${theme}`);
    await f.finishRun("failed");
    await expect(result).toHaveAttribute("data-generated-status", "failed");
    // The dock owns the filled primary action, including failure states.
    // Retrying from a result card remains an explicit secondary entry point.
    const retry = result.getByRole("button", { name: "再次运行 图片结果，原地替换失败结果", exact: true });
    await expect(retry).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(retry).toHaveCSS("border-top-width", "1px");
    await expect(f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }))
      .toHaveCSS("background-image", /linear-gradient/u);
    await capture(page, info, `S5-04-failure-${theme}`);
    expect(f.submitted).toHaveLength(0); f.clean();
  });

  test(`S5 最终状态机位 成功、原图与转换设置 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 2, reducedMotion: "no-preference", simulateRun: true });
    const conversionRequests: string[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === `/api/assets/${f.resultAsset.id}/content` && url.searchParams.has("format")) conversionRequests.push(request.url());
    });
    await f.open();
    await f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }).click();
    await expect.poll(() => f.submitted.length).toBe(1);
    await f.finishRun();
    const result = page.locator('.generated-result-node[data-generated-status="succeeded"]').first();
    await expect(result.locator("img").first()).toBeVisible();
    await result.locator("img").first().evaluate(element => (element as HTMLImageElement).decode());
    await capture(page, info, `S5-03-success-${theme}`);
    await result.locator(".previewable-image").dblclick({ delay: 100 });
    const preview = page.getByRole("dialog", { name: "素材预览", exact: true });
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("heading", { name: f.resultAsset.name, exact: true })).toBeVisible();
    await preview.locator(".asset-stage img").evaluate(element => (element as HTMLImageElement).decode());
    await expect(preview.locator(".asset-stage img")).toHaveAttribute("src", `/api/assets/${f.resultAsset.id}/content`);
    await expect(preview.getByRole("button", { name: "下载原图", exact: true })).toBeEnabled();
    await capture(page, info, `S5-05-original-preview-${theme}`);
    const conversion = preview.getByRole("region", { name: "图片格式转换", exact: true });
    const format = conversion.getByRole("combobox", { name: "转换格式", exact: true });
    await format.click();
    await page.getByRole("listbox", { name: "转换格式选项", exact: true }).getByRole("option", { name: "JPG", exact: true }).click();
    await expect(conversion.getByRole("button", { name: "转换为 JPG", exact: true })).toBeEnabled();
    await expect(conversion).toContainText("透明区域将填充白色");
    await format.click();
    await expect(page.getByRole("listbox", { name: "转换格式选项", exact: true })).toBeVisible();
    await capture(page, info, `S5-06-conversion-options-${theme}`);
    // This is the settings machine position, not simulated conversion success.
    // Real conversion encoding/alpha/retry coverage belongs to the B regression.
    expect(conversionRequests).toEqual([]); expect(f.submitted).toHaveLength(1); f.clean();
  });
}
