import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { settledSmokeScreenshot } from "./smoke-settled.mjs";

async function eventually(read, accept, message, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let value;
  while (Date.now() < deadline) {
    value = await read(); if (accept(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  assert.fail(`${message}: ${JSON.stringify(value)}`);
}
const effects = page => page.locator("canvas.liuguang-overlay").evaluate(canvas => canvas.getLiuguangMetrics());
const edge = page => page.locator("canvas.liuguang-overlay").evaluate(canvas => canvas.getLiuguangEdgeMetrics("link"));
const activity = page => page.evaluate(() => ({ focused: document.hasFocus(), hidden: document.hidden, visibility: document.visibilityState }));
async function blank(page) {
  return page.locator(".react-flow__pane").evaluate(pane => {
    const b = pane.getBoundingClientRect();
    for (let y = Math.max(b.top + 90, 90); y < Math.min(b.bottom - 150, innerHeight - 150); y += 35)
      for (let x = b.left + 100; x < b.right - 180; x += 50)
        if (document.elementFromPoint(x, y) === pane && document.elementFromPoint(x + 80, y + 45) === pane) return { x, y };
    throw new Error("No exposed canvas area for a genuine click/pan");
  });
}
async function clearSelection(page) { const point = await blank(page); await page.mouse.click(point.x, point.y); }
async function stableViewport(page) {
  let previous = "", stable = 0;
  await eventually(() => page.locator(".react-flow__viewport").getAttribute("style"), value => {
    stable = value === previous ? stable + 1 : 0; previous = value;
    return stable >= 3;
  }, "Viewport animation must finish before geometry or persistence comparison");
}
async function exposedNodeHeader(page, nodeId) {
  const head = page.locator(`.react-flow__node[data-id=${JSON.stringify(nodeId)}] .node-head`);
  return head.evaluate(element => {
    const b = element.getBoundingClientRect();
    const y = b.top + b.height / 2;
    if (y <= 8 || y >= innerHeight - 8) return null;
    for (let x = Math.max(b.left + 12, 8); x < Math.min(b.right - 12, innerWidth - 8); x += 8) {
      const hit = document.elementFromPoint(x, y);
      if (hit && element.contains(hit) && !hit.closest("button,input,textarea,select,a,.nodrag")) return { x, y };
    }
    return null;
  });
}
async function revealNodeHeader(page, nodeId) {
  const pans = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    await stableViewport(page);
    const point = await exposedNodeHeader(page, nodeId);
    if (point) return { point, pans };
    // Fit View may place an existing node below the floating chrome. Bring its
    // actual header into view through a real canvas gesture, never force-click
    // through the chrome or rewrite the app's viewport/graph in the DOM.
    const head = await page.locator(`.react-flow__node[data-id=${JSON.stringify(nodeId)}] .node-head`).boundingBox();
    const pane = await page.locator(".react-flow__pane").boundingBox();
    assert.ok(head && pane, "The smoke node and its real canvas must exist before panning");
    const start = await blank(page);
    const dx = Math.max(-220, Math.min(220, pane.x + pane.width * .35 - (head.x + head.width / 2)));
    const dy = Math.max(-220, Math.min(220, Math.max(140, pane.y + Math.min(220, pane.height * .25)) - (head.y + head.height / 2)));
    const end = { x: Math.max(pane.x + 8, Math.min(pane.x + pane.width - 8, start.x + dx)),
      y: Math.max(pane.y + 8, Math.min(pane.y + pane.height - 8, start.y + dy)) };
    await page.mouse.move(start.x, start.y); await page.mouse.down({ button: "middle" });
    try { await page.mouse.move(end.x, end.y, { steps: 12 }); }
    finally { await page.mouse.up({ button: "middle" }); }
    pans.push({ start, end });
  }
  await stableViewport(page);
  const point = await exposedNodeHeader(page, nodeId);
  assert.ok(point, `Node ${nodeId} must expose a genuine clickable header after canvas panning`);
  return { point, pans };
}
async function settledEndpoints(page) {
  await stableViewport(page);
  await eventually(() => effects(page), m => !m.gesture && m.surfaceTransform.x === 0 && m.surfaceTransform.y === 0 && m.surfaceTransform.scale === 1,
    "Endpoint comparison requires the settled identity bitmap transform");
  return eventually(() => page.evaluate(() => {
    const canvas = document.querySelector("canvas.liuguang-overlay"), path = document.querySelector('.react-flow__edge[data-id="link"] .react-flow__edge-path');
    const points = canvas.getLiuguangEdgeMetrics("link").endpoints, bounds = canvas.getBoundingClientRect();
    const ends = [path.getPointAtLength(0), path.getPointAtLength(path.getTotalLength())]
      .map(point => new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()));
    return { points, distances: points.map((point, index) => Math.hypot(bounds.x + point.x - ends[index].x, bounds.y + point.y - ends[index].y)) };
  }), value => value.distances.length === 2 && value.distances.every(distance => distance < 2), "Canvas endpoints must agree with both actual SVG endpoints");
}

/** Only the existing isolated smoke Page receives focus emulation; no window is shown/focused. */
export async function smokeCanvasConnections(application, page, report) {
  await page.locator("canvas.liuguang-overlay").waitFor();
  assert.equal(await page.locator("canvas.liuguang-overlay").count(), 1);
  const result = report.canvasConnections = { nativeInitial: await activity(page), focusMode: "CDP Emulation.setFocusEmulationEnabled on owned offscreen smoke target", nativeWindowFocusRequested: false };
  result.initialMetrics = await effects(page);
  if (!result.nativeInitial.focused || result.nativeInitial.hidden) {
    assert.equal(result.initialMetrics.drawnComets, 0, "Inactive offscreen target must not claim moving comets");
    assert.equal(result.initialMetrics.rafPending, false, "Inactive offscreen target must not retain its animation loop");
  }
  // Playwright resolves the BrowserWindow belonging to this exact test Page;
  // never enumerate/focus another native window, including the user's app.
  const ownedWindow = await application.browserWindow(page);
  const ownedState = () => ownedWindow.evaluate(window => ({
    windowId: window.id, webContentsId: window.webContents.id,
    windowFocused: window.isFocused(), windowVisible: window.isVisible(),
    webContentsFocused: window.webContents.isFocused(), offscreen: window.webContents.isOffscreen(),
    backgroundThrottling: window.webContents.getBackgroundThrottling(),
  }));
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await eventually(() => activity(page), state => state.focused && !state.hidden, "CDP could not activate only the owned smoke target");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const motion = page.getByRole("button", { name: "画布动效", exact: true });
    if (await motion.getAttribute("aria-pressed") !== "true") await motion.click();
    await page.getByRole("button", { name: "Fit View", exact: true }).click();
    await stableViewport(page); await clearSelection(page);
    result.ambient = await eventually(() => edge(page), value => value.registered && value.visible && !value.selected && !value.related && value.comets > 0,
      "Ordinary connections must retain their real low-intensity comet feedback");
    result.nodeSelectionTarget = await revealNodeHeader(page, "prompt");
    await page.mouse.click(result.nodeSelectionTarget.point.x, result.nodeSelectionTarget.point.y);
    result.related = await eventually(() => edge(page), value => value.related && value.comets > 0, "Node selection must mark its actual related edge");
    result.beforeMove = await settledEndpoints(page);
    const stroke = page.locator('.react-flow__edge[data-id="link"] .react-flow__edge-path');
    const staticStates = [], hashes = [];
    const before = (await effects(page)).drawCount;
    for (let index = 0; index < 4; index++) {
      await page.waitForTimeout(100);
      staticStates.push(await stroke.evaluate(path => { const s = getComputedStyle(path); return { path: path.getAttribute("d"), dash: s.strokeDasharray, offset: s.strokeDashoffset, animation: s.animationName }; }));
      hashes.push(await page.locator("canvas.liuguang-overlay").evaluate(canvas => {
        const bytes = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261, painted = 0;
        for (let i = 0; i < bytes.length; i += 4) { hash = Math.imul(hash ^ bytes[i] ^ bytes[i + 1] << 8 ^ bytes[i + 2] << 16 ^ bytes[i + 3], 16777619); if (bytes[i + 3]) painted++; }
        return { hash: hash >>> 0, painted };
      }));
    }
    assert.ok((await effects(page)).drawCount > before, "Real single-canvas draw count must advance");
    assert.ok(hashes.every(sample => sample.painted > 0) && new Set(hashes.map(sample => sample.hash)).size > 1,
      "Canvas paint must actually change, not merely expose a running counter");
    assert.equal(new Set(staticStates.map(state => JSON.stringify(state))).size, 1, "Fallback SVG geometry must remain static while Canvas feedback moves");
    assert.equal(staticStates[0].dash, "none"); assert.equal(staticStates[0].animation, "none");
    result.paintSamples = hashes;
    const drag = (await revealNodeHeader(page, "prompt")).point;
    await page.mouse.move(drag.x, drag.y); await page.mouse.down();
    await page.mouse.move(drag.x - 45, drag.y + 28, { steps: 12 }); await page.mouse.up();
    result.afterDrag = await settledEndpoints(page);
    assert.notDeepEqual(result.afterDrag.points, result.beforeMove.points, "Moving a real source node must update endpoint geometry");
    const point = await blank(page); await page.mouse.move(point.x, point.y); await page.mouse.down({ button: "middle" });
    await page.mouse.move(point.x + 65, point.y + 35, { steps: 12 }); await page.mouse.up({ button: "middle" });
    await page.getByRole("button", { name: "Zoom In", exact: true }).click();
    result.afterPanZoom = await settledEndpoints(page);
    await clearSelection(page);
    await page.locator('.react-flow__edge[data-id="link"] .react-flow__edge-interaction').click();
    result.directSelection = await eventually(() => edge(page), value => value.selected && value.comets > 0, "Existing transparent SVG hit path must still select the edge");
    await clearSelection(page);
    result.cleared = await eventually(() => edge(page), value => !value.selected && !value.related && value.comets > 0, "Clearing selection must restore ambient feedback without stale focus");
    assert.equal(await page.locator("canvas.liuguang-overlay").count(), 1, "Clearing selection must not create per-edge canvases");
    await motion.click();
    await eventually(() => effects(page), value => !value.motion && value.drawnComets === 0 && !value.rafPending, "Motion off must stop comet work after the static repaint");
    const paused = (await effects(page)).drawCount; await page.waitForTimeout(180);
    assert.equal((await effects(page)).drawCount, paused, "Motion off must not leave a perpetual frame loop");
    await settledEndpoints(page); await motion.click();
    await eventually(() => edge(page), value => value.comets > 0, "Motion on must restore real feedback");
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    result.nativeAfterEmulation = await activity(page);
    const beforeBlur = await ownedState();
    // Public Electron APIs remove focus only from the owned hidden target.
    // backgroundThrottling=false/offscreen can still expose an active DOM;
    // disabling CDP focus emulation alone is not a native blur assertion.
    await ownedWindow.evaluate(window => { window.blur(); window.blurWebView(); });
    const started = Date.now(), deadline = started + 1200;
    let observed = await activity(page);
    while (observed.focused && !observed.hidden && Date.now() < deadline) {
      await page.waitForTimeout(60); observed = await activity(page);
    }
    const inactive = !observed.focused || observed.hidden;
    result.nativeInactiveProbe = {
      status: inactive ? "inactive-observed-awaiting-pause-check" : "environment-unavailable",
      method: "BrowserWindow.blur() and blurWebView() on application.browserWindow(page)",
      before: beforeBlur, after: await ownedState(), rendererAfter: observed, observedMilliseconds: Date.now() - started,
      backgroundThrottlingChanged: false, nativeWindowShownOrFocused: false, domEventsSynthesized: false,
    };
    if (inactive) {
      result.pausedMetrics = await eventually(() => effects(page), value => ["blurred", "hidden"].includes(value.pausedReason) && !value.rafPending && value.drawnComets === 0,
        "A genuinely inactive owned target must pause the engine");
      await page.waitForTimeout(180); assert.equal((await effects(page)).drawCount, result.pausedMetrics.drawCount);
      result.nativeInactiveProbe.status = "verified";
      report.checks.push("native owned-target inactive pause verified from actual DOM state and unchanged draw count");
    } else {
      result.nativeInactiveProbe.reason = "The owned offscreen target remains focused/visible after native blur; this environment did not exercise inactivity. Separate production-browser pause evidence is required.";
      report.unavailableProbes ??= [];
      report.unavailableProbes.push({ probe: "native owned-target inactive Canvas pause", ...result.nativeInactiveProbe });
    }
    result.activationScope = "Emulated owned offscreen target only; not evidence of native visible-window animation";
  } finally {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {});
    await cdp.detach(); await ownedWindow.dispose();
  }
  report.checks.push("single Canvas paints live feedback; true SVG endpoints, drag/pan/zoom sync, hit testing, related selection, clear-to-ambient and explicit motion-off pause verified");
}

const apiOn = (page, path, body, method = "POST") => page.evaluate(async ({ path, body, method }) => {
  const response = await fetch(path, { method: body === undefined ? "GET" : method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`); return response.json();
}, { path, body, method });
const viewport = page => page.locator(".react-flow__viewport").evaluate(element => { const matrix = new DOMMatrix(getComputedStyle(element).transform); return { x: matrix.m41, y: matrix.m42, zoom: matrix.a }; });
const nearViewport = (a, b) => ["x", "y", "zoom"].every(key => Math.abs(a[key] - b[key]) < .02);
const facts = graph => graph.nodes.filter(node => node.data.generatedFromNodeId === "persist-image").map(node => ({
  id: node.id, assetId: node.data.assetId, status: node.data.generatedStatus, runId: node.data.generatedFromRunId, outputIndex: node.data.generatedOutputIndex,
})).sort((a, b) => a.id.localeCompare(b.id));
async function assetHash(page, id) {
  const bytes = Buffer.from(await page.evaluate(async id => {
    const response = await fetch(`/api/assets/${id}/content`); if (!response.ok) throw new Error("Cannot read archived fake output");
    return [...new Uint8Array(await response.arrayBuffer())];
  }, id));
  return { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
async function verifyPersistence(page, expected, output, phase) {
  await page.goto(`${new URL(page.url()).origin}/canvas/${expected.canvasId}`);
  await page.locator('.react-flow__node[data-id="persist-image"]').waitFor();
  const current = await apiOn(page, `/api/canvas/${expected.canvasId}`);
  assert.deepEqual(current.graph.nodes.find(node => node.id === "persist-image").data.parameters, expected.parameters);
  assert.deepEqual(facts(current.graph), expected.results, "Reopen must preserve output identity, ordering, assets and terminal status");
  await eventually(() => viewport(page), actual => nearViewport(actual, expected.viewport), "Reopen must hydrate the saved viewport without auto-fit");
  await page.getByRole("button", { name: "打开 重开参数验收 模型与参数", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "重开参数验收 模型与参数", exact: true });
  assert.equal(await panel.getByRole("spinbutton", { name: "数量", exact: true }).inputValue(), "2");
  assert.equal(await panel.getByRole("combobox", { name: "质量", exact: true }).getAttribute("data-value"), "medium");
  assert.ok(nearViewport(await viewport(page), expected.viewport), "Opening the retained dock must not move the viewport");
  for (const result of expected.results) {
    assert.equal(await page.locator(`.react-flow__node[data-id="${result.id}"] .generated-result-node`).getAttribute("data-generated-status"), "succeeded");
    assert.deepEqual(await assetHash(page, result.assetId), expected.assets[result.assetId], "Original fake output bytes must survive reopen");
  }
  const motion = await settledSmokeScreenshot(page, { path: join(output, `smoke-canvas-persistence-${phase}.png`) });
  return { phase, canvasId: expected.canvasId, parameters: current.graph.nodes.find(node => node.id === "persist-image").data.parameters,
    viewport: await viewport(page), results: facts(current.graph), originalAssetsVerified: expected.results.length, screenshotMotion: motion };
}

/** Real local API + real UI, fake provider only. The tiny fake PNG is not an alpha/quality fixture. */
export async function prepareCanvasPersistence(page, output, report) {
  const created = await apiOn(page, "/api/canvas", { title: "图片参数视口结果重开验收", graph: { schemaVersion: 1,
    viewport: { x: 35, y: 45, zoom: .9 }, drawings: [], edges: [], nodes: [{ id: "persist-image", type: "workflow",
      position: { x: 200, y: 150 }, style: { width: 320, height: 245 }, data: { nodeType: "image-generation", label: "重开参数验收",
        provider: "fake", connectionId: "fake-default", model: "fake-image-v1", qualityMode: "custom",
        parameters: { size: "1536x1024", quality: "high", n: 1 }, parts: [{ type: "text", text: "离线 Fake 参数持久性验收" }],
        inputs: [{ id: "prompt", kind: "text", label: "提示词" }], outputs: [{ id: "images", kind: "image", label: "结果" }] } }] } });
  await page.goto(`${new URL(page.url()).origin}/canvas/${created.id}`);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await eventually(() => activity(page), value => value.focused && !value.hidden, "Persistence interaction requires the isolated emulated active target");
    await page.getByRole("button", { name: "打开 重开参数验收 模型与参数", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "重开参数验收 模型与参数", exact: true });
    await panel.getByRole("spinbutton", { name: "数量", exact: true }).fill("2");
    await panel.getByRole("spinbutton", { name: "数量", exact: true }).press("Tab");
    await panel.getByRole("combobox", { name: "质量", exact: true }).click();
    await page.getByRole("listbox", { name: "质量选项", exact: true }).locator('[role="option"][data-value="medium"]').click();
    const parameters = { size: "1536x1024", quality: "medium", n: 2 };
    await eventually(() => apiOn(page, `/api/canvas/${created.id}`), value => isDeepStrictEqual(value.graph.nodes[0].data.parameters, parameters), "Edited image parameters must reach the real saved graph");
    await page.getByRole("button", { name: "关闭 重开参数验收 参数", exact: true }).click();
    const point = await blank(page); await page.mouse.move(point.x, point.y); await page.mouse.down({ button: "middle" });
    await page.mouse.move(point.x + 72, point.y + 38, { steps: 12 }); await page.mouse.up({ button: "middle" });
    await page.getByRole("button", { name: "Zoom Out", exact: true }).click();
    await stableViewport(page);
    const moved = await viewport(page);
    assert.ok(!nearViewport(moved, created.graph.viewport), "A real pan/zoom must change the fixture viewport");
    await eventually(() => apiOn(page, `/api/canvas/${created.id}`), value => nearViewport(value.graph.viewport, moved), "Viewport must be saved before generation");
    await page.getByRole("button", { name: "打开 重开参数验收 模型与参数", exact: true }).click();
    const submitted = page.waitForResponse(response => new URL(response.url()).pathname === "/api/runs" && response.request().method() === "POST" && response.request().postDataJSON()?.canvasId === created.id);
    await panel.getByRole("button", { name: "运行 重开参数验收 节点", exact: true }).click();
    const response = await submitted; assert.ok(response.ok()); const run = await response.json();
    await eventually(() => apiOn(page, `/api/runs/${run.run.id}`), value => value.run.status === "succeeded", "Fake generation must actually finish", 30000);
    const saved = await eventually(() => apiOn(page, `/api/canvas/${created.id}`), value => facts(value.graph).length === 2 && facts(value.graph).every(result => result.assetId && result.status === "succeeded"), "Both generated output facts must reach the saved graph");
    assert.ok(nearViewport(saved.graph.viewport, moved), "Receiving results must not auto-fit the view");
    const expected = { canvasId: created.id, parameters, viewport: saved.graph.viewport, results: facts(saved.graph), assets: {}, fakeOnly: true };
    for (const result of expected.results) expected.assets[result.assetId] = await assetHash(page, result.assetId);
    await page.goto(new URL(page.url()).origin);
    report.canvasPersistence = { expected, closedReopened: await verifyPersistence(page, expected, output, "reopen"),
      interpretation: "Fake 1x1 PNG validates persistence only; separate real RGBA fixture owns format and alpha assertions", focusMode: "owned CDP emulation only" };
    return expected;
  } finally { await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {}); await cdp.detach(); }
}

export async function verifyCanvasPersistenceAfterRestart(page, expected, output, report) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    report.canvasPersistence.restarted = await verifyPersistence(page, expected, output, "restart");
  } finally { await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => {}); await cdp.detach(); }
  report.checks.push("real local fake image parameters, panned/zoomed viewport, both output identities and original bytes survive canvas reopen and desktop restart");
}
