import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AssetView } from "../components/types";
import { installNeuralFixture } from "./helpers/neural-fixture";

async function library(page: Page, conflict = false) {
  const fixture = await installNeuralFixture(page, { theme: "light", motion: false });
  const previews = await Promise.all(
    ["cinema-lake", "cinema-wuxia"].map((name) =>
      readFile(new URL("../public/creative/" + name + ".webp", import.meta.url)),
    ),
  );
  const rows: AssetView[] = Array.from({ length: 38 }, (_, i) => ({
    id: "review-" + (i + 1),
    kind: "image",
    name: "海报" + (i + 1) + ".webp",
    size: 12000,
    storageKey: "art-" + i,
    mimeType: "image/webp",
    createdAt: "2026-12-11T00:00:00Z",
    metadata: { runId: "offline-" + i },
  }));
  const reads: URLSearchParams[] = [];
  const reviews: { id: string; status: string; note: string; expectedRevision: number }[] = [];
  // Intercept the sole permitted local edit here. All other API calls fall through to the offline guard.
  await page.route(/\/api\/assets(?:[/?]|$)/, async (route) => {
    const request = route.request(),
      { hostname, pathname, searchParams } = new URL(request.url());
    if (!["localhost", "127.0.0.1"].includes(hostname)) return route.fallback();
    if (pathname === "/api/assets" && request.method() === "GET") {
      reads.push(searchParams);
      const query = searchParams.get("query") ?? "";
      const matches = rows.filter((asset) =>
        [asset.name, JSON.stringify(asset.metadata.imageDesignReview)].join(" ").includes(query),
      );
      const start = searchParams.get("cursor") === "page-two" ? 36 : 0;
      return route.fulfill({
        json: {
          items: matches.slice(start, start + 36),
          total: matches.length,
          nextCursor: matches.length > start + 36 ? "page-two" : null,
        },
      });
    }
    const [, id, operation] =
      pathname.match(/^\/api\/assets\/(review-\d+)\/(preview|content|design-review)$/) ?? [];
    const item = rows.find((asset) => asset.id === id);
    if (!item) return route.fallback();
    if (request.method() === "GET" && (operation === "preview" || operation === "content"))
      return route.fulfill({ body: previews[id === "review-1" ? 0 : 1], contentType: "image/webp" });
    if (request.method() !== "PATCH" || operation !== "design-review") return route.fallback();
    const draft = request.postDataJSON();
    reviews.push({ id, ...draft });
    if (conflict && reviews.length === 1) {
      item.metadata.imageDesignReview = { status: "candidate", note: "其他窗口", revision: 1 };
      return route.fulfill({ status: 409, json: { asset: item, error: "评审已在其他位置更新" } });
    }
    item.metadata.imageDesignReview = {
      status: draft.status,
      note: draft.note,
      revision: draft.expectedRevision + 1,
    };
    return route.fulfill({ json: item });
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/create");
  await page.getByRole("button", { name: "作品中心", exact: true }).click();
  const choose = (n: number) =>
    page.getByRole("button", { name: "选择比稿：海报" + n + ".webp", exact: true });
  const compare = page.getByRole("button", { name: /并排比稿/ });
  const dialog = page.getByRole("dialog", { name: "作品比稿" });
  await expect(choose(1)).toBeVisible();
  return {
    choose,
    compare,
    dialog,
    reads,
    reviews,
    check() {
      expect(
        reads.every(
          (params) =>
            params.get("paged") === "1" && params.get("limit") === "36" && params.get("mediaOnly") === "1",
        ),
      ).toBe(true);
      expect(fixture.mutations).toEqual([]);
      fixture.assertSafe();
    },
  };
}

test("作品中心跨页选择 2–4 张，统一缩放比稿后定稿，备注可检索", async ({ page }) => {
  const { choose, compare, dialog, reads, reviews, check } = await library(page);
  await expect(page.getByRole("button", { name: /^选择比稿：/ })).toHaveCount(36);
  expect(reads[0]?.get("historicalOnly")).toBe("1");
  await choose(1).click();
  await expect(compare).toBeDisabled();
  await page.getByRole("button", { name: "加载更多" }).click();
  await expect(choose(38)).toBeVisible();
  expect(reads.at(-1)?.get("cursor")).toBe("page-two");
  await expect(choose(1)).toHaveAttribute("aria-pressed", "true");
  await choose(38).click();
  await choose(37).click();
  await choose(36).click();
  await expect(choose(35)).toBeDisabled();
  for (const n of [37, 36])
    await page.getByRole("button", { name: "取消选择 海报" + n + ".webp", exact: true }).click();
  await expect(compare).toHaveText(/2\/4/);
  await compare.click();
  await expect(dialog.getByRole("article")).toHaveCount(2);
  const first = dialog.getByRole("article", { name: "海报1.webp", exact: true });
  const last = dialog.getByRole("article", { name: "海报38.webp", exact: true });
  await expect(first).toBeVisible();
  await expect(last).toBeVisible();
  await dialog.getByRole("button", { name: "150%", exact: true }).click();
  await expect(dialog.locator('[aria-label*="150% 原图大小"]')).toHaveCount(2);
  const note = "横版交付，保留人物构图";
  await last.getByLabel("评审状态").selectOption({ label: "定稿" });
  await last.getByLabel("评审备注").fill(note);
  await expect(first.getByLabel("评审状态")).toHaveValue("unreviewed");
  expect(reviews).toHaveLength(0);
  await last.getByRole("button", { name: "保存评审" }).click();
  await expect(last.getByText("已保存", { exact: true })).toBeVisible();
  if (process.env.STUDIO_EVIDENCE_DIR)
    await page.screenshot({ path: join(process.env.STUDIO_EVIDENCE_DIR, "creative-library-reviewed.png") });
  await dialog.getByRole("button", { name: "返回图片列表" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByLabel("搜索作品与素材").fill(note);
  await expect(page.getByRole("button", { name: /^选择比稿：/ })).toHaveCount(1);
  await expect(page.getByRole("article").filter({ hasText: "海报38.webp" })).toContainText("定稿");
  expect(reads.at(-1)?.get("query")).toBe(note);
  expect(reviews).toEqual([{ id: "review-38", status: "approved", note, expectedRevision: 0 }]);
  await page.getByRole("button", { name: "清空", exact: true }).click();
  await expect(compare).toHaveCount(0);
  await page.getByRole("button", { name: "全部素材", exact: true }).click();
  await expect(choose(1)).toBeVisible();
  expect(reads.at(-1)?.get("historicalOnly")).toBe("0");
  check();
});

test("作品评审遇到并发更新保留本地备注，经用户确认后才重试", async ({ page }) => {
  const { choose, compare, dialog, reviews, check } = await library(page, true);
  await choose(1).click();
  await choose(2).click();
  await compare.click();
  const first = dialog.getByRole("article", { name: "海报1.webp", exact: true });
  const note = "保留手写版标题";
  await first.getByLabel("评审状态").selectOption("approved");
  await first.getByLabel("评审备注").fill(note);
  await dialog.getByRole("button", { name: "返回图片列表" }).click();
  await dialog.getByRole("button", { name: "继续编辑评审" }).click();
  expect(reviews).toEqual([]);
  await first.getByRole("button", { name: "保存评审" }).click();
  await expect(first.getByRole("alert")).toContainText("其他位置更新");
  await expect(first.getByLabel("评审备注")).toHaveValue(note);
  expect(reviews).toHaveLength(1);
  await first.getByRole("button", { name: "重试保存" }).click();
  await expect(first.getByText("已保存", { exact: true })).toBeVisible();
  expect(reviews.map((item) => item.expectedRevision)).toEqual([0, 1]);
  expect(reviews[1]).toMatchObject({ id: "review-1", status: "approved", note });
  check();
});
