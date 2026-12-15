import { test, expect, type TestInfo } from "@playwright/test";
import { join } from "node:path";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";
import { startActionRecording } from "./helpers/action-recording";

test.use({ viewport: { width: 1600, height: 1000 }, video: "off", trace: "off" });
const directory = (info: TestInfo) => process.env.LIUGUANG_ATLAS_DIR ?? info.outputPath("liuguang-atlas");
for (const theme of ["dark", "light"] as const) test(`拖节点到模拟结果 ${theme}`, async ({ page }, info) => {
  test.setTimeout(180_000);
  const f = await graphiteFixture(page, { theme, count: 2, reducedMotion: "no-preference", simulateRun: true }); await f.open();
  await page.bringToFront();
  await page.locator('.react-flow__node[data-id="input"] img').first().evaluate(image => (image as HTMLImageElement).decode());
  await expect(f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true })).toBeEnabled();
  const head = (await page.locator('.react-flow__node[data-id="image"] .node-head').boundingBox())!;
  const recording = await startActionRecording(page, info.outputPath(`recording-source-${theme}`));
  try {
    await recording.waitUntil(350);
    recording.mark("drag-start");
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2); await page.mouse.down();
    for (let step = 1; step <= 30; step++) {
      await page.mouse.move(head.x + head.width / 2 + step, head.y + head.height / 2 + 25 * step / 30);
      await page.waitForTimeout(35);
    }
    await page.mouse.up(); recording.mark("drag-end");
    await f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }).click();
    await expect.poll(() => f.submitted.length).toBe(1); recording.mark("offline-run-submitted");
    await page.waitForTimeout(3200);
    await expect(page.locator('[data-dynamic-island]'), 'The active task clock advances from its real start time').toContainText(/0:0[1-9]/u, { timeout: 1500 });
    await f.finishRun(); recording.mark("offline-result-released");
    const result = page.locator(".generated-result-node img").first();
    await expect(result).toBeVisible(); await result.evaluate(image => (image as HTMLImageElement).decode());
    recording.mark("result-visible-and-decoded");
    expect(recording.elapsed(), "Result must actually appear before the final second; never speed up or cut an incomplete action").toBeLessThan(9000);
    await recording.waitUntil(10_000);
    f.clean();
  } finally {
    await recording.stop();
  }
  await recording.exportWebm(join(directory(info), `28-拖动运行结果-${theme}.webm`));
});
