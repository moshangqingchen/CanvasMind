import { expect, test } from "@playwright/test";
import type { ModelDescriptor } from "@super-canvas/providers";
import { graphiteFixture } from "./helpers/graphite-fixture";
import { openParameterAdvanced } from "./helpers/parameter-controls";

test.use({ viewport: { width: 1600, height: 1000 } });

// These manual schemas exercise native editor contracts only. Every application
// API is in memory; the fixture rejects generation and external requests.
const resolutionModel: ModelDescriptor = {
  id: "offline-native-open-resolution", name: "离线原生开放分辨率", operations: ["image.generate", "image.edit"],
  inputKinds: ["text", "image"], outputKinds: ["image"],
  metadata: { source: "manual", canvasRunnable: true, catalogMembershipVerified: true,
    imageNativeParameterContract: true, imageNativeResolutionParameter: "resolution" },
  parameters: [
    { key: "resolution", label: "分辨率", control: "select", valueType: "string", allowCustomValue: true,
      options: ["1K", "2K", "4K"].map(value => ({ value, label: value })) },
    { key: "quality", label: "质量", control: "select", options: [{ value: "high", label: "高" }] },
  ],
};

test("原生高级分辨率字段 Escape 取消事务后保留面板和原值", async ({ page }) => {
  const original = { resolution: "1K", quality: "high" };
  const fixture = await graphiteFixture(page, { image: resolutionModel, parameters: original, reference: false });
  await fixture.open();
  const panel = fixture.panel();
  await openParameterAdvanced(panel);
  const resolution = panel.getByRole("textbox", { name: "自定义分辨率参数", exact: true });
  await expect(resolution).toHaveValue("1K");
  await resolution.fill("custom-native-tier");
  await expect.poll(() => fixture.data().parameters?.resolution).toBe("custom-native-tier");
  await resolution.press("Escape");
  await expect(panel).toBeVisible();
  await expect(resolution).toHaveValue("1K");
  await resolution.press("Tab");
  await page.getByRole("button", { name: "关闭 花器产品海报 参数", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  expect(fixture.data().parameters).toEqual(original);
  await expect(page.locator('[data-canvas-island="actions"]').getByRole("button", { name: "撤销", exact: true })).toBeDisabled();
  await page.reload(); await fixture.open(); await openParameterAdvanced(panel);
  await expect(resolution).toHaveValue("1K");
  fixture.clean();
});

test("原生 Genimage 宽高缓冲 Escape 后失焦不提交，原始 size 与历史保持", async ({ page }) => {
  const model: ModelDescriptor = {
    ...resolutionModel, id: "gpt-image-2", name: "离线 Genimage 尺寸合同",
    metadata: { ...resolutionModel.metadata, imageNativeResolutionParameter: "size", genimageNativeSizeOpen: true },
    parameters: [
      { key: "size", label: "分辨率", control: "select", valueType: "string", allowCustomValue: true,
        options: ["1K", "2K", "4K"].map(value => ({ value, label: value })) },
      resolutionModel.parameters![1]!,
    ],
  };
  const original = { size: "1024x1024", quality: "high" };
  const fixture = await graphiteFixture(page, { image: model, parameters: original, reference: false });
  await fixture.open();
  const panel = fixture.panel();
  await openParameterAdvanced(panel);
  for (const label of ["图片宽度", "图片高度"]) {
    const dimension = panel.getByLabel(label, { exact: true });
    await expect(dimension).toHaveValue("1024");
    await dimension.fill("1536");
    await dimension.press("Escape");
    await expect(panel).toBeVisible();
    await expect(dimension).toHaveValue("1024");
    await dimension.press("Tab");
  }
  await page.getByRole("button", { name: "关闭 花器产品海报 参数", exact: true }).click();
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  expect(fixture.data().parameters).toEqual(original);
  await expect(page.locator('[data-canvas-island="actions"]').getByRole("button", { name: "撤销", exact: true })).toBeDisabled();
  await page.reload(); await fixture.open(); await openParameterAdvanced(panel);
  await expect(panel.getByLabel("图片宽度", { exact: true })).toHaveValue("1024");
  await expect(panel.getByLabel("图片高度", { exact: true })).toHaveValue("1024");
  fixture.clean();
});
