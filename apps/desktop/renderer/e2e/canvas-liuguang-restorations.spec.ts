import { expect, test } from "@playwright/test";
import type { ProviderConnectionView } from "../lib/client-api";
import { graphiteFixture, imageModel, LABELS } from "./helpers/graphite-fixture";

test.use({ viewport: { width: 1600, height: 1000 } });

test("赛博阿飞无扫描基线：菜单只读，明确运行才走原 auto 准备入口", async ({ page }) => {
  const providers = page.waitForResponse(response => new URL(response.url()).pathname === "/api/providers");
  const model = { ...imageModel, id: "offline-cyber-run-fixture", name: "离线运行准备夹具" };
  const f = await graphiteFixture(page, { image: model, reference: false, simulateRun: true });
  const connections = await (await providers).json() as ProviderConnectionView[];
  const primary = connections.find(item => item.id === "graphite-primary")!;
  primary.config = { ...primary.config, preset: "cyberafei-api", modelScanStatus: "unscanned",
    modelScanLastSuccessAt: null, scannedModelIds: [], modelCatalogModels: [model] };
  const inventory: Array<{ readonly: string | null; purpose: string | null; refresh: string | null }> = [];
  await page.route(url => url.pathname === "/api/providers", route => route.fulfill({ json: connections }));
  await page.route(url => url.pathname === "/api/providers/graphite-primary/models", route => {
    const url = new URL(route.request().url());
    inventory.push({ readonly: url.searchParams.get("readonly"), purpose: url.searchParams.get("purpose"), refresh: url.searchParams.get("refresh") });
    return route.fulfill({ json: [model], headers: { "X-Model-Scan-Status": url.searchParams.get("purpose") === "run" ? "live" : "unscanned" } });
  });
  await page.reload();
  await expect(page.getByRole("button", { name: `打开 ${LABELS.image} 模型与参数`, exact: true })).toBeVisible();
  await f.open();
  await expect.poll(() => inventory.length).toBeGreaterThan(0);
  const before = inventory.length;
  const trigger = f.panel().getByRole("combobox", { name: new RegExp(`${LABELS.image} 模型`) });
  await trigger.click();
  await page.getByRole("tab", { name: /全部型号/u }).click();
  await page.getByRole("combobox", { name: "搜索模型名称或 ID" }).fill("offline-cyber");
  await page.keyboard.press("Escape");
  expect(inventory).toHaveLength(before);
  expect(inventory.every(item => item.readonly === "1" && item.purpose === null)).toBe(true);
  await f.panel().getByRole("button", { name: `运行 ${LABELS.image} 节点`, exact: true }).click();
  await expect.poll(() => inventory.filter(item => item.purpose === "run").length).toBe(1);
  expect(inventory.at(-1)).toEqual({ readonly: null, purpose: "run", refresh: null });
  await expect.poll(() => f.submitted.length).toBe(1);
  f.clean();
});

test("已实测只筛全部型号，切回可用不隐藏其它成员也不改保存选择", async ({ page }) => {
  const ordinary = { ...imageModel, metadata: { ...imageModel.metadata, imageCapabilitiesVerifiedAt: undefined } };
  const checked = { ...imageModel, id: "offline-verified-row", name: "已记录图片实测的夹具", metadata: {
    ...imageModel.metadata, imageCapabilitiesVerifiedAt: "2026-11-17T00:00:00Z" } };
  const f = await graphiteFixture(page, { image: ordinary, extraModels: [checked], reference: false });
  await f.open();
  // The fixture's original asset may resize after its image has been measured.
  // Establish the menu baseline only after that legitimate geometry save.
  const input = page.locator('.react-flow__node[data-id="input"]');
  await expect.poll(() => input.locator("img").evaluate(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0)).toBe(true);
  const saveStatus = page.getByRole("button", { name: "画布自动保存状态", exact: true });
  let previousGeometry = "", stableSamples = 0;
  await expect.poll(async () => {
    const dimensions = await input.evaluate(node => ({ width: Number.parseFloat((node as HTMLElement).style.width), height: Number.parseFloat((node as HTMLElement).style.height) }));
    const saved = f.canvas.graph.nodes.find(node => node.id === "input")?.style;
    if (dimensions.width !== Number(saved?.width) || dimensions.height !== Number(saved?.height) ||
        !(await saveStatus.textContent())?.includes("已保存")) { stableSamples = 0; return false; }
    const geometry = JSON.stringify([dimensions, f.saves.length]);
    stableSamples = geometry === previousGeometry ? stableSamples + 1 : 1;
    previousGeometry = geometry;
    return stableSamples >= 3;
  }, { intervals: [100, 250, 500] }).toBe(true);
  const savedBeforeMenu = f.saves.length;
  const graphBeforeMenu = structuredClone(f.canvas.graph);
  await f.panel().getByRole("combobox", { name: new RegExp(`${LABELS.image} 模型`) }).click();
  await expect(page.getByText("当前 Key 读到的型号", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "已实测", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: /全部型号/u }).click();
  await expect(page.getByText("保留完整目录，灰色项悬停查看原因", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "已实测", exact: true }).check();
  const list = page.getByRole("listbox", { name: `${LABELS.image} 模型 可选模型` });
  await expect(list.getByRole("option")).toHaveCount(1);
  await expect(list.getByRole("option")).toContainText(checked.id);
  await page.getByRole("tab", { name: /^可用/u }).click();
  await expect(page.getByRole("checkbox", { name: "已实测", exact: true })).toHaveCount(0);
  await expect(list.getByRole("option").filter({ hasText: imageModel.id })).toHaveCount(1);
  expect(f.data().model).toBe(imageModel.id);
  await expect(saveStatus).toContainText("已保存");
  expect(f.saves).toHaveLength(savedBeforeMenu);
  expect(f.canvas.graph).toEqual(graphBeforeMenu);
  f.clean();
});
