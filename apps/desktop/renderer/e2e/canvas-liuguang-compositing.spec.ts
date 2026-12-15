import { test, expect } from "@playwright/test";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 }, trace: "off", video: "off" });

test("密集画布的透明反馈不保留阴影绘制范围", async ({ page }) => {
  const f = await graphiteFixture(page, { count: 4, reducedMotion: "no-preference", configureGraph(graph) {
    const template = structuredClone(graph.nodes.find(node => node.id === "image")!);
    graph.nodes = Array.from({ length: 200 }, (_, index) => ({ ...structuredClone(template), id: `flash-${index}`,
      position: { x: index % 20 * 360, y: Math.floor(index / 20) * 300 } }));
    graph.edges = []; graph.viewport = { x: 110, y: 100, zoom: .19 };
  } });
  const flashes = page.locator(".react-flow__node .node-complete-flash");
  await expect(flashes).toHaveCount(200);
  expect(await flashes.evaluateAll(elements => elements.every(element => {
    const style = getComputedStyle(element);
    return style.opacity === "0" && style.boxShadow === "none" && !element.hasAttribute("data-feedback-active");
  }))).toBe(true);
  await expect(page.getByTestId("canvas-liuguang-effects")).toHaveCount(1);
  f.clean();
});

test("真实完成闪光保留原阴影，结束与关闭动效释放绘制范围后仍可重新反馈", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const f = await graphiteFixture(page, { count: 2, reducedMotion: "no-preference", simulateRun: true });
    await f.open();
    const flash = page.locator('.react-flow__node[data-id="image"] .node-complete-flash');
    const run = f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true });
    await run.click(); await expect.poll(() => f.submitted.length).toBe(1); await f.finishRun();
    await expect(flash).toHaveAttribute("data-feedback-active", "true");
    expect(await flash.evaluate(element => getComputedStyle(element).boxShadow)).toContain("20px");
    await expect(flash).not.toHaveAttribute("data-feedback-active", "true");
    expect(await flash.evaluate(element => getComputedStyle(element).boxShadow)).toBe("none");

    await run.click(); await expect.poll(() => f.submitted.length).toBe(2); await f.finishRun("failed");
    await expect(flash).toHaveAttribute("data-feedback-active", "true");
    expect(await flash.evaluate(element => getComputedStyle(element).boxShadow)).toContain("10px");
    const motion = page.getByRole("button", { name: "画布动效", exact: true });
    await motion.click(); await expect(motion).toHaveAttribute("aria-pressed", "false");
    await expect(flash).not.toHaveAttribute("data-feedback-active", "true");
    expect(await flash.evaluate(element => getComputedStyle(element).boxShadow)).toBe("none");
    await motion.click(); await expect(motion).toHaveAttribute("aria-pressed", "true");
    await expect(flash).not.toHaveAttribute("data-feedback-active", "true");

    await run.click(); await expect.poll(() => f.submitted.length).toBe(3); await f.finishRun();
    await expect(flash).toHaveAttribute("data-feedback-active", "true");
    await expect(flash).not.toHaveAttribute("data-feedback-active", "true");
    expect(await flash.evaluate(element => getComputedStyle(element).boxShadow)).toBe("none");
    f.clean();
  } finally {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {}); await cdp.detach();
  }
});
