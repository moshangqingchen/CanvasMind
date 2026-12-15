import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import { OpenAIImageAdapter } from "./openai.js";
import type { ModelDescriptor, NormalizedRequest } from "./contracts.js";
import { applySecureSkillImageCapabilities, isSecureSkillGptImage, secureSkillImageParameterIssues, secureSkillImageParameters } from "./secure-skill-image-contract.js";
import { applyWeAIDocumentedImageContract, weAICurrentImageScope, weAIDocumentedImageIssues } from "./weai-current-image-contract.js";

const model = "gpt-image-2.6-sunburst";
const baseUrl = "https://token.secure-skill.com";
const request = (parameters: Record<string, unknown>): NormalizedRequest => ({ connectionId: "fixture", model, operation: "image.edit", prompt: "offline fixture", idempotencyKey: "offline-only", parameters,
  assets: [{ id: "first", kind: "image", mimeType: "image/png", url: "https://assets.example/original-alpha.png" },
    { id: "second", kind: "image", mimeType: "image/webp", url: "https://assets.example/second.webp" }] });
const config = (group = "44") => ({ baseUrl, accountKeyGroupId: group, scannedModelIds: [model] });

describe("November 11 supplier B contracts", () => {
  it.each(["4", "44", "62", "76"])("sends Secure2.6 GIF fields, max and original reference order for key group %s", async group => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: "success", data: { task_id: "original", status: "PENDING" } }));
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "fixture", provider: "openai", apiKey: "fixture", baseUrl, settings: config(group) }]), { fetch: fetcher });
    const input = request({ size: "816x816", quality: "max", output_format: "gif", frame_count: 6, frame_duration_ms: 2000, complexity: "high", n: 1 });
    const before = structuredClone(input);
    const task = await adapter.submit(input);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(String(fetcher.mock.calls[0]![0])).toBe(baseUrl + "/v1/images/async/generations");
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toMatchObject({ ...input.parameters, model, image: input.assets!.map(a => a.url) });
    expect(task).toMatchObject({ providerTaskId: "original", result: { secureSkillImage: true } });
    expect(input).toEqual(before);
  });

  it("keeps known model identity and exact key membership separate from undocumented aliases", () => {
    expect(isSecureSkillGptImage(config("62"), model)).toBe(true);
    expect(isSecureSkillGptImage({ ...config("62"), scannedModelIds: [] }, model)).toBe(false);
    expect(isSecureSkillGptImage(config("999"), model)).toBe(false);
    expect(isSecureSkillGptImage(config("62"), "gpt-image-2.6-star-swirl")).toBe(false);
  });

  it("preserves current2.5 custom pixels without importing GIF limits into stills", () => {
    for (const size of ["1920x1088", "256x3840", "3840x3840"]) {
      const p = { size, quality: "max" }, before = structuredClone(p);
      expect(secureSkillImageParameterIssues(config(), "gpt-image-2.5-flare", p)).toEqual([]);
      expect(secureSkillImageParameters("gpt-image-2.5-flare", p)).toMatchObject({ size });
      expect(p).toEqual(before);
    }
    for (const size of ["1920x1080", "240x256", "3856x256"])
      expect(secureSkillImageParameterIssues(config(), "gpt-image-2.5-flare", { size })).toContainEqual(expect.objectContaining({ path: "parameters.size" }));
  });

  it("rejects invalid GIF combinations before transport and keeps saved values", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "fixture", provider: "openai", apiKey: "fixture", baseUrl, settings: config() }]), { fetch: fetcher });
    for (const p of [{ output_format: "png", frame_count: 4 }, { output_format: "gif", frame_duration_ms: 2001 },
      { output_format: "gif", frame_count: 17 }, { output_format: "gif", size: "3840x3840", frame_count: 4 },
      { output_format: "gif", size: "512x512", frame_count: 4 }, { output_format: "gif", stream: false }]) {
      const input = request(p), before = structuredClone(input);
      await expect(adapter.submit(input)).rejects.toThrow();
      expect(input).toEqual(before);
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect(secureSkillImageParameterIssues(config(), model, { output_format: "gif", size: "816x816", frame_count: 16, n: 2 })).toEqual([]);
  });

  it("shows Secure2.6 documented max and GIF controls without replacing protected contracts", () => {
    const descriptor: ModelDescriptor = { id: model, name: model, operations: ["image.generate", "image.edit"] };
    const next = applySecureSkillImageCapabilities({ provider: "openai", config: config("62") }, descriptor);
    expect(next.parameters?.find(p => p.key === "quality")?.default).toBe("max");
    expect(next.parameters?.find(p => p.key === "frame_duration_ms")).toMatchObject({ min: 20, max: 2000 });
    expect(next.parameters?.find(p => p.key === "size")).toMatchObject({ allowCustomValue: true, min: 256, max: 3840, step: 16 });
    expect(next.metadata).toMatchObject({ imageContractGroupId: "62", imageSizeOptionsCompleteEnum: false });
    const protectedModel = { ...descriptor, metadata: { protocolEvidence: "paid-test" } };
    expect(applySecureSkillImageCapabilities({ provider: "openai", config: config() }, protectedModel)).toBe(protectedModel);
  });

  it("keeps We-AI's current adb group names and exact2.6 high ceiling", () => {
    const connection = { provider: "weai", config: { baseUrl: "https://asian-acc.we-token.cc/v1", accountKeyGroupId: "24" } };
    const descriptor: ModelDescriptor = { id: model, name: model, operations: ["image.generate"] };
    expect(weAICurrentImageScope(connection, model)).toMatchObject({ kind: "adobe", groupId: "24", image26: true });
    expect(weAICurrentImageScope({ ...connection, config: { baseUrl: connection.config.baseUrl, modelGroup: "生图-openai-adb-token计费" } }, model)?.groupId).toBe("24");
    expect(applyWeAIDocumentedImageContract(connection, descriptor).parameters?.find(p => p.key === "quality")?.default).toBe("high");
    expect(weAIDocumentedImageIssues(connection, request({ size: "2048x2048", quality: "max" }))).toContainEqual(expect.objectContaining({ path: "parameters.quality" }));
    expect(weAICurrentImageScope({ ...connection, config: { ...connection.config, accountKeyGroupId: "19" } }, model)).toBeUndefined();
  });
});
