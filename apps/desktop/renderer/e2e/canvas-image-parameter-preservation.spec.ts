import { expect, test } from "@playwright/test";
import type { ModelDescriptor } from "@super-canvas/providers";
import { graphiteFixture } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 } });

test("opening image parameters preserves saved invalid values even with linked constraints and legacy numeric clamping", async ({ page }) => {
  const model: ModelDescriptor = {
    id: "offline-image-preservation-fixture", name: "离线参数保留合同", operations: ["image.generate", "image.edit"],
    inputKinds: ["text", "image"], outputKinds: ["image"],
    metadata: { canvasRunnable: true, catalogMembershipVerified: true, clampNumericParameters: true },
    parameters: [
      { key: "quality", label: "质量", control: "select", default: "high", options: [{ value: "high", label: "高" }],
        constraints: [{ when: [{ parameter: "n", values: [8] }], options: [{ value: "high", label: "高" }] }] },
      { key: "n", label: "数量", control: "number", valueType: "integer", min: 1, max: 4, default: 1 },
    ],
  };
  const original = { quality: "legacy-quality", n: 8 };
  const fixture = await graphiteFixture(page, { image: model, parameters: original });
  await fixture.open();
  const panel = fixture.panel();
  const visibleNodeGeometry = await page.locator('.react-flow__node[data-id="image"] .node-card').evaluate(card => {
    const frame = card.getBoundingClientRect();
    const content = card.querySelector(".node-generation-content")!.getBoundingClientRect();
    const editor = card.querySelector(".node-inline-editor")!.getBoundingClientRect();
    const footer = card.querySelector(".node-inline-toolbar")!.getBoundingClientRect();
    return { visiblePrompt: Math.max(0, Math.min(content.bottom, editor.bottom) - Math.max(content.top, editor.top)), footerBottom: footer.bottom, cardBottom: frame.bottom };
  });
  expect(visibleNodeGeometry.visiblePrompt).toBeGreaterThanOrEqual(48);
  expect(visibleNodeGeometry.footerBottom).toBeLessThanOrEqual(visibleNodeGeometry.cardBottom);
  await expect(panel.getByRole("spinbutton", { name: "数量", exact: true })).toHaveValue("8");
  await expect(panel.getByRole("combobox", { name: "质量", exact: true })).toContainText("legacy-quality");
  await expect(panel.getByRole("button", { name: "高级设置", exact: true })).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByRole("status", { name: "当前参数与目录数据", exact: true })).toContainText("当前值：8");
  await panel.getByRole("button", { name: "参数与来源", exact: true }).click();
  const details = panel.getByLabel("当前参数与目录数据明细", { exact: true });
  await expect(details).toBeVisible();
  await expect(details).toContainText("当前值：8");
  await expect(details).toContainText("目录范围：1–4");
  await page.keyboard.press("Escape");
  await page.reload();
  await fixture.open();
  await expect(panel.getByRole("spinbutton", { name: "数量", exact: true })).toHaveValue("8");
  await expect(panel.getByRole("combobox", { name: "质量", exact: true })).toContainText("legacy-quality");
  expect(fixture.data().parameters).toEqual(original);
  fixture.clean();
});
