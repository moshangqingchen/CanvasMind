import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";
import { settledScreenshot } from "./helpers/settled-visual";

test.use({ viewport: { width: 1600, height: 1000 }, video: "off", trace: "off" });

async function capture(page: Page, info: TestInfo, name: string) {
  const output = process.env.LIUGUANG_ATLAS_DIR ? join(process.env.LIUGUANG_ATLAS_DIR, "S5") : info.outputPath("S5");
  await mkdir(output, { recursive: true });
  await settledScreenshot(page, { path: join(output, `${name}.png`),
    style: "nextjs-portal { visibility:hidden!important; }" }, info, name);
}

for (const theme of ["dark", "light"] as const) {
  test(`失败保留输入与编辑器，定位本次结果；结果移除后仍可查原错误 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 2, running: true });
    await f.open();
    const source = page.locator('.react-flow__node[data-id="image"]');
    const card = source.locator(".node-card");
    await source.getByRole("button", { name: `编辑 ${LABELS.image} 提示词`, exact: true }).click();
    const editor = source.locator('.tiptap-prompt[contenteditable="true"]');
    await expect(editor).toBeVisible();
    const editorHandle = await editor.elementHandle();
    expect(editorHandle).not.toBeNull();
    const prompt = await editor.innerText();
    expect(prompt).toContain("保留青蓝花器的材质与轮廓");
    const initialSize = await card.evaluate(element => ({ width: element.clientWidth, height: element.clientHeight }));
    const references = source.locator(".node-linked-assets");
    await expect(references).toContainText(f.asset.name);
    const model = source.getByRole("button", { name: `打开 ${LABELS.image} 模型与参数`, exact: true });
    await expect(model).toContainText("GPT Image 2.5");

    await f.finishRun("failed");
    const result = page.locator('.react-flow__node[data-id="result"]');
    await expect(result.locator(".generated-result-node")).toHaveAttribute("data-generated-status", "failed");
    await expect(source.locator(".node-status.failed")).toBeVisible();
    await expect(editor).toHaveText(prompt);
    expect(await editor.evaluate((element, original) => element === original, editorHandle!)).toBe(true);
    expect(await card.evaluate(element => ({ width: element.clientWidth, height: element.clientHeight }))).toEqual(initialSize);
    await expect(references).toBeVisible();
    await expect(model).toBeVisible();
    for (const content of [editor, references, model]) {
      expect(await content.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const owner = element.closest(".node-card")!.getBoundingClientRect();
        return bounds.height > 0 && bounds.top >= owner.top && bounds.bottom <= owner.bottom + 1;
      })).toBe(true);
    }
    const summary = source.getByRole("button", { name: "查看本次运行诊断", exact: true });
    await expect(summary).toBeVisible();
    await expect(source.getByText("查看完整错误详情", { exact: true })).toHaveCount(0);
    await expect(result.getByText("查看完整错误详情", { exact: true })).toHaveCount(1);
    await expect(result.getByLabel("失败阶段", { exact: true })).toHaveText("阶段：未确认");
    await capture(page, info, `S5-04-failure-${theme}`);

    await summary.click();
    await expect(result).toHaveClass(/\bselected\b/u);
    await expect(page.getByRole("dialog", { name: "本次运行诊断", exact: true })).toHaveCount(0);
    await result.getByRole("button", { name: "删除 图片结果 节点", exact: true }).click();
    await expect(result).toHaveCount(0);
    await summary.click();
    const diagnostic = page.getByRole("dialog", { name: "本次运行诊断", exact: true });
    await expect(diagnostic).toBeVisible();
    await diagnostic.getByText("查看完整错误详情", { exact: true }).click();
    await expect(diagnostic).toContainText(f.snapshot.run.id);
    await expect(diagnostic.locator("pre")).toContainText("离线演示：任务返回错误，请查看详情。");
    await expect(diagnostic.getByLabel("失败阶段", { exact: true })).toHaveText("阶段：未确认");
    await capture(page, info, `S5-04b-failure-without-result-${theme}`);
    await diagnostic.getByRole("button", { name: "关闭运行诊断", exact: true }).click();
    await expect(diagnostic).toHaveCount(0);
    await expect(source.locator(".canvas-prompt-content")).toContainText(prompt);
    expect(f.submitted).toHaveLength(0);
    await editorHandle!.dispose();
    f.clean();
  });
}
