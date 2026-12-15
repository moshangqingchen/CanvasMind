/** Offline production interaction measurements; invalid probes cannot pass a gate. */
import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { freemem } from "node:os";
import { graphiteFixture, imageModel, LABELS } from "./helpers/graphite-fixture";
import { installS6Probe, measureS6, type ReadyContract } from "./helpers/s6-probe";

const rounds = Number(process.env.S6_CONTEXTS ?? 20);
const assetMode = process.env.S6_ASSETS ?? "initial-page";
const traceDiagnostic = process.env.S6_TRACE === "1";
const commitDiagnostic = process.env.S6_COMMIT_DIAGNOSTIC === "1";
if (traceDiagnostic && process.env.S6_DIAGNOSTIC !== "1") throw new Error("S6_TRACE is diagnostic only; traced samples cannot be acceptance results");
if (commitDiagnostic && process.env.S6_DIAGNOSTIC !== "1") throw new Error("S6_COMMIT_DIAGNOSTIC is diagnostic only");
if (!Number.isInteger(rounds) || rounds < 1) throw new Error("S6_CONTEXTS must be a positive integer");
if (rounds !== 20 && process.env.S6_DIAGNOSTIC !== "1") throw new Error("Acceptance requires 20 contexts × first + 2 repeats = 60 samples per action");
if (!["initial-page", "fully-loaded"].includes(assetMode)) throw new Error("S6_ASSETS must be initial-page or fully-loaded");
const panelSelector = '#canvas-parameters-image[data-config-active="true"]';
const priceSelector = '[aria-label="当前型号单价"]';
const primary = "graphite-primary", alternate = "graphite-secondary";
const parameters = { size: "2048x2048", quality: "max", n: 1 };
const contract = (kind: ReadyContract["kind"], connectionId = primary, n = 1): ReadyContract => {
  // Explicit connection selection restores that line's saved parameters, or
  // its application defaults on first use; it does not copy the source line.
  const chosenParameters = connectionId === alternate
    ? { size: "auto", quality: "max", n, output_format: "png", size_tier: "4K" }
    : { ...parameters, n };
  return {
  kind, nodeId: "image", identity: { connectionId, model: imageModel.id, parameters: chosenParameters },
  surface: panelSelector, routeId: connectionId, price: priceSelector,
  priceAmount: connectionId === primary ? "0.125" : "0.18",
  totalPriceAmount: String((connectionId === primary ? .125 : .18) * n),
  quoteParameters: { ...chosenParameters, has_reference_image: true },
  controls: kind === "parameters" || kind === "route-switch" ? [".node-model-select-trigger", '[aria-label="数量"]'] : [],
  domValues: [{ selector: '[aria-label="数量"]', expected: String(n), kind: "value" },
    { selector: '[aria-label="质量"]', expected: "max", kind: "data-value" },
    { selector: '[aria-label="自动与输出分辨率快捷档位"] [aria-pressed=true]', expected: connectionId === alternate ? "4K" : "2K", kind: "data-value" },
    { selector: '[aria-label="画面比例"]', expected: connectionId === alternate ? "自动" : "1:1", kind: "text" }],
  modelMenu: ".node-model-select-options:popover-open",
  routeMenu: `[role=dialog][aria-label="${LABELS.image} 候选线路"]:popover-open`, expectedMenuModelId: imageModel.id,
};
};

async function readOwner(page: Page) {
  return page.evaluate(() => {
    const data = (window as unknown as { __s6: { ownerData(id: string): Record<string, unknown> } }).__s6.ownerData("image");
    return { connectionId: data.connectionId, model: data.model, parameters: data.parameters,
      loadedAssets: Array.isArray(data.assets) ? data.assets.length : null };
  });
}
async function settleFinite(page: Page) {
  await page.waitForFunction(() => !document.getAnimations().some(animation =>
    Number.isFinite(Number(animation.effect?.getComputedTiming().iterations)) && (animation.playState === "running" || animation.pending)));
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

test("S6 real-directory-scale interactions and unrelated node commits", async ({ browser, baseURL }, info) => {
  const directory = process.env.S6_PERFORMANCE_DIR ?? info.outputPath(`s6-${assetMode}`);
  await mkdir(directory, { recursive: true });
  const rows: Array<Record<string, unknown>> = [], canaries: Array<Record<string, unknown>> = [];
  const apiEvents: Array<Record<string, unknown>> = [];
  const errors: string[] = [], manifests: unknown[] = [];
  const persist = async () => writeFile(join(directory, "interaction-partial.json"), JSON.stringify({
    phase: "collecting", assetMode, rounds, rows, canaries, manifests, errors, apiEvents,
    latencyDefinition: "trusted pointerdown -> correct committed identity + matching DOM parameters/quote -> next confirmed content frame",
    fullyExpandedDefinition: "same surface, finite animations ended, bounding box stable over two frames; decorative infinite effects excluded",
  }, null, 2), "utf8");
  for (let round = 0; round < rounds; round++) {
    const context = await browser.newContext({ baseURL, viewport: { width: 1600, height: 1000 }, reducedMotion: "no-preference",
      extraHTTPHeaders: { "x-supercanvas-desktop-token": "supercanvas-isolated-e2e-session" } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    let tracing = false;
    await installS6Probe(page, commitDiagnostic);
    if (commitDiagnostic) page.on("requestfinished", request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/")) apiEvents.push({ round, path: url.pathname, query: url.search,
        method: request.method(), ...request.timing() });
    });
    try {
      // Activate only this isolated CDP target. Never focus a native window.
      await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
      const f = await graphiteFixture(page, { count: 3, largeDirectory: true, complexDirectory: true, assetCount: 655, reducedMotion: "no-preference" });
      await expect.poll(() => page.evaluate(() => document.hasFocus() && !document.hidden)).toBe(true);
      manifests.push({ round, ...f.fixtureManifest, assetPageReads: f.assetPageReads });
      expect(f.fixtureManifest).toMatchObject({ connections: 149, models: 1279, assets: 655, nodeCount: 3 });
      const ids = await page.evaluate(() => (window as unknown as { __s6: { bind(): string[] } }).__s6.bind());
      expect(ids.sort()).toEqual(["image", "input", "second"]);
      await expect.poll(async () => (await readOwner(page)).loadedAssets).toBe(80);
      expect(f.assetPageReads.find(row => !row.ids)).toMatchObject({ cursor: null, limit: 80, returned: 80, total: 655 });
      // Settle the baseline reference preview without opening any parameter
      // surface. A later image-load callback must not masquerade as a commit
      // caused by the first interaction or accidentally warm that interaction.
      await expect.poll(() => page.locator('.react-flow__node[data-id="input"] img').evaluateAll(images =>
        images.length > 0 && images.every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true);
      if (assetMode === "fully-loaded") {
        // Exercise the application's actual paging UI; do not inject an
        // over-sized first response or mutate the renderer store.
        await page.getByRole("button", { name: "打开节点与素材库", exact: true }).click();
        for (let count = 80; count < 655; count += 80) {
          await page.getByRole("button", { name: "加载更多素材", exact: true }).click();
          await expect.poll(async () => (await readOwner(page)).loadedAssets).toBe(Math.min(655, count + 80));
        }
        await page.getByRole("button", { name: "关闭节点库", exact: true }).click();
      }
      await settleFinite(page);
      if (traceDiagnostic) {
        await cdp.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing,v8,disabled-by-default-v8.cpu_profiler", transferMode: "ReturnAsStream" });
        tracing = true;
      }
      const panel = f.panel("image");
      const close = () => page.getByRole("button", { name: `关闭 ${LABELS.image} 参数`, exact: true }).click();
      const routeTrigger = () => panel.getByRole("button", { name: `${LABELS.image} 线路`, exact: true });
      const rowChoice = (id: string) => page.locator(`[data-route-id="${id}"] button[data-route-choice]`);
      const take = async (action: ReadyContract["kind"], repeat: number, trigger: ReturnType<Page["locator"]>, expected = contract(action)) => {
        const row: Record<string, unknown> = { round, repeat, cache: repeat === 0 ? "document-first" : "same-document-reopened",
          action, assetMode, memoryBefore: freemem(), status: "attempted" };
        rows.push(row);
        try {
          const result = await measureS6(page, trigger, expected);
          Object.assign(row, result, { observedAssets: (await readOwner(page)).loadedAssets, memoryAfter: freemem(), status: "observed" });
          if (result.invalid) throw new Error(result.invalid);
        } catch (error) {
          row.invalid = error instanceof Error ? error.message : String(error);
          throw error;
        } finally { await persist(); }
      };
      for (let repeat = 0; repeat < 3; repeat++) {
        await take("parameters", repeat, page.getByRole("button", { name: `打开 ${LABELS.image} 模型与参数`, exact: true }));
        await take("model-menu", repeat, panel.locator(".node-model-select-trigger"));
        await page.keyboard.press("Escape");
        await settleFinite(page);
        await take("route-menu", repeat, routeTrigger());
        await take("route-switch", repeat, rowChoice(alternate), contract("route-switch", alternate));
        // Restore the same primary model/group outside the measured interval,
        // so warm menu samples do not silently use the one-row alternate menu.
        await routeTrigger().click(); await rowChoice(primary).click();
        await expect.poll(async () => (await readOwner(page)).connectionId).toBe(primary);
        await close(); await settleFinite(page);
      }
      // Positive canary occurs AFTER the cold and warm samples. Opening a panel
      // for this check beforehand would incorrectly warm the cold measurement.
      await f.open(); await settleFinite(page);
      const canary = await measureS6(page, panel.getByRole("button", { name: "增加数量", exact: true }), contract("parameters", primary, 2));
      const validProbe = !canary.invalid && (canary.nodeCommits.image ?? 0) > 0 && (canary.workflowCommits.image ?? 0) > 0;
      canaries.push({ round, validProbe, ...canary });
      if (!validProbe) errors.push(`Round ${round}: React target-node commit canary failed; zero unrelated counts are invalid`);
      expect(f.submitted).toHaveLength(0); f.clean();
    } catch (error) {
      errors.push(`Round ${round}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await persist();
      if (tracing) {
        const completed = new Promise<{ stream?: string }>(resolve => cdp.once("Tracing.tracingComplete", resolve));
        await cdp.send("Tracing.end");
        const { stream } = await completed;
        if (stream) {
          const chunks: Buffer[] = [];
          for (;;) {
            const chunk = await cdp.send("IO.read", { handle: stream });
            chunks.push(Buffer.from(chunk.data, chunk.base64Encoded ? "base64" : "utf8"));
            if (chunk.eof) break;
          }
          await cdp.send("IO.close", { handle: stream });
          await writeFile(join(directory, `diagnostic-${round}.trace.json`), Buffer.concat(chunks));
        }
      }
      await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {});
      await cdp.detach().catch(() => {}); await context.close();
    }
  }
  // A failed/missing positive canary invalidates every zero-commit observation
  // from that context; those rows remain in the report, never in valid samples.
  const validatedRounds = new Set(canaries.filter(row => row.validProbe === true).map(row => row.round));
  for (const row of rows) row.probeValidated = validatedRounds.has(row.round);
  const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.floor(values.length * p)] ?? null;
  const summaries = ["parameters", "model-menu", "route-menu", "route-switch"].flatMap(action =>
    ["all", "document-first", "same-document-reopened"].map(cache => {
      const selected = rows.filter(row => row.action === action && (cache === "all" || row.cache === cache));
      const valid = selected.filter(row => row.probeValidated === true && !row.invalid && typeof row.firstFrameMs === "number");
      const expected = rounds * (cache === "all" ? 3 : cache === "document-first" ? 1 : 2);
      return { action, cache, expected, attempted: selected.length, valid: valid.length,
        p95Ms: percentile(valid.map(row => row.firstFrameMs as number), .95),
        fullyExpandedP95Ms: percentile(valid.map(row => row.fullyExpandedMs as number), .95),
        unrelatedCommits: valid.reduce((sum, row) => sum + Object.entries(row.nodeCommits as Record<string, number>)
          .filter(([id]) => id !== "image").reduce((count, [, value]) => count + value, 0), 0) };
    }));
  const report = { diagnosticOnly: process.env.S6_DIAGNOSTIC === "1", traceDiagnostic, commitDiagnostic, assetMode, rounds, summaries, rows, canaries, manifests, errors, apiEvents,
    browser: browser.version(), processCold: false, httpOrV8CacheCold: false,
    focusMode: "CDP focus emulation on each isolated target; native windows are never focused",
    cacheMeaning: "new browser context/document resets application state; browser process/server/OS caches are not cold",
    acceptanceEligible: process.env.S6_DIAGNOSTIC !== "1" && rounds === 20 && errors.length === 0 && canaries.length === rounds &&
      canaries.every(row => row.validProbe === true) && summaries.every(row => row.valid === row.expected),
    gateResults: summaries.map(row => ({ action: row.action, cache: row.cache,
      passed: row.valid === row.expected && row.attempted === row.expected && row.p95Ms !== null && row.p95Ms <= 100 && row.unrelatedCommits === 0 })) };
  await writeFile(join(directory, "interaction-final.json"), JSON.stringify(report, null, 2), "utf8");
  expect(errors).toEqual([]);
  if (process.env.S6_DIAGNOSTIC === "1") return; // Explicitly non-acceptance; only verifies the probe/selectors/canary.
  for (const row of summaries) {
    // Independent cold20 / warm40 / all60 gates: fast warm observations must
    // never hide the document-first tail or nonzero unrelated commits.
    expect.soft(row.attempted, `${row.action}/${row.cache} attempts`).toBe(row.expected);
    expect.soft(row.valid, `${row.action}/${row.cache} valid samples`).toBe(row.expected);
    expect.soft(row.p95Ms, `${row.action}/${row.cache} nonempty latency`).not.toBeNull();
    if (row.p95Ms !== null) expect.soft(row.p95Ms, `${row.action}/${row.cache} content frame P95`).toBeLessThanOrEqual(100);
    expect.soft(row.unrelatedCommits, `${row.action}/${row.cache} unrelated node commits`).toBe(0);
  }
});
