import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import { AutoInterfaceAdapter } from "./auto-interface-adapter.js";
import { cangyuanCurrentModel, cangyuanCurrentTransport } from "./cangyuan-current-models.js";
import { cangyuanTopazIssues, withTopazParameters } from "./cangyuan-topaz.js";
import type { NormalizedRequest } from "./contracts.js";

const baseUrl = "https://ai.cangyuansuanli.cn";
const image = { id: "img", kind: "image" as const, mimeType: "image/jpeg", width: 1920, height: 1080, url: "https://media.example/original.jpg" };
const video = { id: "video", kind: "video" as const, mimeType: "video/mp4", url: "https://media.example/original.mp4" };
const ids = ["topaz-upscale-precision", "topaz-upscale-generative", "topaz-sharpen", "topaz-denoise", "topaz-video-upscale"];
function request(id: string, parameters: Record<string, unknown> = {}): NormalizedRequest {
  const isVideo = id === "topaz-video-upscale";
  return { model: id, connectionId: "c", idempotencyKey: "local", operation: isVideo ? "video.generate" : "image.edit",
    prompt: "", assets: [isVideo ? video : image], parameters };
}
function adapter(id: string, group: string, members: string[] = [id]) {
  const model = cangyuanCurrentModel({ id, name: id, operations: [] });
  const native = cangyuanCurrentTransport(id)!;
  const connector: RestConnectorConfig = { ...native, submit: native.submit!, output: native.output!, allowedHosts: ["ai.cangyuansuanli.cn"],
    models: [model], restrictModels: true, modelOverrides: { [id]: native } };
  const resolver = new StaticConnectionResolver([{ id: "c", apiKey: "offline", provider: "rest", baseUrl, settings: {
    accountKeyGroup: group, modelGroup: group, modelScanStatus: "live", scannedModelIds: members, connector, modelCatalogModels: [model] } }]);
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ id: "task-42", status: "queued" }));
  const rest = new GenericRestAdapter(resolver, { fetch: fetcher });
  return { client: new AutoInterfaceAdapter(resolver, rest, { fetch: fetcher }), fetcher };
}

describe("Cangyuan Topaz post-processing using source media", () => {
  it.each(ids)("submits only documented fields and polls the original job for %s", async id => {
    const isVideo = id === "topaz-video-upscale";
    const { client, fetcher } = adapter(id, isVideo ? "VIDEO" : "IMAGE");
    const p = id === "topaz-upscale-precision" ? { upscale_factor: 1.5, face_enhancement: false, output_format: "png" } :
      id === "topaz-upscale-generative" ? { upscale_factor: "4" } : isVideo ? { upscale_factor: "3", target_fps: "60" } : {};
    const input = request(id, p);
    expect((await client.validate(input)).issues).toEqual([]);
    const receipt = await client.submit(input);
    const route = isVideo ? "/v1/videos" : "/v1/images/generations";
    expect(String(fetcher.mock.calls[0]![0])).toBe(baseUrl + route);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ model: id, ...p,
      ...(isVideo ? { video_url: video.url } : { image_url: image.url, source_megapixels: 2.0736 }),
      ...(id.startsWith("topaz-upscale-") ? { output_megapixels: 2.0736 * Number(p.upscale_factor) ** 2 } : {}) });
    const url = "https://media.example/result." + (isVideo ? "mp4" : "png");
    fetcher.mockResolvedValueOnce(Response.json({ id: "task-42", status: "completed",
      ...(isVideo ? { metadata: { url } } : { data: [{ url }] }) }));
    const done = await client.poll(receipt);
    expect(String(fetcher.mock.calls[1]![0])).toBe(baseUrl + route + "/task-42");
    expect((await client.extractOutputs(done.result)).map(item => item.url)).toEqual([url]);
  });
  it("keeps false and fractional precision factors, rejects mismatches, stale fields, other roles and model-specific bounds", () => {
    const req = request(ids[0]!, { upscale_factor: 1.5, face_enhancement: false });
    expect(withTopazParameters(req).parameters).toMatchObject({ output_megapixels: 2.0736 * 2.25, face_enhancement: false });
    for (const changed of [{ ...req, prompt: "x" }, { ...req, assets: [image, image] }, { ...req, assets: [{ ...image, role: "mask" as const }] },
      request(ids[0]!, { source_megapixels: 513 }), request(ids[0]!, { size: "4K" }), request(ids[1]!, { upscale_factor: 4 }),
      request(ids[2]!, { upscale_factor: 2 }), { ...request(ids[4]!), assets: [image] }, request(ids[4]!, { target_fps: 60 })]) {
      expect(cangyuanTopazIssues(changed).length).toBeGreaterThan(0);
    }
    expect(cangyuanTopazIssues({ ...req, assets: [{ ...image, width: undefined, height: undefined }] }).map(row => row.path)).toContain("parameters.source_megapixels");
  });
  it("requires the current Key's exact membership and group before a supplier call", async () => {
    for (const setup of [adapter(ids[4]!, "IMAGE"), adapter(ids[4]!, "VIDEO", [])]) {
      expect((await setup.client.validate(request(ids[4]!))).valid).toBe(false);
      expect(setup.fetcher).not.toHaveBeenCalled();
    }
  });
});
