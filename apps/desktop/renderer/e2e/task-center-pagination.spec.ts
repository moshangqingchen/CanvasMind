import { expect, test } from "./helpers/canvas-offline-test";
import { idleCatalogCheckFixture } from "./helpers/catalog-check-fixture";
import { readFile } from "node:fs/promises";
import type { RunSnapshot } from "../components/types";
import { taskSummary } from "../lib/task-center-summary";

test("任务中心按页读取摘要、展开详情、导出原身份，完成历史不重复轮询", async ({ page, request }, testInfo) => {
  expect(process.env.SUPERCANVAS_E2E_DATA_ROOT, "Only the owned isolated E2E runtime may create this fixture").toBeTruthy();
  const created = await request.post("/api/canvas", { data: { title: "任务中心分页隔离验收",
    graph: { schemaVersion: 1, viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] } } });
  const body = await created.json();
  expect(created.ok(), JSON.stringify({ status: created.status(), body })).toBeTruthy(); const canvas = body as { id: string };
  const make = (id: string, status: RunSnapshot["run"]["status"]): RunSnapshot => ({ run: { id, canvasId: canvas.id, clientRequestId: `request-${id}`, scope: "node", status,
    createdAt: id === "older" ? "2026-10-26T23:00:00Z" : "2026-10-27T00:00:00Z", updatedAt: "2026-10-27T00:00:01Z", canResume: false, canRecoverOutputs: false },
    nodes: [{ id: `node-run-${id}`, nodeId: "image", status, outputAssetIds: [], request: { provider: "rest", model: `model-${id}` },
      ...(status === "failed" ? { errorJson: { message: "供应商任务结果仍待核对" }, taskEvidence: { taskId: "original-provider-task" } } : {}) }] });
  const failed = make("failed", "failed"), done = make("done", "succeeded"), older = make("older", "succeeded");
  const historyRequests: string[] = [], detailReads: string[] = []; let mutations = 0;
  await page.route("**/api/**", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === "/api/suppliers/catalog-upgrade") return route.fulfill({ json: idleCatalogCheckFixture() });
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      if (req.method() === "PUT" && url.pathname === `/api/canvas/${canvas.id}`) return route.continue();
      mutations++; return route.fulfill({ status: 400, json: { error: "This isolated UI fixture never submits tasks or changes Keys" } });
    }
    if (url.pathname === "/api/runs/history") {
      historyRequests.push(url.search);
      const last = url.searchParams.has("cursor"), searching = url.searchParams.has("q");
      const items = searching || last ? [older] : [failed, done];
      return route.fulfill({ json: { items: items.map(taskSummary), counts: { all: 3, active: 0, attention: 1, succeeded: 2 }, total: searching ? 1 : 3,
        activeRunIds: [], nextCursor: last || searching ? null : "older-cursor" } });
    }
    if (url.pathname === "/api/runs/failed") { detailReads.push("failed"); return route.fulfill({ json: failed }); }
    if (["/api/providers", "/api/suppliers"].includes(url.pathname)) return route.fulfill({ json: [] });
    return route.continue();
  });
  await page.goto(`/canvas/${canvas.id}`);
  await page.getByRole("button", { name: "打开项目菜单", exact: true }).click();
  await page.getByRole("menuitem", { name: "运行历史", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "运行历史", exact: true });
  await expect(modal.locator('[data-run-id="failed"]')).toBeVisible();
  expect(detailReads).toEqual([]); const initialReads = historyRequests.length;
  await page.waitForTimeout(4500); expect(historyRequests).toHaveLength(initialReads);
  const failedRow = modal.locator('[data-run-id="failed"]');
  await failedRow.locator("details.task-failure > summary").click();
  await expect(failedRow.getByLabel("失败诊断")).toBeVisible(); expect(detailReads).toEqual(["failed"]);
  const downloadPromise = page.waitForEvent("download"); await failedRow.getByRole("button", { name: "导出诊断信息" }).click();
  const download = await downloadPromise, diagnosticPath = testInfo.outputPath("task-original-identity.json"); await download.saveAs(diagnosticPath);
  const diagnostic = JSON.parse(await readFile(diagnosticPath, "utf8"));
  expect(diagnostic.run.clientRequestId).toBe("request-failed"); expect(diagnostic.nodes[0].taskEvidence.taskId).toBe("original-provider-task");
  expect(detailReads).toEqual(["failed"]);
  await failedRow.locator("details.task-failure > summary").click();
  await modal.getByRole("button", { name: "加载更早的任务", exact: true }).click();
  await expect(modal.getByText("已载入 3 条任务", { exact: true })).toBeVisible();
  await modal.locator(".history-list").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(modal.locator('[data-run-id="older"]')).toBeVisible();
  await modal.getByRole("textbox", { name: "搜索任务", exact: true }).fill("model-older");
  await expect(modal.locator(".history-row")).toHaveCount(1); expect(historyRequests.at(-1)).toContain("q=model-older");
  await page.screenshot({ path: testInfo.outputPath("task-center-paged-summary.png") });
  expect(mutations).toBe(0);
});
