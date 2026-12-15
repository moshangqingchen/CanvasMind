import { routeSupplierButton } from "./helpers/route-picker";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "./helpers/canvas-offline-test";
import { floatingPanelGeometry } from "./floating-panel-geometry";

const models = [
  {
    id: "gpt-image-2",
    name: "图像模型甲",
    operations: ["image.generate"],
    inputKinds: ["text"],
    outputKinds: ["image"],
    metadata: { canvasRunnable: true },
  },
  {
    id: "gpt-image-2.5",
    name: "图像模型乙",
    operations: ["image.generate"],
    inputKinds: ["text"],
    outputKinds: ["image"],
    metadata: { canvasRunnable: true },
  },
];

async function exposedCanvasPoint(page: Page, movement = { x: 0, y: 0 }) {
  const point = await page.locator(".react-flow__pane").evaluate((element, delta) => {
    const bounds = element.getBoundingClientRect();
    for (const x of [.3, .4, .2, .55]) for (const y of [.55, .7, .4]) {
      const point = { x: bounds.x + bounds.width * x, y: bounds.y + bounds.height * y };
      // The root-owned card can cover formerly clear
      // world-space coordinates. Exercise the real pane, not a panel's text.
      if (document.elementFromPoint(point.x, point.y) === element &&
          document.elementFromPoint(point.x + delta.x, point.y + delta.y) === element) return point;
    }
    return null;
  }, movement);
  expect(point, "the gesture must start and finish on exposed blank canvas").not.toBeNull();
  return point!;
}

async function openPanel(
  page: Page,
  request: APIRequestContext,
  modelDelay = 0,
) {
  const connections: { id: string; supplierKey: string; group: string }[] = [];
  let holdCatalogs = modelDelay > 0;
  const releaseCatalogs = new Set<() => void>();
  for (const name of ["面板供应商甲", "面板供应商乙"]) {
    const response = await request.post("/api/suppliers", {
      data: {
        name,
        siteUrl: "https://panel.invalid",
        apiUrl: "https://panel.invalid",
      },
    });
    expect(response.ok()).toBeTruthy();
    const supplier = await response.json();
    for (const group of ["高质量", "标准"]) {
      const response = await request.post("/api/providers", {
        data: {
          name: `${name} · ${group}`,
          provider: "openai",
          apiKey: "isolated-panel-test",
          config: {
            supplierId: supplier.id,
            supplierKey: supplier.supplierKey,
            baseUrl: supplier.apiUrl,
            usage: "canvas",
            customGroup: true,
            modelGroup: group,
            defaultModel: "gpt-image-2",
          },
        },
      });
      expect(response.ok()).toBeTruthy();
      const connection = await response.json();
      connections.push({
        id: connection.id,
        supplierKey: supplier.supplierKey,
        group,
      });
      await page.route(
        `**/api/providers/${connection.id}/models*`,
        async (route) => {
          if (modelDelay)
            await new Promise((resolve) => setTimeout(resolve, modelDelay));
          if (holdCatalogs) await new Promise<void>(resolve => releaseCatalogs.add(resolve));
          await route.fulfill({
            json: models,
            headers: { "X-Model-Scan-Status": "live" },
          });
        },
      );
    }
  }
  // These cases intentionally model a successful saved Key observation. Keep
  // the server's masked identity/epoch; a live response header alone is not
  // positive membership and must not make manual rows appear in Available.
  await page.route(url => url.pathname === "/api/providers", async route => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    const records = await response.json();
    return route.fulfill({ response, json: records.map((connection: {
      id: string; apiKeySet?: boolean; apiKeyUsable?: boolean; credentialEpoch?: string; config: Record<string, unknown>;
    }) => {
      if (!connections.some(candidate => candidate.id === connection.id)) return connection;
      expect(connection.apiKeySet).toBe(true);
      expect(connection.apiKeyUsable).toBe(true);
      expect(connection.credentialEpoch).toMatch(/^[a-f0-9]{64}$/u);
      return { ...connection, config: { ...connection.config, modelScanStatus: "live", modelScanComplete: true,
        modelScanCheckedAt: "2026-11-16T12:00:00Z", modelScanLastSuccessAt: "2026-11-16T12:00:00Z",
        scannedModelIds: models.map(model => model.id), modelCatalogModels: models } };
    }) });
  });
  // No test may submit a paid generation request, even if a click goes astray.
  let submitted = 0;
  await page.route("**/api/runs", async (route) => {
    if (route.request().method() === "POST") {
      submitted++;
      await route.abort();
    } else await route.continue();
  });
  const response = await request.post("/api/canvas", {
    data: {
      title: `模型面板交互回归 ${crypto.randomUUID()}`,
      graph: {
        schemaVersion: 1,
        viewport: { x: 0, y: 0, zoom: 1 },
        edges: [],
        nodes: [
          {
            id: "source",
            type: "workflow",
            position: { x: 55, y: 70 },
            style: { width: 420, height: 180 },
            data: {
              nodeType: "image-generation",
              label: "面板测试",
              provider: "openai",
              connectionId: connections[0]!.id,
              model: "gpt-image-2",
              parts: [],
              inputs: [{ id: "prompt", kind: "text", label: "提示词" }],
              outputs: [{ id: "images", kind: "image", label: "图片" }],
              parameters: { quality: "high", n: 1 },
            },
          },
        ],
      },
    },
  });
  expect(response.ok()).toBeTruthy();
  const canvas = await response.json();
  await page.goto(`/canvas/${canvas.id}`);
  await page
    .getByRole("button", { name: "打开 面板测试 模型与参数", exact: true })
    .click();
  const panel = page.getByRole("dialog", {
    name: "面板测试 模型与参数",
    exact: true,
  });
  await expect(panel).toBeVisible();
  return {
    connections,
    canvas,
    panel,
    close: page.getByRole("button", { name: "关闭 面板测试 参数", exact: true }),
    releaseCatalogs: () => {
      holdCatalogs = false;
      for (const release of releaseCatalogs) release();
      releaseCatalogs.clear();
    },
    route: panel.getByRole("button", { name: "面板测试 线路", exact: true }),
    model: panel.getByRole("combobox", { name: "面板测试 模型", exact: false }),
    quantity: panel.getByRole("spinbutton", { name: "数量", exact: true }),
    assertNoRuns: () => expect(submitted).toBe(0),
  };
}

async function chooseRouteWithMouse(
  page: Page,
  panel: Locator,
  connection: { id: string; supplierKey: string },
  control = false,
) {
  if (control) await page.keyboard.down("Control");
  try {
    const trigger = panel.getByRole("button", { name: "面板测试 线路", exact: true });
    await trigger.click();
    const routes = panel.getByRole("dialog", { name: "面板测试 候选线路", exact: true });
    await expect(routes).toBeVisible();
    await routeSupplierButton(routes, connection.supplierKey).click();
    await routes.locator(`[data-route-id="${connection.id}"] [data-route-choice]`).click();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();
  } finally {
    if (control) await page.keyboard.up("Control");
  }
}

test("按住画布框选键切换供应商与模型后，面板仍可编辑和关闭", async ({
  page,
  request,
}) => {
  const ui = await openPanel(page, request);
  await chooseRouteWithMouse(
    page,
    ui.panel,
    ui.connections[2]!,
    true,
  );
  await chooseRouteWithMouse(page, ui.panel, ui.connections[3]!, true);
  await page.keyboard.down("Control");
  try {
    await ui.model.click();
    await ui.panel
      .getByRole("option", { name: "图像模型乙", exact: true })
      .click();
    await expect(ui.model).toHaveAttribute("aria-expanded", "false");
    await ui.quantity.click();
    await expect(ui.quantity).toBeFocused();
  } finally {
    await page.keyboard.up("Control");
  }
  await ui.quantity.fill("2");
  await expect(ui.quantity).toHaveValue("2");
  await page.keyboard.down("Control");
  try {
    await ui.close.click();
    await expect(ui.panel).toBeHidden();
  } finally {
    await page.keyboard.up("Control");
  }
  await expect
    .poll(
      async () =>
        (await (await request.get(`/api/canvas/${ui.canvas.id}`, { maxRetries: 2 })).json()).graph
          .nodes[0].data.parameters.n,
    )
    .toBe(2);
  ui.assertNoRuns();
});

test("点击模型列表外的供应商输入会收起模型菜单并保留输入焦点", async ({
  page,
  request,
}) => {
  const ui = await openPanel(page, request);
  await ui.model.click();
  await expect(ui.panel.getByRole("listbox")).toBeVisible();
  // The route entry replaces the supplier select and stays outside the model
  // menu. Its own surface focuses the current supplier until Escape restores it.
  await ui.route.click();
  await expect(ui.model).toHaveAttribute("aria-expanded", "false");
  const routes = ui.panel.getByRole("dialog", { name: "面板测试 候选线路", exact: true });
  await expect(routeSupplierButton(routes, ui.connections[0]!.supplierKey)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(routes).toBeHidden();
  await expect(ui.route).toBeFocused();
  await ui.quantity.click();
  await expect(ui.quantity).toBeFocused();
  await ui.quantity.fill("3");
  await expect(ui.quantity).toHaveValue("3");
  ui.assertNoRuns();
});

test("参数面板上方用 Ctrl+/ 打开快捷键帮助后 Escape 只关闭帮助层", async ({ page, request }) => {
  const ui = await openPanel(page, request);
  const selectionMode = page.getByRole("button", { name: "选择节点模式", exact: true });
  await selectionMode.click();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  // Changing mode uses a canvas toolbar button and can dismiss the parameter
  // panel; open it again before testing the nested keyboard layer.
  if (!await ui.panel.isVisible()) await page.getByRole("button", { name: "打开 面板测试 模型与参数", exact: true }).click();
  const closePanel = ui.close;
  // Focusing, rather than clicking elsewhere, preserves the open parameter
  // panel and follows the application's existing Ctrl+/ help shortcut.
  await closePanel.focus();
  await page.keyboard.press("ControlOrMeta+/");
  const help = page.getByRole("dialog", { name: "键盘快捷键", exact: true });
  await expect(help).toBeVisible();
  await expect(ui.panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(ui.panel).toBeVisible();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  await expect(closePanel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ui.panel).toBeHidden();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  ui.assertNoRuns();
});

test("输入法和已处理的 Escape 不关闭参数面板，型号菜单仍优先关闭", async ({ page, request }) => {
  const ui = await openPanel(page, request);
  const selectionMode = page.getByRole("button", { name: "选择节点模式", exact: true });
  await selectionMode.click();
  if (!await ui.panel.isVisible()) await page.getByRole("button", { name: "打开 面板测试 模型与参数", exact: true }).click();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  await ui.quantity.focus();
  for (const inputMethod of [{ isComposing: true }, { keyCode: 229 }]) {
    await ui.quantity.dispatchEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true, ...inputMethod });
    await expect(ui.panel).toBeVisible();
    await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  }
  await ui.quantity.evaluate(element => {
    const event = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    event.preventDefault();
    element.dispatchEvent(event);
  });
  await expect(ui.panel).toBeVisible();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  await ui.quantity.fill("3");
  await expect(ui.quantity).toHaveValue("3");
  await ui.model.click();
  await expect(ui.model).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(ui.model).toHaveAttribute("aria-expanded", "false");
  await expect(ui.panel).toBeVisible();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(ui.panel).toBeHidden();
  await expect(selectionMode).toHaveAttribute("aria-pressed", "true");
  ui.assertNoRuns();
});

test("异步模型目录返回后反复切换供应商与群组仍可编辑参数", async ({
  page,
  request,
}) => {
  const ui = await openPanel(page, request, 600);
  for (const [iteration, index] of [2, 0, 2].entries()) {
    await chooseRouteWithMouse(
      page,
      ui.panel,
      ui.connections[index]!,
    );
    await chooseRouteWithMouse(page, ui.panel, ui.connections[index + 1]!);
    await ui.model.click();
    await expect(ui.model).toHaveAttribute("aria-expanded", "true");
    // Open while the same-identity response is still delayed. Its arrival must
    // keep the menu and saved selection stable until the user's explicit click.
    const option = ui.panel.getByRole("option", {
      name: "图像模型乙",
      exact: true,
    });
    await expect(option).toBeVisible();
    if (iteration === 0) {
      // A cached saved catalog already supplies the rows. Deliberately release
      // the first pending read only after opening, so this still proves that
      // an actual late response cannot close the menu or select a fallback.
      const returned = page.waitForResponse(response => response.request().method() === "GET" &&
        new URL(response.url()).pathname === `/api/providers/${ui.connections[index + 1]!.id}/models`);
      ui.releaseCatalogs();
      expect((await returned).ok()).toBe(true);
      await expect(ui.model).toContainText("图像模型甲");
    }
    await expect(ui.model).toHaveAttribute("aria-expanded", "true");
    await option.click();
    await expect(ui.model).toHaveAttribute("aria-expanded", "false");
  }
  await ui.quantity.click();
  await expect(ui.quantity).toBeFocused();
  await ui.quantity.fill("2");
  await ui.close.click();
  await expect(ui.panel).toBeHidden();
  await page
    .getByRole("button", { name: "打开 面板测试 模型与参数", exact: true })
    .click();
  await expect(ui.quantity).toHaveValue("2");
  await expect(ui.panel.getByLabel("当前线路", { exact: true })).toContainText("面板供应商乙 › 标准");
  await ui.route.click();
  await routeSupplierButton(ui.panel, ui.connections[3]!.supplierKey).click();
  await expect(ui.panel.locator(`[data-route-id="${ui.connections[3]!.id}"] [data-route-choice]`)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect.poll(async () =>
    (await (await request.get(`/api/canvas/${ui.canvas.id}`, { maxRetries: 2 })).json()).graph.nodes[0].data.connectionId,
  ).toBe(ui.connections[3]!.id);
  ui.assertNoRuns();
});

test("参数停靠不随节点平移与拖动，节点离屏后面板保持可操作", async ({ page, request }) => {
  // Keep a clear world-space drag path beside the independent dock column.
  await page.setViewportSize({ width: 1440, height: 1600 });
  const ui = await openPanel(page, request);
  await page.getByRole("button", { name: "抓手模式", exact: true }).click();
  const node = page.locator('.react-flow__node[data-id="source"] .node-card');
  const geometry = () => ui.panel.evaluate(element => {
    const node = document.querySelector('.react-flow__node[data-id="source"]')!;
    const card = node.querySelector(".node-card")!.getBoundingClientRect();
    const panel = element.getBoundingClientRect();
    const viewport = document.querySelector(".react-flow__viewport")!;
    const transform = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
    const position = new DOMMatrixReadOnly(getComputedStyle(node).transform);
    return {
      nodeX: card.x,
      nodeY: card.y,
      panelX: panel.x,
      panelY: panel.y,
      worldX: position.m41,
      worldY: position.m42,
      zoom: transform.a,
    };
  });
  const assertFloating = () => expect.poll(async () => (await floatingPanelGeometry(ui.panel)).floatingError).toBeLessThanOrEqual(1);

  const initialZoom = (await geometry()).zoom;
  await page.getByRole("button", { name: "Zoom Out", exact: true }).click();
  // The compact control now has a 120ms zoom microinteraction. Start the pan
  // at its final scale so its movement is not mixed with a still-running zoom.
  await expect.poll(async () => (await geometry()).zoom).toBeCloseTo(initialZoom / 1.2, 4);
  await assertFloating();

  const beforePan = await geometry();
  const pane = await page.locator(".react-flow__pane").boundingBox();
  expect(pane).not.toBeNull();
  const panStart = await exposedCanvasPoint(page, { x: 100, y: 40 });
  await page.mouse.move(panStart.x, panStart.y);
  await page.mouse.down();
  try {
    await page.mouse.move(panStart.x + 100, panStart.y + 40, { steps: 12 });
    await expect.poll(async () => (await geometry()).nodeX).toBeCloseTo(beforePan.nodeX + 100, 0);
    await expect.poll(async () => (await geometry()).nodeY).toBeCloseTo(beforePan.nodeY + 40, 0);
    // Check while the pointer is still down, not just after the gesture settles.
    await assertFloating();
  } finally {
    await page.mouse.up();
  }
  const afterPan = await geometry();
  expect(afterPan.panelX).toBeCloseTo(beforePan.panelX, 0);
  expect(afterPan.panelY).toBeCloseTo(beforePan.panelY, 0);
  expect(afterPan.worldX).toBe(beforePan.worldX);
  expect(afterPan.worldY).toBe(beforePan.worldY);

  const header = await node.locator(".node-head").boundingBox();
  expect(header).not.toBeNull();
  const dragStart = { x: header!.x + header!.width / 2, y: header!.y + header!.height / 2 };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down();
  try {
    await page.mouse.move(dragStart.x + 120, dragStart.y + 50, { steps: 12 });
    // React Flow begins movement after its drag threshold, so the node need
    // not travel the pointer's full distance. Its floating card stays fixed.
    await expect.poll(async () => (await geometry()).nodeX - afterPan.nodeX).toBeGreaterThan(80);
    await expect.poll(async () => (await geometry()).nodeY - afterPan.nodeY).toBeGreaterThan(25);
    const dragged = await geometry();
    const deltaX = dragged.nodeX - afterPan.nodeX;
    const deltaY = dragged.nodeY - afterPan.nodeY;
    expect(dragged.panelX).toBeCloseTo(afterPan.panelX, 0);
    expect(dragged.panelY).toBeCloseTo(afterPan.panelY, 0);
    expect((dragged.worldX - afterPan.worldX) * dragged.zoom).toBeCloseTo(deltaX, 0);
    expect((dragged.worldY - afterPan.worldY) * dragged.zoom).toBeCloseTo(deltaY, 0);
    await assertFloating();
  } finally {
    await page.mouse.up();
  }
  await expect.poll(async () => (await geometry()).worldX).toBeGreaterThan(afterPan.worldX);
  await assertFloating();

  // Panning the owner out of view must not remove the root-owned controls.
  const card = await node.boundingBox();
  expect(card).not.toBeNull();
  const current = await geometry();
  const upwardPan = pane!.y - (card!.y + card!.height) - 4 * current.zoom;
  const offscreenPanStart = { x: panStart.x, y: pane!.y + pane!.height - 180 };
  await page.mouse.move(offscreenPanStart.x, offscreenPanStart.y);
  await page.mouse.down();
  try {
    await page.mouse.move(offscreenPanStart.x, offscreenPanStart.y + upwardPan, { steps: 20 });
    await expect(ui.panel).toBeVisible();
    await expect.poll(() => node.evaluate(element => {
      const canvas = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
      return element.getBoundingClientRect().bottom - canvas.top;
    })).toBeLessThan(0);
    await assertFloating();
  } finally {
    await page.mouse.up();
  }
  await ui.quantity.fill("2");
  await expect(ui.quantity).toHaveValue("2");
  await ui.close.click({ trial: true });
  // S1 gives the active edit first refusal: cancel its draft without closing
  // the offscreen owner's dock, then a second Escape dismisses the card.
  await page.keyboard.press("Escape");
  await expect(ui.panel).toBeVisible();
  await expect(ui.quantity).toHaveValue("1");
  await expect.poll(async () =>
    (await (await request.get(`/api/canvas/${ui.canvas.id}`)).json()).graph.nodes[0].data.parameters.n,
  ).toBe(1);
  await page.keyboard.press("Escape");
  await expect(ui.panel).toBeHidden();
  ui.assertNoRuns();
});

test("模型菜单在连续画布缩放后保留搜索焦点、筛选与可点击位置", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 1080 });
  const ui = await openPanel(page, request);
  await ui.model.click();
  const search = ui.panel.getByRole("combobox", { name: "搜索模型名称或 ID", exact: true });
  const menu = ui.panel.locator(".node-model-select-options");
  const options = menu.getByRole("listbox").getByRole("option");
  await search.fill("图像模型");
  await expect(options).toHaveCount(2);
  // Wheel events over the clear canvas must retain the floating menu's search.
  const wheelPoint = await exposedCanvasPoint(page);
  await page.mouse.move(wheelPoint.x, wheelPoint.y);
  for (const delta of [120, 120, -120]) {
    const previous = await page.locator(".react-flow__viewport").getAttribute("style");
    await page.mouse.wheel(0, delta);
    await expect(page.locator(".react-flow__viewport")).not.toHaveAttribute("style", previous!);
    await expect.poll(async () => (await floatingPanelGeometry(ui.panel)).floatingError).toBeLessThanOrEqual(1);
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("图像模型");
    await expect(options).toHaveCount(2);
    await expect.poll(() => menu.evaluate(element => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.top >= 0 && bounds.right <= window.innerWidth && bounds.bottom <= window.innerHeight;
    })).toBe(true);
  }
  await options.filter({ hasText: "图像模型乙" }).click();
  await expect(ui.model).toHaveAttribute("aria-expanded", "false");
  await expect(ui.model).toContainText("图像模型乙");
  ui.assertNoRuns();
});
