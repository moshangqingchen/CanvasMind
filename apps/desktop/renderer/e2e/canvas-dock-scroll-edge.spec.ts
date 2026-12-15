import { expect, test } from "@playwright/test";
import { atlas, graphiteFixture, LABELS } from "./helpers/graphite-fixture";
import { openParameterAdvanced } from "./helpers/parameter-controls";

test.use({ viewport: { width: 1600, height: 1000 } });

for (const theme of ["dark", "light"] as const) {
  test(`参数滚动边缘按溢出渐隐，到底与键盘焦点可读 ${theme}`, async ({ page }, info) => {
    const f = await graphiteFixture(page, { theme, count: 3 });
    await f.open();
    const panel = f.panel(), body = panel.locator(".node-config-popover-body");
    const region = panel.locator(".node-config-scroll-region");
    const originalBody = await body.elementHandle();
    expect(originalBody).not.toBeNull();
    const expectedOverflow = await body.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop > 1);
    await expect(region).toHaveAttribute("data-more-below", String(expectedOverflow));
    await atlas(page, info, "S3", `03-图片节点停靠面板-${theme}`);

    await openParameterAdvanced(panel);
    await body.evaluate(element => { element.scrollTop = 0; });
    await expect(region).toHaveAttribute("data-more-below", "true");
    expect(await region.evaluate(element => getComputedStyle(element, "::after").pointerEvents)).toBe("none");
    await body.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await expect(region).toHaveAttribute("data-more-below", "false");
    expect(await region.evaluate(element => getComputedStyle(element, "::after").content)).toBe("none");
    // Padding lives inside the real scrolling content, so the final control is
    // readable above the task status and footer.
    expect(await body.evaluate(element => {
      const content = element.querySelector(".node-config-scroll-content")!.getBoundingClientRect();
      return element.getBoundingClientRect().bottom - content.bottom;
    })).toBeGreaterThanOrEqual(31);
    await atlas(page, info, "S3", `03b-图片参数滚到底-${theme}`);

    const width = panel.getByLabel("图片宽度", { exact: true });
    await width.focus();
    await width.press("Tab");
    const focused = await body.evaluate(element => {
      const target = document.activeElement;
      if (!(target instanceof HTMLElement) || !element.contains(target)) return null;
      const viewport = element.getBoundingClientRect(), field = target.getBoundingClientRect();
      return { top: field.top - viewport.top, bottom: viewport.bottom - field.bottom };
    });
    expect(focused).not.toBeNull();
    expect(focused!.top).toBeGreaterThanOrEqual(7);
    expect(focused!.bottom).toBeGreaterThanOrEqual(31);
    await atlas(page, info, "S3", `03c-图片参数键盘焦点-${theme}`);

    const top = await body.evaluate(element => element.scrollTop);
    await f.open("second");
    await page.getByRole("tab", { name: LABELS.image, exact: true }).click();
    expect(await body.evaluate((element, previous) => element === previous, originalBody!)).toBe(true);
    expect(await body.evaluate(element => element.scrollTop)).toBe(top);
    await originalBody!.dispose();
    expect(f.submitted).toHaveLength(0);
    f.clean();
  });
}
