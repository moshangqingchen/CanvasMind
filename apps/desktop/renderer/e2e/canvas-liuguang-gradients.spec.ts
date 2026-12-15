import { expect, test } from "@playwright/test";

test("缓存局部渐变在视口与边原点变化后仍与逐帧创建逐像素一致", async ({ page }, info) => {
  // No application or external resource is needed for this browser Canvas contract.
  await page.route("**/*", route => route.abort());
  const rows = await page.evaluate(() => {
    type View = [number, number, number, number, number];
    const views: View[] = [[0, 0, 1, 0, 0], [40, 30, .19, 120, 100], [30, 12, 1.2, 50, 20], [5, 60, .7, 140, 30]];
    const colors = [["rgba(174,159,255,.38)", "rgba(110,231,249,.6)"], ["rgba(232,110,114,.9)", "rgba(95,224,180,.9)"]];
    const results = [];
    for (const from of views) for (const to of views) for (const stops of colors) {
      const a = document.createElement("canvas"), b = document.createElement("canvas");
      a.width = b.width = 640; a.height = b.height = 480;
      const cached = a.getContext("2d")!, reference = b.getContext("2d")!;
      const transform = (ctx: CanvasRenderingContext2D, [x, y, zoom, edgeX, edgeY]: View) =>
        ctx.setTransform(zoom, 0, 0, zoom, x + edgeX * zoom, y + edgeY * zoom);
      const makeGradient = (ctx: CanvasRenderingContext2D) => {
        const gradient = ctx.createLinearGradient(0, 0, 200, 100);
        gradient.addColorStop(0, stops[0]!); gradient.addColorStop(1, stops[1]!); return gradient;
      };
      transform(cached, from); const retained = makeGradient(cached);
      const draw = (ctx: CanvasRenderingContext2D, gradient: CanvasGradient) => {
        ctx.strokeStyle = gradient; ctx.lineWidth = 3 / to[2]; ctx.lineCap = "round";
        ctx.stroke(new Path2D("M 0,0 C 100,0 100,100 200,100"));
      };
      transform(cached, to); draw(cached, retained);
      transform(reference, to); draw(reference, makeGradient(reference));
      const actual = cached.getImageData(0, 0, 640, 480).data;
      const expected = reference.getImageData(0, 0, 640, 480).data;
      let differentChannels = 0, maximumDelta = 0, paintedPixels = 0;
      for (let index = 0; index < actual.length; index++) {
        const delta = Math.abs(actual[index]! - expected[index]!);
        if (delta) differentChannels++;
        maximumDelta = Math.max(maximumDelta, delta);
        if (index % 4 === 3 && expected[index]) paintedPixels++;
      }
      results.push({ from, to, colors: stops, differentChannels, maximumDelta, paintedPixels });
    }
    return results;
  });
  await info.attach("gradient-coordinate-pixel-contract", { body: JSON.stringify(rows, null, 2), contentType: "application/json" });
  expect(rows).toHaveLength(32);
  for (const row of rows) {
    expect(row.paintedPixels, JSON.stringify(row)).toBeGreaterThan(0);
    expect(row.differentChannels, JSON.stringify(row)).toBe(0);
    expect(row.maximumDelta, JSON.stringify(row)).toBe(0);
  }
});
