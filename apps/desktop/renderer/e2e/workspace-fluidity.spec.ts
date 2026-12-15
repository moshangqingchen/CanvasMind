import { expect, test } from "@playwright/test";
import { installNeuralFixture, neuralProjects } from "./helpers/neural-fixture";
import { clickWorkspaceModule } from "./helpers/workspace-navigation";

test("大列表只绘制视区内的连线，滚动、聚焦和暂停时端点保持一致", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const projects = Array.from({ length: 300 }, (_, i) => ({
    ...neuralProjects[0], id: `large-${i}`, title: `画布 ${i + 1}`,
  }));
  const fixture = await installNeuralFixture(page, { projects, noWebGL: true });
  await page.goto("/");
  await clickWorkspaceModule(page, "canvases");
  const rows = page.locator("article[data-curve-id]");
  await expect(rows).toHaveCount(300);
  const paths = page.locator('svg path[id^="curve-canvases-"][d]');
  const lights = page.locator('svg animateMotion');
  await expect.poll(() => paths.count()).toBeGreaterThan(1);
  expect(await paths.count()).toBeLessThan(12);
  await expect(lights).toHaveCount(await paths.count());
  const last = rows.last().getByRole("button");
  await last.scrollIntoViewIfNeeded();
  await last.focus();
  const active = page.locator('svg g[data-active="true"] path[id^="curve-"]');
  await expect(active).toHaveCount(1);
  const centerY = await last.evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.y + box.height / 2;
  });
  await expect.poll(async () => {
    const end = (await active.getAttribute("d"))?.split(" ").at(-1);
    return Math.abs(Number(end) - centerY);
  }).toBeLessThan(2);
  expect(await paths.count()).toBeLessThan(12);
  await page.getByRole("button", { name: "暂停动效" }).click();
  await expect(lights).toHaveCount(0);
  await expect.poll(() => paths.count()).toBeGreaterThan(1);
  await page.getByRole("button", { name: "开启动效" }).click();
  await expect.poll(() => lights.count()).toBeGreaterThan(1);
  expect(fixture.canvasReads).toEqual([]);
  fixture.assertSafe();
});

test("启动时直接进入上次的创作台，切回经典工作台后刷新不再重定向", async ({ page }) => {
  const fixture = await installNeuralFixture(page, { motion: false });
  const reads: string[] = [];
  page.on("request", req => {
    const path = new URL(req.url()).pathname;
    if (path === "/api/projects" || path === "/api/suppliers") reads.push(path);
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem("supercanvas:home-view")) localStorage.setItem("supercanvas:home-view", "creative");
  });
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "创作提示词" })).toBeVisible();
  await expect(page.getByRole("link", { name: "秋日品牌视觉" })).toBeVisible();
  expect(reads).toEqual(["/api/projects"]);
  expect(await page.evaluate(() => window.__superCanvasNeuralMetrics?.frames ?? 0)).toBe(0);
  await page.getByRole("link", { name: "经典工作台" }).click();
  await expect(page.getByTestId("neural-workspace")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("neural-workspace")).toBeVisible();
  fixture.assertSafe();
});

test("创作台切换分区时保留原文，光效随系统设置暂停，窄屏侧栏可按 Escape 退出", async ({ page }) => {
  const fixture = await installNeuralFixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/create");
  const prompt = page.getByRole("textbox", { name: "创作提示词" });
  const draft = "  未完成的草稿\n第二行  ";
  await prompt.fill(draft);
  const light = page.locator("main > div[aria-hidden=true] > span").last();
  await page.mouse.move(650, 185, { steps: 8 });
  await expect(light).toHaveCSS("opacity", "1");
  await expect(light).not.toHaveCSS("transform", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(light).toBeHidden();
  await page.getByRole("tab", { name: "画布" }).click();
  await page.getByRole("tab", { name: "生成" }).click();
  await expect(prompt).toHaveValue(draft);
  await page.setViewportSize({ width: 390, height: 844 });
  const trigger = page.getByRole("button", { name: "打开创作导航" });
  await trigger.click();
  await expect(page.getByRole("complementary", { name: "创作台导航" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});
