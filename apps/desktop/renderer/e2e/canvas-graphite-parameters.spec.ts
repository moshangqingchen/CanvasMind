import { expect, test } from "@playwright/test";
import { atlas, graphiteFixture, imageModel, LABELS } from "./helpers/graphite-fixture";
import type { ModelDescriptor } from "@super-canvas/providers";

test.use({ viewport: { width: 1600, height: 1000 } });

for (const theme of ["dark", "light"] as const) {
  test(`图片参数 常用高级、尺寸质量、单价总价与保存 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme });
    await f.open(); const panel = f.panel();
    const advanced = panel.getByRole("button", { name: "高级设置", exact: true });
    if (await advanced.getAttribute("aria-expanded") !== "true") await advanced.click();
    await page.setViewportSize({ width: 1600, height: 1800 });
    await atlas(page, info, "S4", `01-图片参数完整长图-${theme}`);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await advanced.click();
    const tiers = panel.getByRole("group", { name: "自动与输出分辨率快捷档位", exact: true });
    await expect(tiers).toHaveCount(1);
    await tiers.getByRole("button", { name: /^4K/u }).click();
    await expect.poll(() => String(f.data().parameters?.size)).toBe("4096x4096");
    await atlas(page, info, "S4", `02-参数档位4K-${theme}`);
    const ratio = panel.getByRole("combobox", { name: "画面比例", exact: true });
    await ratio.click();
    await atlas(page, info, "S4", `04-比例下拉展开-${theme}`);
    await page.getByRole("option", { name: /3840.*2160/u }).click();
    await expect.poll(() => String(f.data().parameters?.size)).toBe("3840x2160");
    const quality = panel.getByRole("combobox", { name: "质量", exact: true });
    await quality.click();
    await atlas(page, info, "S4", `05-质量下拉展开-${theme}`);
    await page.locator('[role="option"][data-value="high"]').click();
    const count = panel.getByRole("spinbutton", { name: "数量", exact: true });
    await count.fill("3"); await count.press("Tab");
    await expect(panel.getByTestId("param-panel-total-price")).toContainText("0.375");
    if (await advanced.getAttribute("aria-expanded") !== "true") await advanced.click();
    await expect(panel.getByLabel("图片宽度", { exact: true })).toHaveValue("3840");
    await expect(panel.getByLabel("图片高度", { exact: true })).toHaveValue("2160");
    await atlas(page, info, "S4", `06-高级设置宽高与格式-${theme}`);
    const format = panel.getByRole("combobox", { name: "输出格式", exact: true });
    await format.click(); await page.locator('[role="option"][data-value="webp"]').click();
    await advanced.click();
    await expect(advanced).toHaveAttribute("aria-expanded", "false");
    await expect(advanced).toContainText("已改");
    await atlas(page, info, "S4", `07-高级折叠保留非默认值-${theme}`);
    await panel.getByRole("button", { name: "价格明细", exact: true }).click();
    await atlas(page, info, "S4", `14-价格明细-${theme}`);
    await expect.poll(() => f.data().parameters).toMatchObject({ size: "3840x2160", quality: "high", n: 3, output_format: "webp" });
    await page.reload(); await f.open();
    await expect(advanced).toHaveAttribute("aria-expanded", "true");
    await expect(count).toHaveValue("3");
    f.clean();
  });

  test(`型号线路 可用全部长ID与旧选择横幅 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme }); await f.open(); const panel = f.panel();
    const picker = panel.getByRole("combobox", { name: `${LABELS.image} 模型`, exact: false });
    await picker.click();
    await expect(page.getByRole("tab", { name: /^可用/u })).toHaveAttribute("aria-selected", "true");
    await atlas(page, info, "S4", `11-型号菜单可用-${theme}`);
    const name = page.getByRole("option", { name: imageModel.name, exact: true }).getByText(imageModel.name, { exact: true });
    await expect(name).toHaveText(imageModel.name);
    expect(await name.evaluate(el => getComputedStyle(el).textOverflow)).not.toBe("ellipsis");
    await page.getByRole("tab", { name: /^全部型号/u }).click();
    await atlas(page, info, "S4", `12-型号菜单全部-${theme}`);
    await page.keyboard.press("Escape");
    await panel.getByRole("button", { name: `${LABELS.image} 线路`, exact: true }).click();
    await atlas(page, info, "S4", `13-换线路-${theme}`);
    await page.locator('[data-route-id="graphite-secondary"] button[data-route-choice]').click();
    await expect.poll(() => f.data().connectionId).toBe("graphite-secondary");
    await expect(panel.getByTestId("param-panel-total-price")).toContainText("0.18");
    f.clean();
    const retained = await graphiteFixture(page, { theme, retained: true }); await retained.open();
    await expect(retained.panel()).toContainText("当前保存的型号不在这次读到的目录里");
    await atlas(page, info, "S4", `15-旧型号按原值保留-${theme}`);
    expect(retained.data().model).toBe("gpt-image-2.5-legacy-202609"); retained.clean();
  });

  test(`图片操作不匹配、读取失败与鉴权空页横幅 ${theme}`, async ({ page }, info) => {
    const operation = await graphiteFixture(page, { theme, image: { ...imageModel, operations: ["image.generate"] } });
    await operation.open();
    await expect(operation.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true })).toBeDisabled();
    await expect(operation.panel()).toContainText("接入参考图后");
    await atlas(page, info, "S4", `08-操作不匹配与切换候选-${theme}`);
    operation.clean();
    const failed = await graphiteFixture(page, { theme, status: "failed" }); await failed.open();
    await expect(failed.panel()).toContainText("目录读取失败");
    await atlas(page, info, "S4", `09-目录读取失败-${theme}`); failed.clean();
    const denied = await graphiteFixture(page, { theme, status: "unauthorized" }); await denied.open();
    await denied.panel().getByRole("combobox", { name: `${LABELS.image} 模型`, exact: false }).click();
    await expect(page.getByRole("tab", { name: "可用 0", exact: true })).toBeVisible();
    await atlas(page, info, "S4", `10-鉴权失败空页-${theme}`); denied.clean();
  });

  test(`素材输入、图片提示词空与运行、视频共壳 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme });
    await atlas(page, info, "S4", `16-素材输入节点-${theme}`);
    await page.locator('.react-flow__node[data-id="image"] .node-head').click();
    await atlas(page, info, "S4", `18-图片生成有提示词-${theme}`);
    await page.getByRole("button", { name: `编辑 ${LABELS.image} 提示词`, exact: true }).click();
    const editor = page.locator('.react-flow__node[data-id="image"] [contenteditable="true"]').first();
    await editor.fill(""); await editor.press("Tab");
    await atlas(page, info, "S4", `17-图片生成空提示词-${theme}`);
    await f.open("video");
    await expect(f.panel("video").getByLabel("视频时长", { exact: true })).toHaveValue("8");
    await atlas(page, info, "S4", `20-视频参数面板-${theme}`); f.clean();
    const active = await graphiteFixture(page, { theme, running: true });
    await expect(page.locator('.react-flow__node[data-id="image"] .node-card')).toHaveAttribute("data-node-status", "running");
    await active.open();
    await atlas(page, info, "S4", `19-图片生成运行中-${theme}`); active.clean();
  });

  test(`独立型号档位一次事务保留质量数量，撤销恢复 ${theme}`, async ({ page }, info) => {
    const fixed = (tier: "1K" | "4K"): ModelDescriptor => ({ ...imageModel, id: `gpt-image-2-${tier.toLowerCase()}`, name: `GPT Image 2 · ${tier}`,
      metadata: { ...imageModel.metadata, imageFixedResolution: tier, imageSupportedResolutions: [tier] },
      parameters: imageModel.parameters!.map(field => field.key === "size" ? { ...field, default: tier === "1K" ? "1024x576" : "3840x2160",
        options: [{ value: tier === "1K" ? "1024x576" : "3840x2160", label: `${tier} · 16:9 · ${tier === "1K" ? "1024 × 576" : "3840 × 2160"}` }] } : field),
    });
    const f = await graphiteFixture(page, { theme, image: fixed("1K"), extraModels: [fixed("4K")], parameters: { size: "1024x576", quality: "high", n: 3 } });
    await f.open(); const panel = f.panel();
    const tiers = panel.getByRole("group", { name: "输出分辨率档位", exact: true });
    await tiers.getByRole("button", { name: /^4K/u }).click();
    await expect.poll(() => f.data()).toMatchObject({ model: "gpt-image-2-4k", parameters: { size: "3840x2160", quality: "high", n: 3 } });
    await atlas(page, info, "S4", `03-按档位切型号-${theme}`);
    await page.locator('[data-canvas-island="actions"]').getByRole("button", { name: "撤销", exact: true }).click();
    await expect.poll(() => f.data()).toMatchObject({ model: "gpt-image-2-1k", parameters: { size: "1024x576", quality: "high", n: 3 } });
    f.clean();
  });
}
