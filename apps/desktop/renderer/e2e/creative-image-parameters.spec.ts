import { expect, test } from "@playwright/test";
import { installNeuralFixture } from "./helpers/neural-fixture";
import { chooseParameterOption, chooseParameterSegment, openParameterAdvanced } from "./helpers/parameter-controls";

// Same model ID, different native contracts. The fixture intercepts all requests.
for (const openSize of [true, false]) {
  test(openSize ? "创作参数可清空重填分辨率，独立宽高和透明置灰" : "创作参数按分组禁用自定义分辨率，保留透明切换", async ({ page }) => {
    await page.setViewportSize(openSize ? { width: 1280, height: 840 } : { width: 375, height: 740 });
    const fixture = await installNeuralFixture(page, { motion: false, theme: openSize ? "dark" : "light" });
    const id = "gemini-nano-banana-3";
    const connection = fixture.connections[0]!;
    fixture.connections.splice(1);
    const group = openSize ? "default" : "banana-全系列";
    connection.config = { ...connection.config, supplierName: "离线示例", defaultModel: id, scannedModelIds: [id],
      baseUrl: openSize ? "https://genimage.pro/v1" : "https://token.secure-skill.com/v1",
      accountKeyGroup: group, modelGroup: group, accountKeyGroupId: openSize ? "1" : "33",
      modelCatalogModels: [{ id, name: id, operations: ["image.generate", "image.edit"],
        pricing: openSize ? { kind: "per-request", billingUnit: "request", currency: "USD", unitAmount: 0.08,
          checkedAt: "2026-12-10", confidence: "exact" } : undefined,
        inputKinds: ["text", "image"], outputKinds: ["image"], metadata: { canvasRunnable: true } }] };
    await page.goto("/create");
    const trigger = page.getByRole("button", { name: "模型参数", exact: true });
    const panel = page.getByRole("dialog", { name: "模型参数" });
    await trigger.click();
    const tiers = panel.getByRole("group", { name: "自动与输出分辨率快捷档位" });
    const ratio = panel.getByRole("combobox", { name: "画面比例" });
    await chooseParameterSegment(tiers, "2K");
    await chooseParameterOption(ratio, "16:9");
    await openParameterAdvanced(panel);
    const mode = panel.getByRole("group", { name: "生成模式" });
    const transparent = mode.getByRole("button", { name: "透明", exact: true });
    const resolution = panel.getByRole("textbox", { name: "自定义分辨率参数" });
    if (openSize) {
      await expect(panel.locator(".resolution-price-unit")).toHaveText("单位：USD / 次");
      await expect(panel.getByLabel("当前参数报价")).toContainText("0.08 USD");
      await expect(resolution).toBeEditable();
      await expect(panel.getByText("自定义分辨率", { exact: true })).toHaveCount(1);
      await expect(panel.getByText("分辨率参数", { exact: true })).toHaveCount(0);
      await expect(resolution).toHaveValue("2K");
      await resolution.clear();
      await expect(resolution).toHaveValue("");
      await resolution.pressSequentially("4K");
      await resolution.blur();
      await expect(tiers.locator('[data-value="4K"]')).toHaveAttribute("aria-pressed", "true");
      await expect(transparent).toBeDisabled();
      await expect(mode.getByRole("button", { name: "普通", exact: true })).toHaveAttribute("aria-pressed", "true");
    } else {
      await expect(panel.locator(".resolution-price-unit")).toHaveCount(0);
      await expect(resolution).toHaveCount(0);
      await expect(panel.getByRole("button", { name: "自定义分辨率", exact: true })).toBeDisabled();
      await transparent.click();
      await expect(transparent).toHaveAttribute("aria-pressed", "true");
    }
    await expect(panel.getByRole("button", { name: "自定义宽高", exact: true })).toBeDisabled();
    expect((await ratio.innerText()).match(/16:9/gu)).toHaveLength(1);
    const advanced = panel.locator(".image-advanced-fields");
    expect(await advanced.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expect(advanced).toHaveCSS("grid-template-columns", /^\d+(\.\d+)?px$/u);
    await expect(panel.getByRole("button", { name: "价格明细", exact: true })).toBeInViewport({ ratio: 0.95 });
    await expect(panel.getByRole("button", { name: "完成", exact: true })).toBeInViewport({ ratio: 1 });
    await panel.screenshot({ path: test.info().outputPath("advanced.png"), animations: "disabled" });
    await panel.getByRole("button", { name: "高级设置", exact: true }).click();
    for (const name of ["参数与来源", "价格明细"]) {
      const button = panel.getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await button.click();
    }
    await panel.getByRole("button", { name: "完成", exact: true }).click();
    await trigger.click();
    await expect(ratio).toHaveAttribute("data-value", "16:9");
    await openParameterAdvanced(panel);
    if (openSize) await expect(resolution).toHaveValue("4K");
    else await expect(transparent).toHaveAttribute("aria-pressed", "true");
    expect(fixture.mutations).toEqual([]);
    fixture.assertSafe();
  });
}
