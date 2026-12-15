import { expect, test, type APIRequestContext } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

async function uploadTestImage(request: APIRequestContext) {
  const response = await request.post("/api/assets/upload", { multipart: { file: {
    name: "已取回原图.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
  } } });
  expect(response.ok()).toBeTruthy();
  return response.json() as Promise<{ id: string }>;
}

test("已取消任务从历史取回已有图片，不恢复生成或重复提交", async ({ page, request }) => {
  const asset = await uploadTestImage(request);
  const created = await request.post("/api/canvas", { data: {
    title: "归档恢复验收", graph: { schemaVersion: 1, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } },
  } });
  expect(created.ok()).toBeTruthy();
  const canvas = await created.json();
  let recovered = false;
  let recoveries = 0;
  let submissions = 0;
  const snapshot = () => ({
    run: { id: "saved-output-run", canvasId: canvas.id, clientRequestId: "saved-output-request",
      scope: "node", nodeId: "original-image", status: "cancelled", createdAt: "2026-09-22T06:30:00.000Z",
      canResume: false, canRecoverOutputs: !recovered },
    nodes: [{ id: "saved-output-node", nodeId: "original-image", status: "cancelled",
      outputAssetIds: recovered ? [asset.id] : [], errorJson: null }],
  });
  await page.route(/\/api\/runs(?:\?|\/|$)/, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/runs/history") return route.fulfill({ json: taskHistoryFixture([snapshot()], url.searchParams) });
    if (route.request().method() === "POST") {
      if (url.pathname === "/api/runs/saved-output-run/recover-outputs") {
        recoveries++;
        recovered = true;
        await route.fulfill({ json: snapshot() });
      } else {
        submissions++;
        await route.fulfill({ status: 409, json: { error: "测试禁止重新提交或恢复执行" } });
      }
      return;
    }
    if (url.pathname === "/api/runs") {
      await route.fulfill({ json: [snapshot()] });
      return;
    }
    await route.continue();
  });
  await page.goto(`/canvas/${canvas.id}`);
  await page.getByRole("button", { name: "打开项目菜单", exact: true }).click();
  await page.getByRole("menuitem", { name: "运行历史", exact: true }).click();
  const history = page.getByRole("dialog", { name: "运行历史", exact: true });
  const recover = history.getByRole("button", { name: "取回已有图片", exact: true });
  await expect(recover).toBeVisible();
  await expect(history.getByRole("button", { name: "恢复任务", exact: true })).toHaveCount(0);
  await recover.click();
  await expect(history.getByRole("button", { name: "固定输出 1", exact: true })).toBeVisible();
  await expect(recover).toHaveCount(0);
  await expect(history.locator(".status-label")).toHaveText("已取消");
  await history.getByRole("button", { name: "固定输出 1", exact: true }).click();
  await expect.poll(async () => {
    const saved = await (await request.get(`/api/canvas/${canvas.id}`)).json();
    return saved.graph.nodes.filter((node: { data: { assetId?: string; generatedResult?: boolean } }) =>
      node.data.assetId === asset.id && !node.data.generatedResult).length;
  }).toBe(1);
  await expect(history).toBeHidden();
  await page.reload();
  const fixed = page.locator(".react-flow__node").filter({ hasText: "固定输出 · 已取回原图.png" });
  await expect(fixed).toBeVisible();
  await expect.poll(() => fixed.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  expect(recoveries).toBe(1);
  expect(submissions).toBe(0);
});

test("已生成但下载中断的卡片只取回原结果，完成后保留原始任务证据", async ({ page, request }) => {
  const asset = await uploadTestImage(request);
  const runId = "completed-output-run";
  const createdAt = "2026-10-22T06:30:00.000Z";
  const error = {
    message: "供应商任务已完成，但输出归档失败：read ECONNRESET",
    code: "artifact_archive_failed", failureCategory: "network",
    charge: { status: "unknown", source: "unconfirmed" },
  };
  const taskEvidence = { taskId: "completed-provider-task", status: "succeeded" };
  const created = await request.post("/api/canvas", { data: {
    title: "已生成结果卡片恢复验收", graph: { schemaVersion: 1, edges: [], viewport: { x: 0, y: 0, zoom: 0.9 }, nodes: [
      { id: "original-image", type: "workflow", position: { x: 60, y: 120 }, style: { width: 340, height: 210 },
        data: { nodeType: "image-generation", label: "原始生图", provider: "fake", connectionId: "fake-default", model: "fake-image-v1",
          parts: [{ type: "text", text: "仅使用已有本地测试结果" }], inputs: [{ id: "prompt", kind: "text", label: "提示词" }],
          outputs: [{ id: "images", kind: "image", label: "图片" }], parameters: { n: 1 } } },
      { id: "completed-result", type: "workflow", position: { x: 450, y: 120 }, style: { width: 420, height: 420 },
        data: { nodeType: "asset-input", label: "图片结果", assetKind: "image", generatedResult: true,
          generatedFromNodeId: "original-image", generatedFromRunId: runId, generatedOutputIndex: 0,
          generatedStatus: "needs_attention", generatedError: error, generatedRecoveryAction: "resume_archive",
          generatedDetails: { taskEvidence }, generatedCreatedAt: createdAt,
          inputs: [], outputs: [{ id: "image", kind: "image", label: "图片" }] } },
    ] },
  } });
  expect(created.ok()).toBeTruthy();
  const canvas = await created.json();
  let recovered = false;
  let recoveries = 0;
  const forbiddenRequests: string[] = [];
  const snapshot = () => ({
    run: { id: runId, canvasId: canvas.id, clientRequestId: "completed-output-request", scope: "node", nodeId: "original-image",
      status: "needs_attention", createdAt, canResume: false, canRecoverOutputs: !recovered },
    nodes: [{ id: "completed-output-node", nodeId: "original-image", status: "needs_attention", taskEvidence,
      recoveryAction: recovered ? undefined : "resume_archive", outputAssetIds: recovered ? [asset.id] : [], errorJson: error,
      request: { provider: "fake", connectionId: "fake-default", model: "fake-image-v1", operation: "image.generate", parameters: { n: 1 } } }],
  });
  await page.route(/\/api\/runs(?:\?|\/|$)/, async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === "POST") {
      if (url.pathname === `/api/runs/${runId}/recover-outputs`) {
        recoveries++;
        recovered = true;
        await route.fulfill({ json: snapshot() });
      } else {
        forbiddenRequests.push(url.pathname);
        await route.fulfill({ status: 409, json: { error: "测试禁止重新提交或恢复执行" } });
      }
      return;
    }
    if (url.pathname === "/api/runs/history") return route.fulfill({ json: taskHistoryFixture([snapshot()], url.searchParams) });
    await route.fulfill({ json: url.pathname === "/api/runs" ? [snapshot()] : snapshot() });
  });
  await page.goto(`/canvas/${canvas.id}`);
  const card = page.locator('.react-flow__node[data-id="completed-result"]');
  await expect(card.getByLabel("状态：待取回", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "任务与保存状态：1 个结果待取回 · 查看", exact: true })).toBeVisible();
  await expect(card).toContainText("生成成功，结果待取回");
  await expect(card).toContainText("生成已完成，但下载结果时网络连接中断");
  await expect(card).not.toContainText("暂时无法确认原任务状态");
  await expect(card.getByLabel("状态：失败", { exact: true })).toHaveCount(0);
  const screenshots = fileURLToPath(new URL("../../../../.codex-temp/supplier-recheck-20261022/ui/", import.meta.url));
  await mkdir(screenshots, { recursive: true });
  await card.screenshot({ path: `${screenshots}/awaiting-result.png` });
  await card.locator("summary").filter({ hasText: "查看完整错误详情" }).click();
  await expect(card.getByLabel("结果取回诊断", { exact: true })).toContainText("扣费待确认");
  await expect(card).toContainText("read ECONNRESET");
  await card.locator("summary").filter({ hasText: "查看完整错误详情" }).click();
  await card.getByRole("button", { name: "取回 图片结果 的现有任务", exact: true }).click();
  await expect(card.getByLabel("状态：完成", { exact: true })).toBeVisible();
  await expect(card).toContainText("已取回 · 生成成功");
  await expect(page.getByRole("button", { name: /任务与保存状态：.*(?:任务失败|待处理|待取回)/u })).toHaveCount(0);
  await expect.poll(async () => card.locator("img").first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  await expect(card.getByRole("button", { name: "取回 图片结果 的现有任务", exact: true })).toHaveCount(0);
  await card.screenshot({ path: `${screenshots}/recovered-result.png` });
  await expect.poll(async () => {
    const saved = await (await request.get(`/api/canvas/${canvas.id}`)).json();
    const result = saved.graph.nodes.find((node: { id: string }) => node.id === "completed-result");
    return { assetId: result?.data.assetId, status: result?.data.generatedStatus, error: result?.data.generatedError?.code,
      taskStatus: result?.data.generatedDetails?.taskEvidence?.status };
  }).toEqual({ assetId: asset.id, status: "needs_attention", error: "artifact_archive_failed", taskStatus: "succeeded" });
  expect(recoveries).toBe(1);
  expect(forbiddenRequests).toEqual([]);
});

test("两张请求仅返回一张时缺失槽仍失败，与其他待处理任务分别计数", async ({ page, request }) => {
  const asset = await uploadTestImage(request);
  const runId = "partial-output-run";
  const createdAt = "2026-10-22T06:40:00.000Z";
  const source = (id: string, n: number, y: number) => ({ id, type: "workflow", position: { x: 40, y }, style: { width: 320, height: 210 },
    data: { nodeType: "image-generation", label: id === "two-images" ? "两张图片" : "状态待核实", provider: "fake", connectionId: "fake-default", model: "fake-image-v1",
      parts: [{ type: "text", text: "仅使用本地测试数据" }], inputs: [{ id: "prompt", kind: "text", label: "提示词" }],
      outputs: [{ id: "images", kind: "image", label: "图片" }], parameters: { n } } });
  const result = (id: string, sourceId: string, outputIndex: number, x: number, y: number) => ({ id, type: "workflow", position: { x, y }, style: { width: 320, height: 340 },
    data: { nodeType: "asset-input", label: id, assetKind: "image", generatedResult: true, generatedFromNodeId: sourceId,
      generatedFromRunId: runId, generatedOutputIndex: outputIndex, generatedStatus: "running", generatedCreatedAt: createdAt,
      inputs: [], outputs: [{ id: "image", kind: "image", label: "图片" }] } });
  const created = await request.post("/api/canvas", { data: { title: "缺失槽与待处理区分验收", graph: {
    schemaVersion: 1, edges: [], viewport: { x: 0, y: 0, zoom: 0.9 },
    nodes: [source("two-images", 2, 90), result("first-output", "two-images", 0, 410, 90), result("missing-output", "two-images", 1, 790, 90),
      source("unknown-image", 1, 500), result("unknown-output", "unknown-image", 0, 410, 500)],
  } } });
  expect(created.ok()).toBeTruthy();
  const canvas = await created.json();
  const forbiddenRequests: string[] = [];
  const snapshot = {
    run: { id: runId, canvasId: canvas.id, clientRequestId: "partial-output-request", scope: "all", status: "needs_attention", createdAt,
      canResume: true, canRecoverOutputs: false },
    nodes: [
      { id: "two-images-run", nodeId: "two-images", status: "succeeded", outputAssetIds: [asset.id], errorJson: null,
        taskEvidence: { taskId: "one-returned-task", status: "succeeded" },
        request: { provider: "fake", connectionId: "fake-default", model: "fake-image-v1", operation: "image.generate", parameters: { n: 2 } } },
      { id: "unknown-image-run", nodeId: "unknown-image", status: "needs_attention", outputAssetIds: [], recoveryAction: "resume_poll",
        taskEvidence: { taskId: "unknown-provider-task", status: "running" }, errorJson: { message: "网络连接中断", code: "ECONNRESET", failureCategory: "network" },
        request: { provider: "fake", connectionId: "fake-default", model: "fake-image-v1", operation: "image.generate", parameters: { n: 1 } } },
    ],
  };
  await page.route(/\/api\/runs(?:\?|\/|$)/, async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === "POST") {
      forbiddenRequests.push(url.pathname);
      await route.fulfill({ status: 409, json: { error: "测试禁止提交生成或取回缺失槽" } });
      return;
    }
    if (url.pathname === "/api/runs/history") return route.fulfill({ json: taskHistoryFixture([snapshot], url.searchParams) });
    await route.fulfill({ json: url.pathname === "/api/runs" ? [snapshot] : snapshot });
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`/canvas/${canvas.id}`);
  const first = page.locator('.react-flow__node[data-id="first-output"]');
  const missing = page.locator('.react-flow__node[data-id="missing-output"]');
  await expect(first.getByLabel("状态：完成", { exact: true })).toBeVisible();
  await expect.poll(async () => first.locator("img").first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  await expect(missing.getByLabel("状态：失败", { exact: true })).toBeVisible();
  await expect(missing).toContainText("供应商未返回该结果");
  await expect(missing).not.toContainText("结果待取回");
  await expect(missing).not.toContainText("结果已取回");
  await expect(missing.getByRole("button", { name: /取回|恢复查询/u })).toHaveCount(0);
  const unknownSource = page.locator('.react-flow__node[data-id="unknown-image"]');
  const unknownResult = page.locator('.react-flow__node[data-id="unknown-output"]');
  for (const node of [unknownSource, unknownResult]) {
    await expect(node.getByLabel("状态：待处理", { exact: true })).toBeVisible();
    await expect(node.getByLabel("状态：失败", { exact: true })).toHaveCount(0);
    await expect(node).toContainText("暂时无法确认原任务状态");
  }
  await expect(page.getByRole("button", { name: "任务与保存状态：1 个任务失败、1 个任务待处理 · 查看", exact: true })).toBeVisible();
  await expect.poll(async () => {
    const saved = await (await request.get(`/api/canvas/${canvas.id}`)).json();
    return saved.graph.nodes.find((node: { id: string }) => node.id === "missing-output")?.data.generatedError?.code;
  }).toBe("artifact_output_slot_missing");
  const screenshots = fileURLToPath(new URL("../../../../.codex-temp/supplier-recheck-20261022/ui/", import.meta.url));
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: `${screenshots}/missing-output-and-attention.png` });
  expect(forbiddenRequests).toEqual([]);
});
import { taskHistoryFixture } from "./helpers/task-history-fixture";
