import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "./helpers/canvas-offline-test";

async function openEmpty(page: Page, request: APIRequestContext) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/providers", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/runs", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  const response = await request.post("/api/canvas", {
    data: {
      title: `空白画布验收 · 很长的项目名称也不应遮住操作按钮 ${crypto.randomUUID()}`,
      graph: {
        schemaVersion: 1,
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [],
        edges: [],
      },
    },
  });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  await page.goto(`/canvas/${id}`);
  const welcome = page.getByRole("heading", { name: "新建你的画布" });
  await expect(welcome).toBeVisible();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const graph = async () =>
    (await (await request.get(`/api/canvas/${id}`)).json()).graph;
  return { button, graph, welcome };
}

test("新增提示词不写入示例内容，侧栏焦点下支持撤销重做，连续新增只选中新节点", async ({
  page,
  request,
}) => {
  const { button, graph, welcome } = await openEmpty(page, request);
  const add = button("新建提示词节点");
  await add.click();
  await expect
    .poll(async () => (await graph()).nodes[0]?.data.parts)
    .toEqual([{ type: "text", text: "" }]);
  await expect(add).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(welcome).toBeVisible();
  await page.keyboard.press("Control+y");
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await page.locator(".node-head").first().click();
  const previous = await page
    .locator(".react-flow__node.selected")
    .getAttribute("data-id");
  await add.click();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);
  await expect(page.locator(".react-flow__node.selected")).not.toHaveAttribute(
    "data-id",
    previous!,
  );
});

test("画笔模式与仅含笔迹的画布不显示空状态，适应画布可定位笔迹", async ({
  page,
  request,
}) => {
  const { button, graph, welcome } = await openEmpty(page, request);
  await button("画笔模式").click();
  await expect(welcome).toHaveCount(0);
  await page.mouse.move(580, 340);
  await page.mouse.down();
  await page.mouse.move(710, 436, { steps: 12 });
  await page.mouse.up();
  await button("抓手模式").click();
  await expect.poll(async () => (await graph()).drawings?.length).toBe(1);
  await expect(welcome).toHaveCount(0);
  await button("Fit View").click();
  await expect
    .poll(async () =>
      parseInt(await page.locator(".canvas-zoom-value").innerText()),
    )
    .toBeGreaterThan(100);
  await button("撤销").click();
  await expect(welcome).toBeVisible();
});

test("侧栏关闭后焦点归位，排序菜单可随窗口缩放并保留画笔模式", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { button } = await openEmpty(page, request);
  for (const name of ["打开画布列表", "打开节点与素材库"]) {
    const trigger = button(name);
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-pressed", "false");
    await expect(trigger).toBeFocused();
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await button("画笔模式").click();
  const sort = button("排列顺序");
  await sort.click();
  await page.setViewportSize({ width: 360, height: 320 });
  await expect(page.getByRole("menu", { name: "排列顺序" })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    page.getByRole("menuitemradio", { checked: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("menuitemradio", { checked: false }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sort).toBeFocused();
  await expect(sort).toHaveAttribute("aria-expanded", "false");
  await expect(button("画笔模式")).toHaveAttribute("aria-pressed", "true");
});
