import { test, expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { graphiteFixture, imageModel, LABELS } from "./helpers/graphite-fixture";
import { settledScreenshot } from "./helpers/settled-visual";

test.use({ viewport: { width: 1600, height: 1000 }, trace: "off" });
const directory = (info: TestInfo) => process.env.LIUGUANG_ATLAS_DIR ?? info.outputPath("liuguang-atlas");
async function capture(page: Page, info: TestInfo, name: string) {
  await mkdir(directory(info), { recursive: true });
  await settledScreenshot(page, { path: join(directory(info), `${name}.png`), style: "nextjs-portal{visibility:hidden!important}" }, info, name);
}
async function expectSelectionMarker(container: Locator, selected: Locator) {
  const marker = container.locator(":scope > [data-selection-indicator]");
  await expect(marker).toBeVisible();
  await expect.poll(async () => {
    const [actual, target] = await Promise.all([marker.boundingBox(), selected.boundingBox()]);
    if (!actual || !target || !actual.width || !actual.height) return Number.POSITIVE_INFINITY;
    return Math.max(Math.abs(actual.x - target.x), Math.abs(actual.y - target.y),
      Math.abs(actual.width - target.width), Math.abs(actual.height - target.height));
  }, { message: "The visible marker must follow the actual selected control" }).toBeLessThan(1.5);
}
for (const theme of ["dark", "light"] as const) {
  test(`流光 选中底块首次挂载、切换及隐藏恢复 ${theme}`, async ({ page }) => {
    const f = await graphiteFixture(page, { theme, count: 2, reducedMotion: "no-preference" });
    await f.open();
    const tiers = f.panel().getByRole("group", { name: "自动与输出分辨率快捷档位", exact: true });
    const initialTier = tiers.locator('button[data-value="2K"]');
    await expect(initialTier).toHaveAttribute("aria-pressed", "true");
    await expectSelectionMarker(tiers, initialTier);
    const deckTabs = page.getByRole("tablist", { name: "已打开的节点参数", exact: true });
    await expectSelectionMarker(deckTabs, deckTabs.locator('.canvas-parameter-tab:has([aria-selected="true"])'));
    const modes = page.locator('[data-group="modes"]');
    await expectSelectionMarker(modes, modes.locator('[aria-pressed="true"]'));

    await f.panel().getByRole("combobox", { name: `${LABELS.image} 模型`, exact: false }).click();
    const modelTabs = page.getByRole("tablist", { name: "型号目录范围", exact: true });
    await expectSelectionMarker(modelTabs, modelTabs.getByRole("tab", { name: /^可用/u }));
    await modelTabs.getByRole("tab", { name: /^全部型号/u }).click();
    await expectSelectionMarker(modelTabs, modelTabs.getByRole("tab", { name: /^全部型号/u }));
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "收起参数停靠区", exact: true }).click();
    await expect(f.panel()).toBeHidden();
    await page.getByRole("button", { name: "展开参数停靠区", exact: true }).click();
    await expectSelectionMarker(tiers, initialTier);
    const nextTier = tiers.locator('button[data-value="4K"]');
    await nextTier.click();
    await expect(nextTier).toHaveAttribute("aria-pressed", "true");
    await expectSelectionMarker(tiers, nextTier);
    f.clean();
  });

  test(`流光 全部型号已实测筛选及可用页不受影响 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme }); await f.open();
    const imagePort = page.locator('.react-flow__node[data-id="image"] .react-flow__handle[data-port-kind="image[]"]');
    const textPort = page.locator('.react-flow__node[data-id="image"] .react-flow__handle[data-port-kind="text"]');
    const portColors = await Promise.all([imagePort, textPort].map(port => port.evaluate(element => getComputedStyle(element).backgroundColor)));
    expect(portColors[0], "Image and text handles must preserve their distinct type colors").not.toBe(portColors[1]);
    await f.panel().getByRole("combobox", { name: `${LABELS.image} 模型`, exact: false }).click();
    const available = page.getByRole("option"); const before = await available.count();
    await expect(page.getByRole("checkbox", { name: "已实测" })).toHaveCount(0);
    await page.getByRole("tab", { name: /^全部型号/u }).click();
    await expect(page.getByRole("checkbox", { name: "已实测" })).not.toBeChecked();
    await page.getByRole("checkbox", { name: "已实测" }).check();
    await expect(page.getByRole("option", { name: "Seedream 4.5", exact: true })).toHaveCount(0);
    await expect(page.getByRole("option", { name: imageModel.name, exact: true })).toBeVisible();
    await capture(page, info, `21-全部型号已实测-${theme}`);
    await page.getByRole("tab", { name: /^可用/u }).click();
    await expect(available).toHaveCount(before); f.clean();
  });

  test(`流光 真实离线状态驱动任务提示与结果单次显现 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 2, reducedMotion: "no-preference", simulateRun: true });
    await f.open();
    const feedback = f.panel().locator(".node-config-feedback");
    await expect(feedback).toBeEmpty();
    await expect(feedback).toBeHidden();
    await capture(page, info, `22-参数面板空闲-${theme}`);
    await f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }).click();
    await expect.poll(() => f.submitted.length).toBe(1);
    await expect(feedback).toHaveAttribute("data-phase", "running");
    await expect(feedback).toBeVisible();
    await expect(page.locator('[data-dynamic-island] [role="progressbar"]').first()).not.toHaveAttribute("aria-valuenow", /.+/);
    await capture(page, info, `23-运行中流光与灵动岛-${theme}`);
    await page.waitForTimeout(700);
    await f.finishRun();
    await expect.poll(() => page.locator(".generated-result-node img").first().evaluate(element => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0)).toBe(true);
    // Record the real expanding image, rather than the zero-radius first frame.
    await page.waitForTimeout(250);
    await capture(page, info, `24-结果显现瞬间-${theme}`);
    await expect(feedback).toHaveAttribute("data-phase", "done");
    await expect(feedback).toHaveText("生成完成");
    await page.waitForTimeout(1000);
    await capture(page, info, `25-生成完成-${theme}`);
    const overlay = page.getByTestId("canvas-liuguang-effects");
    const bursts = () => overlay.evaluate(element => (element as HTMLCanvasElement & { getLiuguangMetrics(): { successBursts: number } }).getLiuguangMetrics().successBursts);
    expect(await bursts()).toBe(1);
    await f.finishRun(); await page.waitForTimeout(100);
    expect(await bursts()).toBe(1);
    await page.reload(); await f.open();
    await expect(page.locator(".generated-result-node img").first()).toBeVisible();
    expect(await bursts()).toBe(0); f.clean();
  });

  test(`流光 任务失败与需关注均为事实状态 ${theme}`, async ({ page }, info) => {
    const failed = await graphiteFixture(page, { theme, count: 2, running: true }); await failed.open();
    await failed.finishRun("failed");
    await expect(failed.panel().locator(".node-config-feedback")).toHaveAttribute("data-phase", "failed");
    await capture(page, info, `26-生成失败-${theme}`); failed.clean();
    const attention = await graphiteFixture(page, { theme, count: 2, image: { ...imageModel, operations: ["image.generate"] } });
    await attention.open();
    await expect(attention.panel().locator(".node-config-feedback")).toHaveAttribute("data-phase", "attention");
    await capture(page, info, `27-需要处理-${theme}`); attention.clean();
  });

  test(`流光 旧偏好不再显示角色，窄窗口保留任务提示 ${theme}`, async ({ page }, info) => {
    await page.addInitScript(() => localStorage.setItem("supercanvas:canvas-companion", "true"));
    const f = await graphiteFixture(page, { theme, count: 2, running: true }); await f.open();
    const figures = page.locator("[data-canvas-companion], svg[data-character]");
    await expect(figures).toHaveCount(0);
    await page.getByRole("button", { name: "API 设置", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "供应商与模型设置" });
    await settings.getByRole("tab", { name: /外观/u }).click();
    await expect(settings.getByRole("switch", { name: "显示陪伴角色", exact: true })).toHaveCount(0);
    await capture(page, info, `29-外观设置-${theme}`);
    await settings.getByRole("button", { name: "关闭设置", exact: true }).click();
    await page.setViewportSize({ width: 1100, height: 800 });
    const feedback = f.panel().locator(".node-config-feedback");
    await expect(feedback).toHaveAttribute("data-phase", "running");
    await expect(feedback).toBeVisible();
    await expect(figures).toHaveCount(0);
    f.clean();
  });
}

test("流光 慢图在可显示后才揭示，任务完成边冲刺不等待图片", async ({ page }) => {
  const f = await graphiteFixture(page, { count: 2, reducedMotion: "no-preference", simulateRun: true, resultImageDelayMs: 1800 });
  await f.open();
  await f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }).click();
  await expect.poll(() => f.submitted.length).toBe(1);
  await f.finishRun();
  const overlay = page.getByTestId("canvas-liuguang-effects");
  const metrics = () => overlay.evaluate(element => (element as HTMLCanvasElement & {
    getLiuguangMetrics(): { pendingImageReveals: number; successBursts: number; activePulses: number };
  }).getLiuguangMetrics());
  await expect.poll(async () => (await metrics()).pendingImageReveals).toBe(1);
  expect((await metrics()).successBursts).toBe(0);
  expect((await metrics()).activePulses).toBeGreaterThan(0);
  await expect.poll(async () => (await metrics()).successBursts).toBe(1);
  expect((await metrics()).pendingImageReveals).toBe(0); f.clean();
});

