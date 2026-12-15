import { expect, test } from "@playwright/test";
import { atlas, graphiteFixture, LABELS } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 } });

for (const theme of ["dark", "light"] as const) {
  test(`停靠主按钮运行图标和减少动态偏好 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 2, running: true, reducedMotion: "no-preference" });
    await f.open();
    const primary = f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true });
    await expect(primary).toHaveAttribute("aria-busy", "true");
    await expect(primary).toBeDisabled();
    await expect(primary).toContainText("生成中");
    await expect(primary.locator(".lucide-play")).toHaveCount(0);
    const indicator = primary.locator(".lucide-loader-circle");
    await expect(indicator).toBeVisible();
    await expect(indicator).not.toHaveCSS("animation-name", "none");
    await expect(f.panel().getByRole("button", { name: `为 ${LABELS.image} 另建独立任务`, exact: true })).toBeEnabled();
    await atlas(page, info, "S3", `09b-运行中主按钮-${theme}`);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(indicator).toHaveCSS("animation-name", "none");
    await expect(primary).toHaveAttribute("aria-busy", "true");
    await f.finishRun();
    await expect(primary).toBeEnabled();
    await expect(primary.locator(".lucide-loader-circle")).toHaveCount(0);
    await expect(primary.locator(".lucide-play")).toBeVisible();
    await expect(primary).toContainText("再生成一张");
    expect(f.submitted).toHaveLength(0);
    f.clean();
  });
}
