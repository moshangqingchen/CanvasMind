import { test, expect, type Page } from "@playwright/test";
import { graphiteFixture, LABELS } from "./helpers/graphite-fixture";
import { installS6Probe, beginS6CommitObservation, endS6CommitObservation } from "./helpers/s6-probe";
import { MODEL_INVENTORY_IDENTITY_HEADER, modelInventoryIdentity } from "../features/models/inventory-identity";
import { formatModelInventoryTime, type ModelPickerContext } from "../features/models/model-projection";

test.use({ viewport: { width: 1600, height: 1000 } });
const contextFor = (page: Page, id: string) => page.evaluate(id =>
  (window as unknown as { __s6: { ownerData(id: string): { modelPickerContext: ModelPickerContext } } }).__s6.ownerData(id).modelPickerContext, id);
const twoFrames = (page: Page) => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test("迟到的目录元数据只更新打开的参数卡，随后打开同线路节点读取最新目录", async ({ page }) => {
  await installS6Probe(page);
  const f = await graphiteFixture(page, { count: 3 });
  expect((await page.evaluate(() => (window as unknown as { __s6: { bind(): string[] } }).__s6.bind())).sort()).toEqual(["image", "input", "second"]);
  const primary = f.connections.find(connection => connection.id === "graphite-primary")!;
  const checkedAt = "2026-11-17T15:12:34Z";
  let release = () => {};
  let requested = false;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/providers/graphite-primary/models?*", async route => {
    requested = true;
    const identity = route.request().headers()[MODEL_INVENTORY_IDENTITY_HEADER.toLowerCase()];
    expect(identity).toBeTruthy();
    await held;
    await route.fulfill({ json: primary.config.modelCatalogModels, headers: {
      [MODEL_INVENTORY_IDENTITY_HEADER]: identity,
      "X-Model-Scan-Status": "live", "X-Model-Scan-Complete": "true",
      "X-Model-Scan-Checked-At": checkedAt, "X-Model-Scan-Last-Success-At": "2026-11-14T12:00:00Z",
    } });
  });
  await f.open();
  await expect.poll(() => requested).toBe(true);
  await twoFrames(page);
  expect(await contextFor(page, "second")).toMatchObject({ connection: { id: primary.id }, hasImageInput: false });
  expect((await contextFor(page, "second")).inventory).toBeUndefined();
  await beginS6CommitObservation(page);
  release();
  await expect.poll(async () => (await contextFor(page, "image")).inventory?.checkedAt).toBe(checkedAt);
  await twoFrames(page);
  const delayed = await endS6CommitObservation(page);
  expect(delayed.invalid).toBeUndefined();
  expect(delayed.workflowCommits.image).toBeGreaterThan(0);
  expect(delayed.nodeCommits.second ?? 0).toBe(0);
  expect((await contextFor(page, "second")).inventory).toBeUndefined();
  expect(await contextFor(page, "image")).toMatchObject({ connection: { id: primary.id }, hasImageInput: true });

  await page.getByRole("button", { name: `关闭 ${LABELS.image} 参数`, exact: true }).click();
  await beginS6CommitObservation(page);
  await f.open("second");
  await expect.poll(async () => (await contextFor(page, "second")).inventory?.checkedAt).toBe(checkedAt);
  await twoFrames(page);
  const opened = await endS6CommitObservation(page);
  expect(opened.invalid).toBeUndefined();
  expect(opened.workflowCommits.second).toBeGreaterThan(0);
  expect(await contextFor(page, "second")).toMatchObject({ connection: { id: primary.id }, hasImageInput: false,
    inventory: { scanStatus: "live", complete: true, checkedAt } });
  await f.panel("second").locator(".node-model-select-trigger").click();
  await expect(page.getByRole("tab", { name: "可用 4", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("listbox").getByRole("option", { name: "GPT Image 2", exact: true })).toBeVisible();
  expect(f.submitted).toEqual([]);
  f.clean();
});

test("保留的非活动参数卡即时接收同身份迟到目录，切回不替换型号或参数", async ({ page }) => {
  await installS6Probe(page);
  const f = await graphiteFixture(page, { count: 3 });
  expect((await page.evaluate(() => (window as unknown as { __s6: { bind(): string[] } }).__s6.bind())).sort()).toEqual(["image", "input", "second"]);
  const primary = f.connections.find(connection => connection.id === "graphite-primary")!;
  const originalContext = await contextFor(page, "image");
  const identity = modelInventoryIdentity(originalContext.connection);
  expect(originalContext.connection).toMatchObject({ id: primary.id, credentialEpoch: primary.credentialEpoch,
    config: { modelGroup: primary.config.modelGroup } });
  const selectionFor = (id: string) => page.evaluate(id => {
    const data = (window as unknown as { __s6: { ownerData(id: string): {
      connectionId: string; model: string; parameters: Record<string, unknown>;
    } } }).__s6.ownerData(id);
    return { connectionId: data.connectionId, model: data.model, parameters: data.parameters };
  }, id);
  const before = { image: await selectionFor("image"), second: await selectionFor("second") };
  const checkedAt = "2026-11-17T15:34:56Z";
  let requested = 0;
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/providers/graphite-primary/models?*", async route => {
    expect(route.request().headers()[MODEL_INVENTORY_IDENTITY_HEADER.toLowerCase()]).toBe(encodeURIComponent(identity));
    requested++;
    await held;
    // A partial same-scope observation changes only menu metadata. Its dated
    // banner also proves the retained hidden panel consumed the new props.
    await route.fulfill({ json: primary.config.modelCatalogModels, headers: {
      [MODEL_INVENTORY_IDENTITY_HEADER]: encodeURIComponent(identity),
      "X-Model-Scan-Status": "partial", "X-Model-Scan-Complete": "false",
      "X-Model-Scan-Checked-At": checkedAt, "X-Model-Scan-Last-Success-At": "2026-11-14T12:00:00Z",
    } });
  });
  await f.open("image");
  await expect.poll(() => requested).toBeGreaterThan(0);
  await f.open("second");
  const tabs = page.getByRole("tablist", { name: "已打开的节点参数", exact: true });
  await expect(tabs.getByRole("tab")).toHaveCount(2);
  await expect(tabs.getByRole("tab", { name: LABELS.image, exact: true })).toHaveAttribute("aria-selected", "false");
  await expect(tabs.getByRole("tab", { name: LABELS.second, exact: true })).toHaveAttribute("aria-selected", "true");
  const retained = page.locator("#canvas-parameters-image");
  await expect(retained).toBeAttached();
  await expect(retained).toHaveAttribute("data-config-active", "false");
  await expect(retained).not.toBeVisible();
  await twoFrames(page);
  await beginS6CommitObservation(page);
  release();
  for (const id of ["image", "second"]) {
    await expect.poll(async () => (await contextFor(page, id)).inventory?.checkedAt).toBe(checkedAt);
    expect((await contextFor(page, id)).inventory).toMatchObject({ identity, scanStatus: "partial", complete: false });
  }
  const banner = retained.getByRole("status", { includeHidden: true }).filter({ hasText: "本次目录读取不完整" });
  await expect(banner).toContainText(formatModelInventoryTime(checkedAt));
  await expect(retained).not.toBeVisible();
  await twoFrames(page);
  const delayed = await endS6CommitObservation(page);
  expect(delayed.invalid).toBeUndefined();
  expect(delayed.workflowCommits.image).toBeGreaterThan(0);
  expect(delayed.workflowCommits.second).toBeGreaterThan(0);
  // These assertions happen BEFORE reactivating the first tab, so a fetch on
  // reactivation cannot stand in for the retained card's subscription update.
  expect(await selectionFor("image")).toEqual(before.image);
  expect(await selectionFor("second")).toEqual(before.second);
  expect(await contextFor(page, "image")).toMatchObject({ hasImageInput: true });
  expect(await contextFor(page, "second")).toMatchObject({ hasImageInput: false });

  await tabs.getByRole("tab", { name: LABELS.image, exact: true }).click();
  await expect(retained).toBeVisible();
  await expect(retained).toHaveAttribute("data-config-active", "true");
  await expect(banner).toBeVisible();
  expect(modelInventoryIdentity((await contextFor(page, "image")).connection)).toBe(identity);
  expect((await contextFor(page, "image")).inventory?.checkedAt).toBe(checkedAt);
  await f.panel("image").locator(".node-model-select-trigger").click();
  await expect(page.getByRole("tab", { name: "可用 3", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("listbox").getByRole("option", { name: "GPT Image 2", exact: true })).toHaveCount(0);
  expect(await selectionFor("image")).toEqual(before.image);
  expect(await selectionFor("second")).toEqual(before.second);
  expect(f.data("image")).toMatchObject(before.image);
  expect(f.data("second")).toMatchObject(before.second);
  expect(f.submitted).toEqual([]);
  f.clean();
});
