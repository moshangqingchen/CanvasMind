import React, { type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { downloadAssetPreferLocal } from "../../../lib/asset-download";
import { ImageConversionControls, OriginalImageDownloadButton } from "./image-download-controls";

const { writes } = vi.hoisted(() => ({ writes: [] as unknown[] }));
vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  useId: () => "download-error",
  useState: (initial: unknown) => [initial, (next: unknown) => writes.push(next)],
}));
vi.mock("../../../lib/asset-download", () => ({ downloadAssetPreferLocal: vi.fn() }));
beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { writes.length = 0; vi.mocked(downloadAssetPreferLocal).mockReset(); });

function action(node: ReactNode): () => Promise<void> {
  if (!React.isValidElement(node)) throw new Error("Download action was not found");
  const element = node as ReactElement<{ onClick?: () => Promise<void>; children?: ReactNode }>;
  if (element.type === "button" && element.props.onClick) return element.props.onClick;
  for (const child of React.Children.toArray(element.props.children)) {
    try { return action(child); } catch { /* Continue through presentational children. */ }
  }
  throw new Error("Download action was not found");
}

it("shows an original-download fallback when the rejected Error has an empty message", async () => {
  vi.mocked(downloadAssetPreferLocal).mockRejectedValueOnce(new Error(""));
  await action(OriginalImageDownloadButton({ assetId: "original", filename: "original.png" }))();
  expect(downloadAssetPreferLocal).toHaveBeenCalledWith("original", "original.png", "original");
  expect(writes).toContain("原图下载失败，请重试");
});

it("shows a conversion fallback and clears busy state when the rejected Error has an empty message", async () => {
  vi.mocked(downloadAssetPreferLocal).mockRejectedValueOnce(new Error(""));
  const onBusyChange = vi.fn();
  await action(ImageConversionControls({ assetId: "original", filename: "original.png", onBusyChange }))();
  expect(downloadAssetPreferLocal).toHaveBeenCalledWith("original", "original.png", "png");
  expect(writes).toContain("图片转换失败，请重试");
  expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
});
