import { afterEach, expect, it, vi } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import { encryptSecret } from "@super-canvas/providers";
import { RunService } from "../src/service.js";
import type { ObjectStorage } from "@super-canvas/storage";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("validates current same-ID media through the real runtime resolver without rewriting archived text or submitting", async () => {
  vi.stubEnv("MASTER_KEY", "scope-runtime-isolated-fixture");
  const network = vi.fn(() => { throw new Error("No provider request is authorized by this regression"); });
  vi.stubGlobal("fetch", network);
  const repository = new MemoryRepository();
  const old = { id: "gpt-image-1", name: "Archived text", operations: [], outputKinds: ["text"],
    metadata: { outputKindsSource: "declared" } };
  const current = { id: old.id, name: "Current image", operations: ["image.generate"], outputKinds: ["image"],
    metadata: { outputKindsSource: "declared", operationsSource: "declared", protocol: "openai-images" } };
  await repository.saveConnection({ id: "scope-current", name: "Offline scope fixture", provider: "openai",
    encryptedSecret: encryptSecret("fixture-only", "scope-runtime-isolated-fixture"), config: {
      baseUrl: "https://scope-runtime.invalid/v1", modelScanStatus: "live", scannedModelIds: [old.id],
      modelCatalogModels: [old], modelScopeCurrentModels: [current],
    } });
  const before = JSON.stringify(await repository.getConnection("scope-current"));
  const unused = vi.fn(async () => { throw new Error("Validation must not read or write assets"); });
  const storage = { get: unused, put: unused } as ObjectStorage;
  const adapter = new RunService({ repository, storage }).adapters().get("openai")!;
  const result = await adapter.validate({ connectionId: "scope-current", operation: "image.generate", model: old.id,
    prompt: "offline validation only", parameters: { size: "1024x1024", quality: "medium", n: 1 }, idempotencyKey: "never-submit" });
  expect(result).toEqual({ valid: true, issues: [] });
  expect(JSON.stringify(await repository.getConnection("scope-current"))).toBe(before);
  expect(network).not.toHaveBeenCalled();
  expect(unused).not.toHaveBeenCalled();
});
