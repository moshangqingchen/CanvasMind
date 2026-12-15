import { expect, test } from "@playwright/test";
import { atlas, graphiteFixture, LABELS } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 } });

for (const theme of ["dark", "light"] as const) {
  test(`石墨外壳 空画布和工具入口 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 0 });
    await atlas(page, info, "S3", `01-空画布-${theme}`);
    const rail = page.locator(".editor-rail");
    const buttons = rail.getByRole("button");
    expect(await buttons.count()).toBeGreaterThan(5);
    for (const button of await buttons.all()) {
      const name = await button.getAttribute("aria-label") ?? await button.getAttribute("title");
      expect(name).toBeTruthy();
    }
    await buttons.first().hover();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await atlas(page, info, "S3", `06-左侧工具栏悬停提示-${theme}`);
    await page.mouse.move(900, 650);
    await atlas(page, info, "S3", `07-底部工具条-${theme}`);
    await atlas(page, info, "S3", `08-灵动岛已保存-${theme}`);
    f.clean();
  });

  test(`石墨外壳 单活动停靠不移动视口，卡片草稿滚动保留 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme });
    const viewport = page.locator(".react-flow__viewport");
    const transform = await viewport.getAttribute("style");
    await f.open();
    const deck = page.getByRole("complementary", { name: "节点参数工作区" });
    const dockBox = (await deck.boundingBox())!;
    expect(Math.round(dockBox.width)).toBe(352);
    const workspace = (await page.locator(".canvas-wrap").boundingBox())!;
    expect(workspace.x + workspace.width).toBeLessThanOrEqual(dockBox.x + 1);
    expect(await viewport.getAttribute("style")).toBe(transform);
    await atlas(page, info, "S3", `03-图片节点停靠面板-${theme}`);
    const imagePanel = f.panel();
    const count = imagePanel.getByLabel("数量", { exact: true });
    await count.fill("3"); await count.press("Tab");
    const scroll = imagePanel.locator(".node-config-popover-body");
    await scroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
    const beforeScroll = await scroll.evaluate(element => element.scrollTop);
    await f.open("second");
    await expect(f.panel()).toBeHidden();
    await expect(f.panel("second")).toBeVisible();
    await atlas(page, info, "S3", `05-多卡页签-${theme}`);
    await page.getByRole("tab", { name: LABELS.image, exact: true }).click();
    await expect(count).toHaveValue("3");
    expect(await scroll.evaluate(element => element.scrollTop)).toBe(beforeScroll);
    // A hidden card remains mounted to retain local drafts and its own scroll.
    await expect(page.locator('.node-config-docked[data-config-node-id="second"]')).toHaveCount(1);
    await f.open("video");
    await expect(f.panel()).toBeHidden();
    await atlas(page, info, "S3", `04-视频节点停靠面板-${theme}`);
    expect(await viewport.getAttribute("style")).toBe(transform);
    f.clean();
  });

  test(`石墨外壳 24节点与已有运行详情 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 23, running: true });
    const boxes = await page.locator('.react-flow__node').evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      return { id: node.getAttribute('data-id'), left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    }));
    expect(boxes).toHaveLength(24);
    for (const [index, first] of boxes.entries()) for (const second of boxes.slice(index + 1))
      expect(first.right <= second.left || second.right <= first.left || first.bottom <= second.top || second.bottom <= first.top,
        `${first.id} and ${second.id} must occupy separate fixture cells`).toBe(true);
    await atlas(page, info, "S3", `02-24节点画布-${theme}`);
    const taskTrigger = page.getByRole("button", { name: /^任务与保存状态/u });
    await expect(taskTrigger).toContainText("生成中");
    await taskTrigger.click();
    await expect(page.getByRole("list", { name: "画布任务" })).toBeVisible();
    await atlas(page, info, "S3", `09-灵动岛运行中展开-${theme}`);
    const island = (await page.locator("[data-dynamic-island]").boundingBox())!;
    // The island now floats in the reserved top band. Expanding details may
    // cover content, but its collapsed anchor must stay fixed in that band.
    expect(island.y).toBeGreaterThanOrEqual(0);
    expect(island.y).toBeLessThan(24);
    expect(Math.abs(island.x + island.width / 2 - 800)).toBeLessThan(2);
    f.clean();
  });

  test(`石墨外壳 窄窗口停靠收起展开 ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    const f = await graphiteFixture(page, { theme });
    await f.open();
    const expectToolsSeparate = async () => {
      await expect.poll(() => page.evaluate(() => {
        const toolbar = document.querySelector<HTMLElement>(".canvas-toolbar")!.getBoundingClientRect();
        const controls = document.querySelector<HTMLElement>(".react-flow__controls")!.getBoundingClientRect();
        return Math.max(0, Math.min(toolbar.right, controls.right) - Math.max(toolbar.left, controls.left)) *
          Math.max(0, Math.min(toolbar.bottom, controls.bottom) - Math.max(toolbar.top, controls.top));
      }), { message: "底部工具条不能遮住缩放、适应、小地图与连线控制" }).toBe(0);
      expect(await page.locator(".react-flow__controls button").evaluateAll(buttons => buttons.every(button => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit === button || Boolean(hit && button.contains(hit));
      }))).toBe(true);
    };
    await expectToolsSeparate();
    const transform = await page.locator(".react-flow__viewport").getAttribute("style");
    await atlas(page, info, "S3", `11-窄窗口停靠展开-${theme}`);
    await page.getByRole("button", { name: "收起参数停靠区", exact: true }).click();
    await expect(f.panel()).toBeHidden();
    await expectToolsSeparate();
    await atlas(page, info, "S3", `10-窄窗口停靠收起-${theme}`);
    await page.getByRole("button", { name: "展开参数停靠区", exact: true }).click();
    await expect(f.panel()).toBeVisible();
    await expectToolsSeparate();
    expect(await page.locator(".react-flow__viewport").getAttribute("style")).toBe(transform);
    f.clean();
  });
}
