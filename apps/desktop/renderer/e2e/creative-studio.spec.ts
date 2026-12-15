import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { installNeuralFixture } from "./helpers/neural-fixture";

for (const theme of ["dark","light"] as const) {
  test(`创作台 · ${theme} 最大化及收起侧栏后内容随工作区伸展，缩回窄屏保留草稿`, async ({ page }) => {
    const fixture = await installNeuralFixture(page, { theme, motion: false });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1420, height: 910 });
    await page.goto("/create");
    await expect(page.getByRole("link", { name: "秋日品牌视觉", exact:true })).toBeVisible();
    const main = page.getByRole("main");
    const prompt = main.getByRole("textbox", { name: "创作提示词" });
    const draft = "  保留这行前后的空格\n以及第二行  ";
    await prompt.fill(draft);
    await expect(main.getByRole("button", { name: "生成", exact:true })).toBeEnabled();

    async function checkLayout(width: number, height: number, state: string) {
      await page.setViewportSize({ width, height });
      await expect(prompt).toHaveValue(draft);
      await expect.poll(() => main.evaluate((area, maximized) => {
        const issues: string[] = [];
        const frame = area.getBoundingClientRect();
        const right = frame.left + area.clientWidth;
        const form = area.querySelector<HTMLFormElement>('form[aria-label="创作输入区"]')!;
        const shortcuts = area.querySelector<HTMLElement>('[aria-label="继续上次创作"]')!;
        const gallery = area.querySelector<HTMLElement>('[aria-label="灵感图库"]')!;
        for (const el of [document.documentElement, area, form, shortcuts, gallery]) {
          if (el.scrollWidth > el.clientWidth + 1) issues.push(`${el.ariaLabel || el.tagName} 横向溢出`);
        }

        // Measure the cards themselves. A full-width shell with capped inner grids must fail.
        function checkSpan(label: string, elements: Element[], minimum: number) {
          const rects = elements.map(el => el.getBoundingClientRect());
          const leftEdge = Math.min(...rects.map(r => r.left));
          const rightEdge = Math.max(...rects.map(r => r.right));
          if (!rects.length || rects.some(r => !r.width || !r.height) ||
              leftEdge < frame.left - 1 || rightEdge > right + 1 ||
              rightEdge - leftEdge < area.clientWidth * minimum) {
            issues.push(`${label} [${leftEdge}, ${rightEdge}]，工作区 [${frame.left}, ${right}]`);
          }
        }
        checkSpan("最近画布", Array.from(shortcuts.querySelectorAll("a,button")), maximized ? .85 : 0);
        for (const el of shortcuts.querySelectorAll("[data-project-cover]")) {
          const art = el.getBoundingClientRect(), holder = el.parentElement!.getBoundingClientRect();
          if (art.height > holder.height+1 || art.width > holder.width+1) issues.push("封面超出缩略图");
        }
        checkSpan("灵感图库", Array.from(gallery.querySelectorAll("article")), .85);
        checkSpan("创作输入区", [form], maximized ? .7 : 0);
        const box = form.getBoundingClientRect();
        if (box.top < frame.top - 1 || box.bottom > frame.bottom + 1 ||
            box.bottom > shortcuts.getBoundingClientRect().top || shortcuts.getBoundingClientRect().bottom > gallery.getBoundingClientRect().top) {
          issues.push("输入区被裁切或与下方内容重叠");
        }
        for (const el of form.querySelectorAll("textarea,button")) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (!el.contains(hit) || r.left < box.left - 1 || r.right > box.right + 1 ||
              r.top < box.top - 1 || r.bottom > box.bottom + 1) {
            issues.push(`${el.ariaLabel || el.textContent} 被遮挡或超出创作输入区`);
          }
        }
        return issues;
      }, width === 2560), { message: `${width}×${height} · ${state}` }).toEqual([]);
      const dir = process.env.STUDIO_EVIDENCE_DIR;
      if (dir) await page.screenshot({ path: join(dir, `creative-${theme}-${width}-${state}.png`) });
    }

    await checkLayout(1420, 910, "expanded");
    await checkLayout(1920, 1080, "expanded");
    await checkLayout(2560, 1376, "expanded");
    const expandedWidth = await main.evaluate(el => el.clientWidth);
    await page.getByRole("button", { name: "收起侧栏", exact: true }).click();
    await expect.poll(() => main.evaluate(el => el.clientWidth)).toBeGreaterThan(expandedWidth);
    await checkLayout(2560, 1376, "collapsed");
    await checkLayout(390, 844, "narrow");
    await checkLayout(1420, 910, "collapsed");
    await page.getByRole("button", { name: "展开侧栏", exact: true }).click();
    await checkLayout(1420, 910, "restored");
    expect(fixture.mutations).toEqual([]);
    fixture.assertSafe();
  });

  test("创作台 · "+theme+" 插画、生成工具栏及窄屏入口可见", async ({page}) => {
    const fixture = await installNeuralFixture(page,{theme, motion:true});
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.goto("/create");
    await expect(page.getByRole("region",{name:"继续上次创作"})).toBeVisible();
    await page.getByRole("button",{name:"模板与技能",exact:true}).click();
    const shortcuts = page.getByRole("region",{name:"快捷创作"});
    await expect(shortcuts.locator("img")).toHaveCount(4);
    await expect(page.locator("[data-character], [data-neural-mascot]")).toHaveCount(0);
    await expect.poll(() => shortcuts.locator("img").evaluateAll(images =>
      images.every(img => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
    await expect(page.getByRole("link",{name:"秋日品牌视觉", exact:true})).toBeVisible();
    await page.getByRole("button",{name:"创作",exact:true}).click();
    const errors:string[] = [];
    page.on("pageerror",e=>errors.push(e.message));
    for (const [width,height] of [[1420,910],[1024,700],[390,844],[320,640]] as const) {
      await page.setViewportSize({width,height});
      await expect(page.getByRole("button",{name:"生成",exact:true})).toBeVisible();
      await expect.poll(()=>page.getByRole("main").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      const dir = process.env.STUDIO_EVIDENCE_DIR;
      if(dir) {
        await page.waitForTimeout(350);
        await page.screenshot({path:join(dir,"creative-"+theme+"-"+width+".png")});
      }
    }
    await page.getByRole("button",{name:"打开创作导航"}).click();
    await page.getByRole("button",{name:"模板与技能",exact:true}).click();
    await shortcuts.getByRole("button",{name:"视频创作"}).click();
    await expect(page.getByRole("button",{name:"选择创作类型"})).toContainText("视频");
    await page.getByRole("button",{name:"打开创作导航"}).click();
    await page.getByRole("button",{name:"模板与技能",exact:true}).click();
    await shortcuts.getByRole("button",{name:"图片创作"}).click();
    await expect(page.getByRole("button",{name:"选择创作类型"})).toContainText("图片");
    expect(errors).toEqual([]);
    fixture.assertSafe();
  });
}

test("快速跳转保留草稿，画布置顶及收藏灵感在刷新后恢复", async ({page})=>{
  const fixture = await installNeuralFixture(page);
  await page.goto("/create");
  const prompt=page.getByRole("textbox",{name:"创作提示词"});
  await prompt.fill("  草稿第一行\n第二行  ");
  await page.keyboard.press("Control+k");
  const box=page.getByRole("combobox",{name:"搜索画布、功能和模板"});
  await box.fill("我的画布");
  await box.press("Enter");
  const pin=page.getByRole("button",{name:"置顶画布：秋日品牌视觉"});
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"创作",exact:true}).click();
  await expect(prompt).toHaveValue("  草稿第一行\n第二行  ");
  const heart = page.getByRole("button",{name:"收藏灵感：一剑入江湖"});
  await heart.focus();
  await heart.click();
  await page.reload();
  await page.getByRole("button",{name:/我的收藏/}).click();
  await expect(heart).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("button",{name:/查看灵感：/})).toHaveCount(1);
  await page.getByRole("tab",{name:"画布"}).click();
  await expect(pin).toHaveAttribute("aria-pressed","true");
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("连接板块检索保存的完整型号，不访问扫描或测试接口", async ({page})=>{
  const fixture=await installNeuralFixture(page);
  await page.goto("/create");
  await page.getByRole("button",{name:"模型中心",exact:true}).click();
  await page.getByLabel("搜索连接和型号").fill("fixture-image-2.5-4k");
  await expect(page.getByRole("region",{name:"连接详情"})).toContainText("fixture-image-2.5-4k");
  const dir=process.env.STUDIO_EVIDENCE_DIR;
  if(dir) await page.screenshot({path:join(dir,"connections.png")});
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("选择历史音频后返回创作栏，可移除并再次添加",async({page})=>{
  const fixture=await installNeuralFixture(page);
  const file={id:"studio-wind",name:"风声.wav",kind:"audio",mimeType:"audio/wav",metadata:{runId:"r"},size:2048,storageKey:"wind",createdAt:"2026-12-10T10:00:00Z"};
  await page.route("**/api/assets?paged=1*",route=>route.fulfill({json:{items:[file],total:1,nextCursor:null}}));
  await page.goto("/create");
  const input=page.getByRole("textbox",{name:"创作提示词"});
  await input.fill("保持原文");
  for (let i=0;i<2;i++) {
    await page.getByRole("button",{name:"作品中心"}).click();
    await page.getByRole("button",{name:"音频",exact:true}).click();
    await page.getByRole("button",{name:"用作参考：风声.wav"}).click();
    await expect(input).toHaveValue("保持原文");
    const refs=page.getByRole("list",{name:"已选参考素材"});
    await expect(refs).toContainText("风声.wav");
    await refs.getByRole("button",{name:/移除|删除/}).click();
    await expect(refs).toHaveCount(0);
  }
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("画布草稿选模板和作品后仍然只保存，不触发生成", async ({ page }) => {
  const fixture = await installNeuralFixture(page, {theme:"dark", motion:false});
  for (const connection of fixture.connections.filter(item => item.provider === "openai")) {
    connection.config = {...connection.config, modelCatalogModels:[
      { id:"fixture-image-2.5-4k", name:"测试图片模型", operations:["image.generate","image.edit"],
        inputKinds:["text","image"], outputKinds:["image"] },
    ]};
  }
  const file = { id:"art-preview", name:"成品.png", kind:"image", mimeType:"image/png", metadata:{runId:"old"}, size:20,
    storageKey:"art", createdAt:"2026-12-11T01:00:00Z" };
  const calls:string[] = [];
  await page.route("**/api/assets?paged=1*", route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("limit")).toBe("36");
    return route.fulfill({ json:{ items:[file],total:1,nextCursor:null } });
  });
  await page.route("**/api/**", route => {
    const request=route.request();
    if(request.method()==="GET") return route.fallback();
    calls.push(new URL(request.url()).pathname);
    return route.fulfill({status:422,json:{error:"离线保存拦截"}});
  });
  await page.goto("/create");
  await page.getByRole("tab",{name:"画布",exact:true}).click();
  const input=page.getByRole("textbox",{name:"创作提示词"});
  await input.fill("原稿不覆盖");
  await page.locator("form").getByRole("button",{name:"技能",exact:true}).click();
  await page.getByRole("button",{name:/产品视觉/}).click();
  await expect(input).toHaveValue(/^原稿不覆盖\n为这款产品/);
  await expect(page.getByRole("button",{name:"创建画布",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"作品中心",exact:true}).click();
  await page.getByRole("button",{name:"用作参考：成品.png"}).click();
  await expect(page.getByRole("list",{name:"已选参考素材"})).toContainText("成品.png");
  await expect(page.getByText("仅保存工作流，不提交生成")).toBeVisible();
  await input.press("Control+Enter");
  await expect.poll(() => calls).toEqual(["/api/canvas"]);
  await expect(input).toHaveValue(/^原稿不覆盖/);
  expect(fixture.mutations).toEqual([]);
  fixture.assertSafe();
});

test("任务中心只读取摘要，可按状态定位到原画布",async({page})=>{
  const fixture=await installNeuralFixture(page);
  await page.route("**/api/creative/activity",route=>route.fulfill({json:{tasks:[
    {owner:"item1",type:"canvas",title:"待定海报",id:"a",status:"needs_attention",createdAt:"2026-12-11T01:00:00Z"},
    {owner:"item2",type:"thread",title:"已完成短片",id:"b",status:"succeeded",createdAt:"2026-12-11T01:00:00Z"},
  ]}}));
  await page.goto("/create");
  await page.getByRole("button",{name:"任务中心",exact:true}).click();
  await expect(page.getByText("已完成短片")).toBeVisible();
  await page.getByRole("button",{name:"待核对",exact:true}).click();
  await expect(page.getByText("已完成短片")).toBeHidden();
  await expect(page.getByRole("link",{name:/待定海报/})).toHaveAttribute("href","/canvas/item1");
  fixture.assertSafe();
});
