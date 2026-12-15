import { expect, test, type Page } from "@playwright/test";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 } });

type Fixture = Awaited<ReturnType<typeof graphiteFixture>>;
const resultCard = (page: Page) => page.locator('.react-flow__node[data-id="result"]');

function stampRun(fixture: Fixture) {
  const snapshot = fixture.snapshot;
  const now = new Date(Math.max(Date.now(), Date.parse(snapshot.run.updatedAt ?? snapshot.run.createdAt) + 1)).toISOString();
  snapshot.run.updatedAt = now;
  for (const node of snapshot.nodes) node.updatedAt = now;
}

async function publish(page: Page, fixture: Fixture) {
  stampRun(fixture);
  await page.evaluate(() => {
    const streams = (window as Window & { __graphiteOfflineStreams?: Array<{ onmessage: (() => void) | null }> }).__graphiteOfflineStreams ?? [];
    for (const stream of [...streams]) stream.onmessage?.();
    window.dispatchEvent(new Event("canvas-reconcile-tasks"));
  });
}

async function fixture(page: Page, queued = false) {
  return graphiteFixture(page, { count: 2, running: true, initialRunStatus: queued ? "queued" : "running", reducedMotion: "no-preference",
    configureGraph(graph) {
      const result = graph.nodes.find(node => node.id === "result")!;
      result.position = { x: 805, y: 150 };
      result.style = { width: 420, height: 480 };
    } });
}

test("结果抽取：排队、运行、取消始终作用于原任务，不重新生成", async ({ page }) => {
  const f = await fixture(page, true);
  const requests: string[] = [];
  await page.route("**/api/runs/**", async route => {
    const method = route.request().method();
    if (method === "GET") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    requests.push(`${method} ${path}`);
    if (method !== "DELETE" || path !== `/api/runs/${f.snapshot.run.id}`) return route.abort();
    f.snapshot.run.status = "cancelled";
    for (const node of f.snapshot.nodes) node.status = "cancelled";
    stampRun(f);
    return route.fulfill({ json: f.snapshot });
  });
  const card = resultCard(page);
  await expect(card.locator(".generated-result-state.pending")).toContainText(/排队|等待/u);
  await f.setRunStatus("running");
  await expect(card.locator(".generated-result-state.pending")).toContainText(/生成|执行/u);
  await card.getByRole("button", { name: "取消任务", exact: true }).click();
  await expect(card).toContainText("生成已取消");
  expect(requests).toEqual([`DELETE /api/runs/${f.snapshot.run.id}`]);
  expect(f.submitted).toEqual([]);
  f.clean();
});

test("结果抽取：只取回已有原任务，保留失败证据，重开不重复显现", async ({ page }) => {
  const f = await fixture(page);
  const snapshot = f.snapshot;
  snapshot.run.status = "needs_attention";
  snapshot.run.canResume = false;
  snapshot.run.canRecoverOutputs = true;
  const node = snapshot.nodes[0]!;
  node.status = "needs_attention";
  node.recoveryAction = "resume_archive";
  node.taskEvidence = { taskId: "original-completed-task", status: "succeeded" };
  node.errorJson = { message: "原任务已完成，但保存失败", code: "artifact_archive_failed", phase: "archive",
    failureCategory: "local_storage", charge: { status: "unknown", source: "unconfirmed" } };
  const originalError = structuredClone(node.errorJson);
  const requests: string[] = [];
  await page.route("**/api/runs/**", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path !== `/api/runs/${snapshot.run.id}/recover-outputs`) return route.abort();
    node.outputAssetIds = [f.resultAsset.id];
    node.recoveryAction = undefined;
    snapshot.run.canRecoverOutputs = false;
    stampRun(f);
    return route.fulfill({ json: snapshot });
  });
  await publish(page, f);
  const card = resultCard(page);
  await expect(card).toContainText("生成成功，结果待取回");
  await expect(card.getByLabel("失败阶段", { exact: true })).toHaveText("阶段：结果下载与保存");
  await expect(card.getByRole("button", { name: /再次运行/u })).toHaveCount(0);
  await card.getByRole("button", { name: "取回 图片结果 的现有任务", exact: true }).click();
  await expect(card).toContainText("已取回 · 生成成功");
  await expect.poll(() => card.locator("img").first().evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(card.locator(".node-card")).toHaveAttribute("data-generated-status", "needs_attention");
  expect(node.errorJson).toEqual(originalError);
  expect(node.taskEvidence).toEqual({ taskId: "original-completed-task", status: "succeeded" });
  const overlay = page.getByTestId("canvas-liuguang-effects");
  const bursts = () => overlay.evaluate(element => (element as HTMLCanvasElement & { getLiuguangMetrics(): { successBursts: number } }).getLiuguangMetrics().successBursts);
  await expect.poll(bursts).toBe(1);
  await publish(page, f);
  expect(await bursts()).toBe(1);
  await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
  await page.reload();
  await expect(resultCard(page).locator("img").first()).toBeVisible();
  expect(await bursts()).toBe(0);
  expect(requests).toEqual([`/api/runs/${snapshot.run.id}/recover-outputs`]);
  expect(f.submitted).toEqual([]);
  f.clean();
});

test("未知失败：四个显示出口隐藏内部栈，复制诊断仍保留原始证据", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => {
      (window as Window & { __copiedResultDiagnostic?: string }).__copiedResultDiagnostic = text;
    } } });
  });
  const f = await fixture(page);
  const raw = { message: "E_CUSTOM_42\n    at internalSave (D:/private/archive.ts:34:8)",
    providerMessage: "E_CUSTOM_42\n    at internalSave (D:/private/archive.ts:34:8)",
    phase: "poll" as const, stack: "PRIVATE_STACK_COPY_ONLY" };
  f.snapshot.run.status = "failed";
  const node = f.snapshot.nodes[0]!;
  node.status = "failed"; node.errorJson = raw;
  node.taskEvidence = { taskId: "accepted-original-task", status: "failed" };
  await publish(page, f);
  const card = resultCard(page);
  await expect(card.locator(".result-error-summary")).toContainText("E_CUSTOM_42");
  await card.getByText("查看完整错误详情", { exact: true }).click();
  await expect(card.getByLabel("失败诊断", { exact: true })).toContainText("扣费待确认");
  expect(await card.textContent()).not.toMatch(/internalSave|private\/archive|PRIVATE_STACK_COPY_ONLY/u);
  await card.getByRole("button", { name: "复制错误详情", exact: true }).click();
  const copied = await page.evaluate(() => (window as Window & { __copiedResultDiagnostic?: string }).__copiedResultDiagnostic);
  expect(JSON.parse(copied!).error).toEqual(raw);
  await card.getByText("来源与任务", { exact: true }).click();
  await card.getByRole("button", { name: "查看 图片结果 来源", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "结果来源与参数", exact: true });
  const errorRecord = dialog.locator("details").filter({ has: page.getByText("完整错误记录", { exact: true }) });
  await errorRecord.locator("summary").click();
  await expect(errorRecord.locator("pre")).toContainText("E_CUSTOM_42");
  expect(await dialog.textContent()).not.toMatch(/internalSave|private\/archive|PRIVATE_STACK_COPY_ONLY/u);
  await expect(dialog).toContainText("扣费待确认");
  expect(node.errorJson).toEqual(raw);
  expect(f.submitted).toEqual([]);
  f.clean();
});

test("新结果到达后参数与拖动撤销重做保留原图且不重播显现，重开计数归零", async ({ page }) => {
  const f = await graphiteFixture(page, { count: 2, simulateRun: true, reducedMotion: "no-preference" });
  await f.open();
  await f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }).click();
  await expect.poll(() => f.submitted.length).toBe(1);
  await f.finishRun();
  const produced = page.locator(".react-flow__node").filter({ has: page.locator('[data-generated-result="true"]') });
  await expect(produced).toHaveCount(1);
  await expect.poll(() => produced.locator("img").first().evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const resultId = (await produced.getAttribute("data-id"))!;
  const result = page.locator(`.react-flow__node[data-id="${resultId}"]`);
  const overlay = page.getByTestId("canvas-liuguang-effects");
  const bursts = () => overlay.evaluate(element => (element as HTMLCanvasElement & { getLiuguangMetrics(): { successBursts: number } }).getLiuguangMetrics().successBursts);
  await expect.poll(bursts).toBe(1);
  const savedFact = () => {
    const data = f.canvas.graph.nodes.find(node => node.id === resultId)?.data;
    return { assetId: data?.assetId, status: data?.generatedStatus, runId: data?.generatedFromRunId };
  };
  const originalFact = { assetId: f.resultAsset.id, status: "succeeded", runId: f.snapshot.run.id };
  await expect.poll(savedFact).toEqual(originalFact);
  const protectedSavesStart = f.saves.length;
  // Observe rendered facts only. This does not write the app store or replay an event.
  await page.evaluate(id => {
    const observed = window as Window & { __resultHistoryRegressions?: string[]; __resultHistoryObserver?: MutationObserver };
    observed.__resultHistoryRegressions = [];
    observed.__resultHistoryObserver = new MutationObserver(() => {
      const card = document.querySelector(`.react-flow__node[data-id="${id}"] [data-generated-result="true"]`);
      const status = card?.getAttribute("data-generated-status");
      if (status !== "succeeded") observed.__resultHistoryRegressions!.push(status ?? "missing");
    });
    observed.__resultHistoryObserver.observe(document.querySelector(".react-flow__viewport")!, {
      subtree: true, childList: true, attributes: true, attributeFilter: ["data-generated-status"],
    });
  }, resultId);
  const expectResult = async () => {
    await expect.poll(savedFact).toEqual(originalFact);
    await expect(result.locator('[data-generated-result="true"]')).toHaveAttribute("data-generated-status", "succeeded");
    await expect(result.locator("img").first()).toHaveAttribute("src", new RegExp(`/api/assets/${f.resultAsset.id}/`));
    await expect(page.getByRole("button", { name: "画布自动保存状态", exact: true })).toContainText("已保存");
    expect(await bursts()).toBe(1);
  };
  const actions = page.locator('[data-canvas-island="actions"]');
  const undo = actions.getByRole("button", { name: "撤销", exact: true });
  const redo = actions.getByRole("button", { name: "重做", exact: true });

  const count = f.panel().getByRole("spinbutton", { name: "数量", exact: true });
  await expect(count).toHaveValue("1");
  await count.fill("2");
  await count.press("Enter");
  await page.getByRole("button", { name: `关闭 ${LABELS.image} 参数`, exact: true }).click();
  await expect.poll(() => f.data().parameters?.n).toBe(2);
  await expectResult();
  await undo.click();
  await expect.poll(() => f.data().parameters?.n).toBe(1);
  await expectResult();
  await redo.click();
  await expect.poll(() => f.data().parameters?.n).toBe(2);
  await expectResult();

  const source = () => f.canvas.graph.nodes.find(node => node.id === "image")!;
  const originalPosition = { ...source().position };
  const header = page.locator('.react-flow__node[data-id="image"] .node-head');
  const origin = await header.evaluate(element => {
    const bounds = element.getBoundingClientRect(), y = bounds.y + bounds.height / 2;
    for (let x = bounds.x + 12; x < bounds.right - 12; x += 5) {
      const hit = document.elementFromPoint(x, y);
      if (hit && element.contains(hit) && !hit.closest(".nodrag, button, input, textarea, select, a")) return { x, y };
    }
    return null;
  });
  expect(origin, "Drag must hit a visible draggable header surface").not.toBeNull();
  if (!origin) throw new Error("No draggable header point in fixture");
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + 10, origin.y);
  await page.mouse.move(origin.x + 100, origin.y + 60, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => source().position).not.toEqual(originalPosition);
  const movedPosition = { ...source().position };
  await expectResult();
  await undo.click();
  await expect.poll(() => source().position).toEqual(originalPosition);
  await expectResult();
  await redo.click();
  await expect.poll(() => source().position).toEqual(movedPosition);
  await expectResult();

  for (const saved of f.saves.slice(protectedSavesStart)) {
    const graph = saved as typeof f.canvas.graph;
    const data = graph.nodes.find(node => node.id === resultId)?.data;
    expect({ assetId: data?.assetId, status: data?.generatedStatus, runId: data?.generatedFromRunId }).toEqual(originalFact);
  }
  expect(await page.evaluate(() => {
    const observed = window as Window & { __resultHistoryRegressions?: string[]; __resultHistoryObserver?: MutationObserver };
    observed.__resultHistoryObserver?.disconnect();
    return observed.__resultHistoryRegressions ?? [];
  }), "Undo/redo must not temporarily remove or regress the completed result").toEqual([]);
  expect(f.submitted).toHaveLength(1);
  await page.reload();
  await expect(result.locator("img").first()).toBeVisible();
  await expect.poll(savedFact).toEqual(originalFact);
  expect(await bursts()).toBe(0);
  f.clean();
});
