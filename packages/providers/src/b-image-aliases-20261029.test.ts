import { describe, expect, it, vi } from "vitest";
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "203.0.113.10", family: 4 }] }));
import { OpenAIImageAdapter } from "./openai.js";
import { StaticConnectionResolver } from "./credentials.js";
import { applyUserImageQualityPresets } from "./user-image-quality-presets.js";
import { applyChentuAzTokenImageCapabilities, chentuAzImageDescriptor } from "./chentu-az.js";
import { resolveImageModelContract } from "./image-model-contract.js";
import type { ModelDescriptor } from "./contracts.js";

describe("new exact image aliases sampled 2026-10-29", () => {
  it.each(["gpt-image-2-4k", "gpt-image-2.5-4k"])("preserves the declared FriModel Images edit route and highest quality for %s", async model => {
    const fetcher = vi.fn(async () => Response.json({ data: [{ b64_json: Buffer.from("fixture").toString("base64") }] }));
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "fri", provider: "openai", apiKey: "test-key", baseUrl: "https://api.frimodel.com/v1", settings: { supplierKey: "frimodel", modelGroup: "codex_image" } }]), { fetch: fetcher });
    const quality = model.includes("2.5") ? "max" : "high";
    await adapter.submit({ connectionId: "fri", model, operation: "image.edit", prompt: "test", idempotencyKey: "offline", parameters: { size: "3840x2160", quality, output_format: "png" }, assets: [{ id: "ref", kind: "image", mimeType: "image/png", filename: "ref.png", data: new Uint8Array([137, 80, 78, 71]) }] });
    const call = vi.mocked(fetcher).mock.calls[0] as unknown as [unknown, RequestInit];
    expect(String(call[0])).toBe("https://api.frimodel.com/v1/images/edits");
    const body = call[1].body as FormData;
    expect(body.get("model")).toBe(model); expect(body.get("quality")).toBe(quality); expect(body.get("size")).toBe("3840x2160"); expect(body.get("image")).toBeInstanceOf(File);
  });
  it.each(["AZ-gpt-image-2.5-flare", "AZ-gpt-image-2.5-sunburst"])("keeps token-group quality for %s separate from historical low-only keys", async model => {
    const connection = { provider: "openai", config: { baseUrl: "https://tu.988236.xyz/v1", accountKeyGroup: "az渠道image系列token计费" } };
    const raw: ModelDescriptor = { id: model, name: model, operations: ["image.generate", "image.edit"],
      pricing: { kind: "token", currency: "CNY", inputPerMillion: 12.5, outputPerMillion: 75, confidence: "exact", checkedAt: "2026-10-29T08:00:00Z" } };
    const saved = JSON.parse(JSON.stringify(applyChentuAzTokenImageCapabilities(connection, raw))) as ModelDescriptor;
    const reopened = resolveImageModelContract(connection, saved);
    for (const descriptor of [saved, reopened]) {
      const sizes = descriptor.parameters?.find(p => p.key === "size");
      expect(sizes?.control).toBe("dimensions");
      for (const tier of ["1K", "2K", "4K"]) expect(sizes?.options?.some(option => option.label.startsWith(`${tier} ·`))).toBe(true);
      expect(descriptor.parameters?.find(p => p.key === "quality")?.default).toBe("max");
      expect(descriptor.metadata?.imageUserSizePresetSource).toBe("user-request");
      expect(descriptor.pricing).toEqual(raw.pricing);
    }
    const selectedSize = reopened.parameters!.find(p => p.key === "size")!.options!.find(option => option.label.startsWith("4K · 16:9 ·"))!.value;
    const fetcher = vi.fn(async () => Response.json({ data: [{ b64_json: Buffer.from("fixture").toString("base64") }] }));
    const adapter = new OpenAIImageAdapter(new StaticConnectionResolver([{ id: "ct", provider: "openai", apiKey: "test-key", baseUrl: "https://tu.988236.xyz/v1", settings: { supplierKey: "chentu", modelGroup: "az渠道image系列token计费" } }]), { fetch: fetcher });
    await adapter.submit({ connectionId: "ct", model, operation: "image.generate", prompt: "test", idempotencyKey: "offline", parameters: { size: selectedSize, quality: "max", output_format: "png" } });
    const call = vi.mocked(fetcher).mock.calls[0] as unknown as [unknown, RequestInit];
    expect(String(call[0])).toBe("https://tu.988236.xyz/v1/images/generations");
    expect(JSON.parse(String(call[1].body))).toMatchObject({ model, size: "3840x2160", quality: "max" });
    const preset = applyUserImageQualityPresets({ id: model, name: model, operations: ["image.generate"], metadata: { protocol: "openai-images" } });
    expect(preset.parameters?.find(p => p.key === "quality")?.default).toBe("max");
    const old = applyUserImageQualityPresets(chentuAzImageDescriptor(model, "image2官key生图")!);
    expect(old.parameters?.find(p => p.key === "quality")?.options?.map(o => o.value)).toEqual(["low"]);
  });
  it("does not transfer the token-group presets to another identity or override a manual/paid protocol", () => {
    const model: ModelDescriptor = { id: "AZ-gpt-image-2.5-flare", name: "AZ", operations: ["image.generate"] };
    const config = { baseUrl: "https://tu.988236.xyz/v1", accountKeyGroup: "az渠道image系列token计费" };
    for (const connection of [
      { provider: "rest", config },
      { provider: "openai", config: { ...config, accountKeyGroupId: "another-stable-id" } },
      { provider: "openai", config: { ...config, accountKeyGroup: "image2官key生图" } },
      { provider: "openai", config: { ...config, baseUrl: "https://another.example/v1" } },
      { provider: "openai", config: { ...config, baseUrl: "https://tu.988236.xyz/custom/v1" } },
      { provider: "openai", config: { ...config, manualProtocol: true } },
    ]) expect(applyChentuAzTokenImageCapabilities(connection, model)).toBe(model);
    for (const metadata of [{ source: "paid-test" }, { source: "manual" }, { protocol: "custom-json" }]) {
      const protectedModel = { ...model, metadata };
      expect(applyChentuAzTokenImageCapabilities({ provider: "openai", config }, protectedModel)).toBe(protectedModel);
    }
  });
});
