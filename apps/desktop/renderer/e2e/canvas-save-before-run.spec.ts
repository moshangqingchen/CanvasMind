import { expect, test, type Page } from "./helpers/canvas-offline-test";
import type { CanvasDocument } from "../components/types";
import type { CanvasDraft } from "../lib/canvas-drafts";

async function readDrafts(page: Page, canvasId: string): Promise<CanvasDraft[]> {
  return page.evaluate(async id => {
    // Only inspect this test context's actual durable records. Do not create a
    // database/store here: that would change the application's recovery setup.
    if (!(await indexedDB.databases()).some(database => database.name === "super-canvas-drafts")) return [];
    return new Promise<CanvasDraft[]>((resolve, reject) => {
      const open = indexedDB.open("super-canvas-drafts");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const database = open.result;
        if (!database.objectStoreNames.contains("drafts")) { database.close(); resolve([]); return; }
        const transaction = database.transaction("drafts", "readonly");
        const records = transaction.objectStore("drafts").getAll();
        transaction.oncomplete = () => {
          database.close();
          resolve((records.result as CanvasDraft[]).filter(draft => draft.canvasId === id));
        };
        transaction.onerror = () => { database.close(); reject(transaction.error); };
      };
    });
  }, canvasId);
}

for (const failure of ["explicit-rejection", "malformed-success"] as const) {
  test(`运行前保存${failure === "explicit-rejection" ? "明确失败" : "返回坏 2xx"}不提交生成，草稿与参数可恢复`, async ({ page, request, baseURL }) => {
    const graph: CanvasDocument = {
      schemaVersion: 1,
      viewport: { x: 0, y: 0, zoom: 1 },
      edges: [],
      nodes: [{
        id: "source", type: "workflow", position: { x: 120, y: 150 }, style: { width: 420, height: 210 },
        data: {
          nodeType: "image-generation", label: "保存屏障测试", provider: "fake",
          connectionId: "fake-default", model: "fake-image-v1", fakeScenario: "async",
          parts: [{ type: "text", text: "服务器已保存的测试提示词" }],
          parameters: { size: "1024x1024", quality: "high", n: 1 },
          inputs: [{ id: "prompt", kind: "text", label: "提示词" }],
          outputs: [{ id: "images", kind: "image", label: "图片" }],
        },
      }],
    };
    const created = await request.post("/api/canvas", {
      data: { title: `保存屏障离线回归 ${crypto.randomUUID()}`, graph },
    });
    expect(created.ok()).toBeTruthy();
    const canvas = await created.json() as { id: string; title: string; revision: number };
    const origin = new URL(baseURL!).origin;
    let externalRequests = 0, runSubmissions = 0, failedPuts = 0, failSave = false;
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin && !["data:", "blob:", "about:"].includes(url.protocol)) {
        externalRequests++;
        return route.abort("blockedbyclient");
      }
      return route.fallback();
    });
    // Even if the save barrier regresses, no generation reaches the server.
    await page.route(/\/api\/runs(?:\?|\/|$)/u, async route => {
      if (route.request().method() === "POST") {
        runSubmissions++;
        return route.fulfill({ status: 422, json: { error: "离线回归禁止生成提交" } });
      }
      return route.continue();
    });
    await page.route(`**/api/canvas/${canvas.id}`, async route => {
      if (!failSave || route.request().method() !== "PUT") return route.continue();
      failedPuts++;
      if (failure === "explicit-rejection")
        return route.fulfill({ status: 422, json: { error: "隔离测试：保存被拒绝" } });
      return route.fulfill({ status: 200, json: { id: canvas.id, title: canvas.title, revision: canvas.revision } });
    });

    await page.goto(`/canvas/${canvas.id}`);
    const source = page.locator('.react-flow__node[data-id="source"]');
    const saveStatus = page.getByRole("button", { name: "画布自动保存状态", exact: true });
    await expect(source).toBeVisible();
    await expect(saveStatus).toContainText("已保存");
    failSave = true;
    const openPanel = async () => {
      await page.getByRole("button", { name: "打开 保存屏障测试 模型与参数", exact: true }).click();
      const panel = page.getByRole("dialog", { name: "保存屏障测试 模型与参数", exact: true });
      await expect(panel).toBeVisible();
      return panel;
    };
    const panel = await openPanel();
    await panel.getByLabel("数量", { exact: true }).fill("2");
    await panel.getByRole("button", { name: "关闭模型与参数面板", exact: true }).click();
    await expect(saveStatus).toContainText("保存失败");
    // Ordinary parameter fields use the full IndexedDB draft; only explicit
    // model/connection choices additionally create a configuration journal.
    await expect.poll(async () => (await readDrafts(page, canvas.id)).some(draft =>
      draft.graph.nodes.find(node => node.id === "source")?.data.parameters?.n === 2,
    )).toBe(true);

    const editedPrompt = `保存失败仍保留的测试提示词 ${failure}`;
    await source.locator(".prompt-overview").click();
    await source.locator(".tiptap-prompt").fill(editedPrompt);
    const beforeRunPuts = failedPuts;
    const run = source.getByRole("button", { name: "运行 保存屏障测试 节点", exact: true });
    await run.click();
    await expect.poll(() => failedPuts).toBeGreaterThan(beforeRunPuts);
    // Failed local placeholders prove this reached save-before-run, rather than
    // passing merely because some unrelated model/media preflight rejected it.
    await expect(page.locator('.generated-result-node[data-generated-status="failed"]')).toHaveCount(2);
    await expect(run).toBeEnabled();
    await expect(page.locator('.toast[role="alert"]')).toContainText(
      failure === "explicit-rejection" ? "隔离测试：保存被拒绝" : "画布保存响应无效",
    );
    expect(runSubmissions).toBe(0);
    await expect.poll(async () => (await readDrafts(page, canvas.id)).some(draft => {
      const node = draft.graph.nodes.find(node => node.id === "source");
      return node?.data.parameters?.n === 2 && JSON.stringify(node.data.parts).includes(editedPrompt);
    })).toBe(true);
    const persisted = await (await request.get(`/api/canvas/${canvas.id}`)).json() as { graph: CanvasDocument };
    expect(persisted.graph.nodes[0]?.data.parameters?.n).toBe(1);
    expect(persisted.graph.nodes[0]?.data.parts).toEqual(graph.nodes[0]?.data.parts);

    // Reopening uses the real IndexedDB draft. The failed receipt must not
    // have cleared it, even through pagehide.
    await page.reload();
    await expect(source).toBeVisible();
    await expect(source.locator(".prompt-overview")).toContainText(editedPrompt);
    const restoredPanel = await openPanel();
    await expect(restoredPanel.getByLabel("数量", { exact: true })).toHaveValue("2");
    await restoredPanel.getByRole("button", { name: "关闭模型与参数面板", exact: true }).click();
    expect(runSubmissions).toBe(0);
    failSave = false;
    await page.keyboard.press("Control+s");
    await expect(saveStatus).toContainText("已保存");
    await expect.poll(async () => (await readDrafts(page, canvas.id)).length).toBe(0);
    const recovered = await (await request.get(`/api/canvas/${canvas.id}`)).json() as { graph: CanvasDocument };
    const recoveredSource = recovered.graph.nodes.find(node => node.id === "source");
    expect(recoveredSource?.data.parameters?.n).toBe(2);
    expect(JSON.stringify(recoveredSource?.data.parts)).toContain(editedPrompt);
    expect(runSubmissions).toBe(0);
    expect(externalRequests).toBe(0);
  });
}
