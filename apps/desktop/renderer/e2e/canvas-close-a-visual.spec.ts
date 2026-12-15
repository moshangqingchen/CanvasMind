import { expect, test } from "@playwright/test";
import { graphiteFixture, imageModel, LABELS } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 }, trace: "off" });
for (const theme of ["dark", "light"] as const) {
  test(`收口A 首挂完整显示、档位数字单位、标签避线与共用筛选 ${theme}`, async ({ page }) => {
    const f = await graphiteFixture(page, { theme, count: 2, reducedMotion: "no-preference" });
    await f.open();
    const panel = f.panel();
    // These assertions deliberately precede any screenshot/animation helper.
    const initial = await panel.locator("[data-change-only-text]").evaluateAll(elements => elements.map(element => ({
      opacity: getComputedStyle(element).opacity, animations: element.getAnimations().length,
    })));
    expect(initial.length).toBeGreaterThanOrEqual(2);
    expect(initial.every(value => value.opacity === "1" && value.animations === 0)).toBe(true);
    const tiers = panel.getByRole("group", { name: "自动与输出分辨率快捷档位", exact: true });
    await expect(tiers.locator('[data-value="2K"]')).toHaveAttribute("aria-pressed", "true");
    expect(await tiers.locator("[data-selection-indicator]").evaluate(element => (element as HTMLElement).style.transition)).toBe("none");
    await expect(panel.locator(".resolution-price-unit")).toHaveText("单位：CNY / 张");
    const prices = tiers.locator("button small");
    expect(await prices.allTextContents()).toEqual(["0.125", "0.125", "0.125", "0.125"]);
    expect(await prices.evaluateAll(elements => elements.every(element => getComputedStyle(element).whiteSpace === "nowrap"))).toBe(true);

    const node = page.locator('.react-flow__node[data-id="image"]');
    const handle = await node.locator('.react-flow__handle[data-port-kind="image[]"]').boundingBox();
    const label = await node.locator(".node-port-title").filter({ hasText: /^参考图$/u }).boundingBox();
    expect(handle && label && label.y + label.height <= handle.y + handle.height / 2 - 5).toBe(true);
    await panel.getByRole("combobox", { name: new RegExp(`${LABELS.image} 模型`) }).click();
    await expect(page.getByRole("combobox", { name: "模型类型筛选", exact: true })).toHaveJSProperty("tagName", "BUTTON");
    await page.getByRole("combobox", { name: "模型类型筛选", exact: true }).click();
    await page.getByRole("listbox", { name: "模型类型筛选选项", exact: true }).getByRole("option", { name: "图像", exact: true }).click();
    await expect(page.getByRole("tablist", { name: "型号目录范围", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "模型状态筛选", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tablist", { name: "型号目录范围", exact: true })).toBeVisible();
    const option = page.getByRole("option", { name: imageModel.name, exact: true });
    await expect(option).toContainText(imageModel.id);
    await expect(option.locator('[id$="-name"]')).toHaveText(imageModel.name);
    const identity = await option.locator('[id$="-name"]').evaluate(element => {
      const row = element.closest('[role="option"]')!.getBoundingClientRect();
      const lines: { top: number; characters: string[] }[] = [];
      const textNodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let textNode: Node | null;
      let inside = true;
      while ((textNode = textNodes.nextNode())) {
        let offset = 0;
        for (const character of Array.from(textNode.textContent ?? "")) {
          const range = document.createRange();
          range.setStart(textNode, offset); range.setEnd(textNode, offset + character.length);
          offset += character.length;
          if (!character.trim()) continue;
          const rect = Array.from(range.getClientRects()).find(bounds => bounds.width > 0 && bounds.height > 0);
          if (!rect) { inside = false; continue; }
          inside &&= rect.left >= row.left - 1 && rect.right <= row.right + 1
            && rect.top >= row.top - 1 && rect.bottom <= row.bottom + 1;
          const line = lines.find(item => Math.abs(item.top - rect.top) <= 1);
          if (line) line.characters.push(character);
          else lines.push({ top: rect.top, characters: [character] });
        }
      }
      lines.sort((a, b) => a.top - b.top);
      return { lines: lines.map(line => line.characters.join("")), inside, textOverflow: getComputedStyle(element).textOverflow };
    });
    expect(identity.lines.length).toBeGreaterThan(0);
    expect(identity.lines.length).toBeLessThanOrEqual(2);
    expect(identity.lines.at(-1)).not.toMatch(/^\p{Script=Han}$/u);
    expect(identity.inside).toBe(true);
    expect(identity.textOverflow).not.toBe("ellipsis");
    const order = await option.evaluate(element => {
      const name = element.querySelector('[id$="-name"]')!.getBoundingClientRect();
      const id = element.querySelector('[id$="-id"]')!.getBoundingClientRect();
      const price = element.querySelector('[id$="-price"]')!.getBoundingClientRect();
      return name.bottom <= id.top + 1 && id.bottom <= price.top + 1;
    });
    expect(order).toBe(true);
    expect(f.data().model).toBe(imageModel.id);
    f.clean();
  });

  test(`收口A 生成主状态与次级独立任务入口不产生过时toast ${theme}`, async ({ page }) => {
    const f = await graphiteFixture(page, { theme, count: 2, reference: false, simulateRun: true });
    await f.open();
    const primary = f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true });
    await expect(primary).toHaveText("运行");
    await primary.click();
    await expect.poll(() => f.submitted.length).toBe(1);
    const firstRunId = f.snapshot.run.id;
    await expect(primary).toHaveText("生成中");
    await expect(primary).toBeDisabled();
    const secondary = f.panel().getByRole("button", { name: `为 ${LABELS.image} 另建独立任务`, exact: true });
    await expect(secondary).toBeEnabled();
    await expect(page.getByText("任务已提交，正在等待 API 服务商返回", { exact: true })).toHaveCount(0);
    await secondary.click();
    await expect.poll(() => f.submitted.length).toBe(2);
    const secondRunId = f.snapshot.run.id;
    expect(secondRunId).not.toBe(firstRunId);
    expect(f.runSnapshots.size).toBe(2);
    await f.finishRun("succeeded", firstRunId);
    await expect(primary).toHaveText("生成中");
    await expect(secondary).toBeEnabled();
    await f.finishRun();
    await expect(primary).toHaveText("再生成一张");
    await expect(primary).toBeEnabled();
    await expect(secondary).toHaveCount(0);
    await expect(page.getByText("任务已提交，正在等待 API 服务商返回", { exact: true })).toHaveCount(0);
    f.clean();
  });
}
