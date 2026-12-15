import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { AssetView } from "../../../components/types";
import { ImagePreview } from "./image-preview";
import { ImageConversionControls, OriginalImageDownloadButton } from "./image-download-controls";

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());
it("keeps original download direct and conversion choices out of that action", () => {
  const html = renderToStaticMarkup(createElement(OriginalImageDownloadButton, { assetId: "original", filename: "original.png" }));
  expect(html).toContain("下载原图");
  expect(html).not.toContain('role="dialog"');
  expect(html).not.toContain("aria-haspopup");
  expect(html).not.toContain("转换格式");
});
it("places explicit conversion in a region without a second modal or original format option", () => {
  const html = renderToStaticMarkup(createElement(ImageConversionControls, { assetId: "original", filename: "original.png", onBusyChange: vi.fn() }));
  expect(html).toContain('aria-label="图片格式转换"');
  expect(html).toContain("转换为 PNG");
  expect(html).toContain("画布原图保持不变");
  expect(html).not.toContain('role="dialog"');
  expect(html).not.toContain('value="original"');
});
it("previews the original without requesting download archival and keeps exactly one dialog", () => {
  const asset: AssetView = { id: "original", name: "透明原图.png", kind: "image", mimeType: "image/png", size: 20, storageKey: "original.png", metadata: {}, createdAt: "2026-11-16T00:00:00Z" };
  const html = renderToStaticMarkup(createElement(ImagePreview, { asset, onClose: vi.fn() }));
  expect(html).toContain('src="/api/assets/original/content"');
  expect(html).not.toContain("download=1");
  expect(html.match(/role="dialog"/gu)).toHaveLength(1);
  expect(html).toContain("下载原图");
  expect(html).toContain("转换为 PNG");
});
