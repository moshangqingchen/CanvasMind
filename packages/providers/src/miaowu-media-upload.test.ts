import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { uploadMiaowuMedia } from "./miaowu-media-upload.server.js";
import type { ProviderAssetInput } from "./contracts.js";
import { StaticConnectionResolver } from "./credentials.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";

const baseUrl = "https://api.miaowuai.store";
const connection = { id: "fixture", provider: "rest", baseUrl, apiKey: "test" };
const content = "/v1/dream/assets/3/content/fixture";
const image: ProviderAssetInput = { id: "pic", kind: "image", mimeType: "image/png", filename: "透明.png", data: new Uint8Array([137, 80, 78, 71, 0, 255]) };
const connector: RestConnectorConfig = {
  submit: { method: "POST", path: "/v1/images", bodyMode: "json", mappings: [
    { target: "/image_urls", source: { kind: "assets", assetKind: "image", select: "all" } },
  ] }, assetsRequirePublicUrls: true, output: { path: "$.url", kind: "image" },
};

describe("Miaowu original asset library", () => {
  it("submits the verified content URL through the selected image connector", async () => {
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith("/dream/assets")) {
        const file = (init!.body as FormData).get("file") as File;
        expect(file.name).toBe(image.filename);
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(image.data);
        return Response.json({ data: { url: content } });
      }
      if (String(url) === baseUrl + content) {
        expect(new Headers(init?.headers).has("authorization")).toBe(false);
        return new Response(image.data!, { headers: { "content-type": image.mimeType } });
      }
      expect(String(url)).toBe(baseUrl + "/v1/images");
      expect(JSON.parse(String(init!.body)).image_urls).toEqual([baseUrl + content]);
      return Response.json({ url: "https://media.example/output.png" });
    });
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([connection]), { config: connector, fetch: fetcher });
    await adapter.submit({ connectionId: connection.id, operation: "image.edit", prompt: "edit", model: "fixture", assets: [image], idempotencyKey: "fixture" });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("rejects a thumbnail or byte mismatch before using the result", async () => {
    for (const path of [content.replace("/content/", "/thumb/"), content]) {
      const fetcher = vi.fn<typeof fetch>(async (_url, init) => init?.method === "GET"
        ? new Response(new Uint8Array([1]), { headers: { "content-type": image.mimeType } })
        : Response.json({ data: { url: path } }));
      await expect(uploadMiaowuMedia(connection, [image], fetcher)).rejects.toMatchObject({ code: "MATERIAL_PREPARATION_FAILED" });
    }
  });

  it("resumes a large original from the acknowledged offset and preserves duplicate roles", async () => {
    const data = new Uint8Array(8 * 1024 * 1024 + 5);
    const digest = createHash("sha256").update(data).digest("hex");
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith("/uploads")) return Response.json({ data: { upload_id: digest, chunk_size: 1048576, offset: data.length - 5 } });
      if (init?.method === "PUT") {
        expect((init.body as Blob).size).toBe(5);
        return Response.json({ data: { offset: data.length } });
      }
      if (String(url).endsWith("/complete")) return Response.json({ data: { url: content } });
      return new Response(data, { headers: { "content-type": image.mimeType } });
    });
    const result = await uploadMiaowuMedia(connection, [{ ...image, data, role: "firstFrame" }, { ...image, data, role: "lastFrame" }], fetcher);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(result.map(asset => [asset.role, asset.url, asset.data])).toEqual([["firstFrame", baseUrl + content, undefined], ["lastFrame", baseUrl + content, undefined]]);
  });
});
