import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MemoryRepository } from "@super-canvas/db";
import { discoverSupplierCatalog, type ModelDescriptor } from "@super-canvas/providers";
import { collectTk1688CatalogRead } from "./tk1688-catalog";
import { createCatalogPipelineService } from "./catalog-pipeline-service";

// Exact public rows sampled on 11/11; no generated media or account secret.
const media = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/tk1688-selfop-20261111.json", import.meta.url), "utf8"));
const at = "2026-11-11T11:00:00.000Z";
const market = () => ({ ...media, padding: "x".repeat(6 * 1024 * 1024) });
const status = { success: true, data: { payment_fx_rate_cny_per_usd: 6.8896 } };
const full = JSON.parse(readFileSync(new URL("./fixtures/tk1688-full-market-key-20261111.json", import.meta.url), "utf8"));

describe("Tk installed refresh gaps from complete current public source", () => {
  it("reads the complete >6MiB marketplace in both supplier discovery and the pipeline loader", async () => {
    const calls: string[] = [];
    const fetcher: typeof fetch = async (url, init) => {
      expect(init?.method).toBe("GET");expect(init?.headers).toBeUndefined();calls.push(String(url));
      if (String(url).endsWith("/api/marketplace/listings")) return Response.json(market());
      if (String(url).endsWith("/api/status")) return Response.json(status);
      return Response.json({ error: "fixture-account-unavailable" }, { status: 401 });
    };
    const source = await collectTk1688CatalogRead("marketplace", { fetch: fetcher, checkedAt: at });
    expect(source.complete).toBe(true);expect(source.models).toHaveLength(33);
    const result = await discoverSupplierCatalog({ siteUrl: "https://tk1688.com", apiUrl: "https://api.tk1688.com/v1", kind: "newapi" }, fetcher);
    expect(result).toMatchObject({ status: "live", complete: false });
    expect(result.groups[0]?.models).toHaveLength(33);
    expect(result.groups[0]?.models.find(model => model.id === "dreamina-gpt-image-2-5-flare-4k")?.metadata?.tk1688Parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: "resolution" }), expect.objectContaining({ key: "quality" })]));
    expect(calls).toContain("https://tk1688.com/api/marketplace/listings");
  });

  it("publishes all 33 exact self-operated Key IDs, controls and tariffs despite missing account credentials", async () => {
    const repository = new MemoryRepository();
    const supplier = await repository.saveSupplier({ id: "tk-selfop", name: "Tk", supplierKey: "tk1688", kind: "newapi",
      siteUrl: "https://tk1688.com", apiUrl: "https://api.tk1688.com/v1", scanStatus: "unauthorized", scanComplete: false,
      state: { version: 1, revision: 1, visibility: "visible", sourceId: "tk-source", fingerprint: "fixture", history: [] }, catalog: { groups: [] } });
    const ids = media.data.items.map((row: { alias: string }) => row.alias);
    const connection = await repository.saveConnection({ id: "tk-selfop-key", name: "Default", provider: "openai", encryptedSecret: "fixture-only",
      config: { supplierId: supplier.id, supplierSourceId: "tk-source", supplierKey: "tk1688", baseUrl: supplier.apiUrl,
        accountKeyGroup: "default", modelGroup: "default", usage: "canvas", modelScanStatus: "live", scannedModelIds: [], defaultModel: ids[0] } });
    let now = Date.parse(at);
    const fetcher: typeof fetch = async (url, init) => {
      expect(init?.method ?? "GET").toBe("GET"); now += 2_000;
      if (String(url) === supplier.apiUrl + "/models") return Response.json({ data: ids.map((id: string) => ({ id })) });
      if (String(url).endsWith("/api/marketplace/listings")) return Response.json(market());
      if (String(url).endsWith("/api/status")) return Response.json(status);
      return Response.json({}, { status: 401 });
    };
    const service = createCatalogPipelineService({ repository, environment: {}, sessionStartedAt: now - 60_000,
      clock: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined }, random: () => .5,
      readers: async () => ({ apiKey: "fixture-only", fetchFor: spec => spec.authScope.kind === "site-account" ? undefined : fetcher }) });
    try {
      await service.run(connection.id, { observationCycleId: "all-selfop", revision: "fixture", budget: 4 });
      const saved = (await repository.getConnection(connection.id))!;
      const models = saved.config.modelCatalogModels as ModelDescriptor[];
      expect(models.map(model => model.id).sort()).toEqual([...ids].sort());
      for (const model of models) {
        expect(model.metadata).toMatchObject({ canvasRunnable: true, catalogContractStatus: "native", tk1688SelfOperated: true,
          tk1688CatalogStale: false, tk1688PermissionSource: "key-inventory+marketplace-exact" });
        expect(model.parameters?.length).toBeGreaterThanOrEqual(4);
        expect(model.pricing?.currency).toBe("CNY");expect(model.pricing?.unitAmount).toBeGreaterThan(0);
      }
      expect(models.filter(model => model.outputKinds?.includes("image"))).toHaveLength(15);
      expect(models.filter(model => model.outputKinds?.includes("video"))).toHaveLength(18);
      expect(saved.encryptedSecret).toBe(connection.encryptedSecret);
    } finally { service.close(); }
  });

  it.each(full.keyPayloads as Array<{ group: string; payload: { data: Array<{ id: string }> } }>)(
    "runs the complete1273-row marketplace and original $group Key payload through publication and readback", async sample => {
      expect(full.marketplace.data.items).toHaveLength(1273);
      expect(new Set(full.marketplace.data.items.map((row: { alias: string }) => row.alias)).size).toBe(1250);
      const repository = new MemoryRepository();
      const supplier = await repository.saveSupplier({ id: "tk-full", name: "Tk", supplierKey: "tk1688", kind: "newapi",
        siteUrl: "https://tk1688.com", apiUrl: "https://api.tk1688.com/v1", scanStatus: "unauthorized", scanComplete: false,
        state: { version: 1, revision: 1, visibility: "visible", sourceId: "tk-full-source", fingerprint: "fixture", history: [] }, catalog: { groups: [] } });
      const ids = sample.payload.data.map(row => row.id);
      const connection = await repository.saveConnection({ id: "tk-full-" + sample.group, name: sample.group, provider: "openai", encryptedSecret: "fixture-only",
        config: { supplierId: supplier.id, supplierSourceId: "tk-full-source", supplierKey: "tk1688", baseUrl: supplier.apiUrl,
          accountKeyGroup: sample.group, modelGroup: sample.group, usage: "canvas", modelScanStatus: "live", scannedModelIds: [], defaultModel: "gpt-image-2" } });
      let now = Date.parse(at);
      const fetcher: typeof fetch = async (url, init) => {
        expect(init?.method ?? "GET").toBe("GET");now += 2_000;
        if (String(url) === supplier.apiUrl + "/models") return Response.json(sample.payload);
        if (String(url).endsWith("/api/marketplace/listings")) return Response.json(full.marketplace);
        if (String(url).endsWith("/api/status")) return Response.json(status);
        return Response.json({}, { status: 401 });
      };
      const service = createCatalogPipelineService({ repository, environment: {}, sessionStartedAt: now - 60_000,
        clock: { now: () => now, setTimeout: () => 0, clearTimeout: () => undefined }, random: () => .5,
        readers: async () => ({ apiKey: "fixture-only", fetchFor: spec => spec.authScope.kind === "site-account" ? undefined : fetcher }) });
      try {
        await service.run(connection.id, { observationCycleId: "full-" + sample.group, revision: "fixture", budget: 4 });
        const models = (await repository.getConnection(connection.id))!.config.modelCatalogModels as ModelDescriptor[];
        expect(models.every(model => ids.includes(model.id))).toBe(true);
        const selfop = models.filter(model => model.metadata?.tk1688SelfOperated === true);
        expect(selfop).toHaveLength(sample.group === "default" ? 33 : 0);
        for (const model of selfop) {
          expect(model.metadata).toMatchObject({ canvasRunnable: true, catalogContractStatus: "native", tk1688CatalogStale: false });
          expect(model.parameters?.length).toBeGreaterThanOrEqual(4);
          expect(model.pricing).toMatchObject({ currency: "CNY" });
          expect(model.pricing!.unitAmount).toBeGreaterThan(0);
        }
        for (const id of ["grok-imagine-image-2.0", "grok-imagine-image-quality"]) {
          const model = models.find(model => model.id === id)!;
          expect(model.metadata).toMatchObject({ canvasRunnable: true, catalogContractStatus: "native", tk1688GrokImageContract: "2026-11-11" });
          expect(model.parameters?.map(parameter => parameter.key)).toEqual(expect.arrayContaining(["size", "aspect_ratio", "n", "response_format"]));
        }
        expect(models.find(model => model.id === "grok-imagine-video")?.metadata?.canvasRunnable).toBe(false);
        expect((await repository.getConnection(connection.id))!.encryptedSecret).toBe(connection.encryptedSecret);
      } finally { service.close(); }
    });
});
