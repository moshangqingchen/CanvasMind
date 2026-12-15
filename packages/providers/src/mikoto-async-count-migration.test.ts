import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver } from "./credentials.js";
import { GenericRestAdapter, type RestConnectorConfig } from "./rest.js";
import { migrateMikotoAutomaticImageCountTemplates, withMikotoAutomaticImageCountMapping } from "./mikoto-async-image-contract.js";
import { catalogRequestBillingCount } from "./media-billing.js";

function saved(group: "5" | "16") {
  const file = group === "5" ? "mikoto-g5-whole-connection.json" : "mikoto-rest-whole-connection.json";
  const raw = JSON.parse(readFileSync(new URL(`../../../apps/desktop/renderer/lib/fixtures/${file}`, import.meta.url), "utf8"));
  return { ...raw.connection.config, accountKeyGroupId: group, modelScanStatus: "live" } as Record<string, unknown> & { connector: RestConnectorConfig };
}
const modelIds = ["gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"];

describe("Mikoto actual saved automatic async count compatibility", () => {
  it.each([["5", ...modelIds], ["16", "gpt-image-2"]] as const)("serializes n2 for the saved group%s generate and edit templates", async (group, ...models) => {
    const settings = saved(group), original = structuredClone(settings);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ task_id: "offline-count", status: "processing" }, { status: 202 }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "m", provider: "rest", apiKey: "dummy", baseUrl: String(settings.baseUrl), settings }]), { fetch: fetcher });
    for (const model of models) for (const operation of ["image.generate", "image.edit"] as const) {
      const parameters = Object.freeze({ n: 2 });
      const request = { connectionId: "m", model, operation, prompt: "offline", idempotencyKey: "offline", parameters,
        ...(operation === "image.edit" ? { assets: [{ kind: "image" as const, mimeType: "image/png", data: new Uint8Array([137, 80, 78, 71]) }] } : {}) };
      expect((await adapter.validate(request)).valid).toBe(true);
      await adapter.submit(request);
      const body = fetcher.mock.calls.at(-1)![1]!.body;
      expect(Number(body instanceof FormData ? body.get("n") : JSON.parse(String(body)).n)).toBe(2);
      expect(parameters).toEqual({ n: 2 });
    }
    expect(settings).toEqual(original);
  });

  it("migrates all relevant base/model/operation templates without changing parameters, evidence or defaults", () => {
    const settings = saved("5"), before = structuredClone(settings);
    settings.modelProtocolTemplate = structuredClone(settings.connector);
    const migrated = migrateMikotoAutomaticImageCountTemplates(settings) as typeof settings;
    const mapping = { target: "/n", source: { kind: "request", path: "$.parameters.n" }, omitIfUndefined: true };
    for (const connector of [migrated.connector, migrated.modelProtocolTemplate as RestConnectorConfig]) {
      expect(connector.submit.mappings).toContainEqual(mapping);
      for (const model of modelIds) {
        const override = connector.modelOverrides?.[model];
        if (override?.submit) expect(override.submit.mappings).toContainEqual(mapping);
        if (override?.operationOverrides?.["image.edit"]?.submit) expect(override.operationOverrides["image.edit"]?.submit?.mappings).toContainEqual(mapping);
      }
      expect(connector.models?.map(model => ({ id: model.id, pricing: model.pricing, limits: model.limits }))).toEqual(before.connector.models?.map(model => ({ id: model.id, pricing: model.pricing, limits: model.limits })));
    }
    expect(migrated.defaultModel).toEqual(before.defaultModel);
    expect((migrated.modelCatalogModels as Record<string, unknown>[]).map(model => model.id)).toEqual((before.modelCatalogModels as Record<string, unknown>[]).map(model => model.id));
    expect(migrateMikotoAutomaticImageCountTemplates(migrated)).toBe(migrated);
    expect(settings.connector).toEqual(before.connector);
  });

  it("preserves an existing explicit n mapping in both the migration and actual edit serializer", async () => {
    const settings = saved("5"), original = structuredClone(settings.connector);
    const explicit = { target: "/n", source: { kind: "literal" as const, value: 3 } };
    settings.connector = { ...settings.connector, submit: { ...settings.connector.submit, mappings: [...(settings.connector.submit.mappings ?? []), explicit] },
      modelOverrides: { ...settings.connector.modelOverrides, "gpt-image-2": { ...settings.connector.modelOverrides?.["gpt-image-2"], submit: { ...settings.connector.submit, mappings: [...(settings.connector.submit.mappings ?? []), explicit] } } } };
    const override = settings.connector.modelOverrides!["gpt-image-2"]!;
    const baseEdit = settings.connector.operationOverrides?.["image.edit"];
    if (baseEdit?.submit) settings.connector = { ...settings.connector, operationOverrides: { ...settings.connector.operationOverrides,
      "image.edit": { ...baseEdit, submit: { ...baseEdit.submit, mappings: [...(baseEdit.submit.mappings ?? []).filter(mapping => mapping.target !== "/n"), explicit] } } } };
    const edits = override.operationOverrides?.["image.edit"];
    if (edits?.submit) settings.connector = { ...settings.connector, modelOverrides: { ...settings.connector.modelOverrides,
      "gpt-image-2": { ...override, operationOverrides: { ...override.operationOverrides, "image.edit": { ...edits,
        submit: { ...edits.submit, mappings: [...(edits.submit.mappings ?? []).filter(mapping => mapping.target !== "/n"), explicit] } } } } } };
    expect(withMikotoAutomaticImageCountMapping(settings.baseUrl, settings, "gpt-image-2", settings.connector)).toBe(settings.connector);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ task_id: "offline", status: "processing" }));
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "m", provider: "rest", baseUrl: String(settings.baseUrl), apiKey: "dummy", settings }]), { fetch: fetcher });
    await adapter.submit({ connectionId: "m", model: "gpt-image-2", operation: "image.edit", prompt: "offline", idempotencyKey: "offline", parameters: { n: 2 }, assets: [{ kind: "image", mimeType: "image/png", data: new Uint8Array([137, 80, 78, 71]) }] });
    const body = fetcher.mock.calls[0]![1]!.body;
    expect(Number(body instanceof FormData ? body.get("n") : JSON.parse(String(body)).n)).toBe(3);
    expect(original.submit.template).toMatchObject({ n: 1 });
  });

  it.each([
    { supplierKey: "other" }, { baseUrl: "https://other.example" }, { accountKeyGroupId: "37" },
    { customGroup: true }, { manualProtocol: true }, { scannedModelIds: ["another-key-model"] },
    { modelScanStatus: "unauthorized" }, { autoModelInterfaces: { "gpt-image-2": { source: "manual" } } },
  ])("does not migrate another supplier/key/source or an explicit user contract: %j", change => {
    const settings = { ...saved("16"), ...change };
    expect(migrateMikotoAutomaticImageCountTemplates(settings)).toBe(settings);
  });

  it.each([{ source: "manual" }, { protocolEvidence: "paid-test" }, { sourceUrl: "https://other.example/docs" }])("preserves protected or foreign model evidence: %j", metadata => {
    const settings = saved("16");
    settings.modelCatalogModels = (settings.modelCatalogModels as Record<string, unknown>[]).map(model => model.id === "gpt-image-2" ? { ...model, metadata } : model);
    expect(migrateMikotoAutomaticImageCountTemplates(settings)).toBe(settings);
  });

  it("does not add n to the synchronous images API or override a declared model count limit", async () => {
    const settings = saved("16"), connector = { ...settings.connector, submit: { ...settings.connector.submit, path: "/v1/images/generations" } };
    expect(withMikotoAutomaticImageCountMapping(settings.baseUrl, settings, "gpt-image-2", connector)).toBe(connector);
    const fetcher = vi.fn<typeof fetch>();
    settings.connector = { ...settings.connector, models: settings.connector.models?.map(model => ({ ...model, parameters: [...(model.parameters ?? []), { key: "n", label: "n", control: "number" as const, min: 1, max: 1 }] })) };
    const adapter = new GenericRestAdapter(new StaticConnectionResolver([{ id: "m", provider: "rest", apiKey: "dummy", baseUrl: String(settings.baseUrl), settings }]), { fetch: fetcher });
    await expect(adapter.submit({ connectionId: "m", model: "gpt-image-2", operation: "image.generate", prompt: "offline", idempotencyKey: "offline", parameters: { n: 2 } })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps explicit billing count proportional to n despite legacy output metadata", () => {
    const descriptor = { metadata: { fixedOutputCount: 1 } };
    expect(catalogRequestBillingCount(descriptor, { n: 1 })).toBe(1);
    expect(catalogRequestBillingCount(descriptor, { n: 2 })).toBe(2);
  });
});
