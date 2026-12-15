import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderConnectionView } from "./client-api";
import type { SupplierRecord } from "./client-suppliers";
import { filterConnectionSources, readSavedConnections, savedConnectionSources } from "./creative-connections";

const supplier: SupplierRecord = {
  id: "s1", name: "海风", supplierKey: "ocean", kind: "auto", siteUrl: "https://example.invalid",
  apiUrl: "https://example.invalid/v1", scanStatus: "live", createdAt: "2026-11-01", updatedAt: "2026-11-01",
  catalog: { groups: [{ id: "vip", label: "创作组", models: [{ id: "catalog-only", capability: "video" }] }] },
  state: { sourceId: "current", visibility: "visible", version: 1, fingerprint: "test", revision: 1, history: [] },
};
const image = { id: "Studio/full-image-2.5-4K", name: "云端绘图", operations: ["image.generate"] };
const video = { id: "full-video-v3", name: "短片", operations: ["video.generate"] };
const connection = (id: string, config: Record<string, unknown> = {}): ProviderConnectionView => ({
  id, name: "连接 " + id, provider: "openai", apiKeySet: true, apiKey: "",
  config: { supplierId: "s1", supplierSourceId: "current", modelGroup: "vip", modelCatalogModels: [image], ...config },
});
const filters = { query: "", source: "all", media: "all" } as const;

describe("saved connections in the creative workspace", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("only reads local collection endpoints and never starts a scan or a write", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const url = new URL(input, "http://local.invalid");
      calls.push((init.method ?? "GET") + " " + url.origin + url.pathname);
      return Response.json(url.pathname === "/api/suppliers" ? [supplier] : [connection("one")]);
    });
    const signal = new AbortController().signal;
    expect((await readSavedConnections(signal)).sources[0]!.groups[0]!.models[0]!.id).toBe(image.id);
    expect(calls.sort()).toEqual(["GET http://local.invalid/api/providers", "GET http://local.invalid/api/suppliers"]);
  });

  it("rejects stale opens and still shows local personal accounts when supplier loading fails", async () => {
    const fetch = vi.fn(async (path: string) => path.startsWith("/api/suppliers")
      ? new Response(null, { status: 503 }) : Response.json([connection("one"), { ...connection("cli"), provider: "cli" }]));
    vi.stubGlobal("fetch", fetch);
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(readSavedConnections(cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
    const partial = await readSavedConnections(new AbortController().signal);
    expect(partial.error).toContain("供应商");
    expect(partial.sources).toMatchObject([{ kind: "personal" }]);
  });

  it("does not borrow another account's groups, display stale identities or treat the public catalog as Key inventory", async () => {
    const hidden = { ...supplier, id: "hidden", state: { ...supplier.state!, visibility: "hidden" as const } };
    const sources = await savedConnectionSources([supplier, { ...supplier, id: "s2", name: "海风二号" }, hidden], [
      connection("one"), connection("two", { supplierId: "s2", modelCatalogModels: [video] }),
      connection("hidden", { supplierId: "hidden" }), connection("old", { supplierSourceId: "old" }),
      connection("retired", { supplierArchived: true }), connection("agent", { usage: "agent" }),
    ]);
    expect(sources.map(source => source.groups.map(group => group.connectionId))).toEqual([["one"], ["two"]]);
    expect(sources[0]!.groups[0]!.models.map(model => model.id)).toEqual([image.id]);
    expect(sources[1]!.groups[0]!.models.map(model => model.id)).toEqual([video.id]);
  });

  it("keeps full IDs, marks manual and default records, and filters terms within a single group and model", async () => {
    const connections = [
      connection("one", { accountKeyGroupId: "007", defaultModel: image.id,
        modelCatalogModels: [image, image, video, { ...image, id: "directory", metadata: { publicCatalogOnly: true } }],
        manualModels: [{ id: image.id, capability: "video" }, { id: "custom", capability: "video" }] }),
      { ...connection("two", { accountKeyGroupId: "008", modelCatalogModels: [video] }), name: "备用通道" },
    ];
    const before = JSON.stringify(connections);
    const sources = await savedConnectionSources([supplier], connections);
    const groups = filterConnectionSources(sources, { ...filters, query: "海风 VIP ００７ studio/full-image 云端" })[0]!.groups;
    expect(groups).toHaveLength(1);
    expect(groups[0]!.models).toMatchObject([{ id: image.id, kinds: ["image"], manual: false, isDefault: true }]);
    expect(filterConnectionSources(sources, { ...filters, query: "008 云端" })).toHaveLength(0);
    expect(filterConnectionSources(sources, { ...filters, query: "短片 云端" })).toHaveLength(0);
    expect(filterConnectionSources(sources, { ...filters, query: "备用通道 短片" })[0]!.groups)
      .toMatchObject([{ connectionId: "two" }]);
    expect(filterConnectionSources(sources, { ...filters, media: "video" })[0]!.groups[0]!.models)
      .toMatchObject([{ id: video.id, manual: false }, { id: "custom", manual: true }]);
    expect(JSON.stringify(connections)).toBe(before);
  });

  it("keeps media delivered by chat, current model overrides and multiple outputs without restoring pure text or audio rows", async () => {
    const text = { id: "changed", operations: ["chat.complete"], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } };
    const mixed = { id: "mixed", operations: ["chat.complete"], outputKinds: ["image", "video", "text"],
      metadata: { outputKindsSource: "declared", protocol: "chat-completions" } };
    const sources = await savedConnectionSources([supplier], [connection("one", { modelScanStatus: "live",
      modelCatalogModels: [text, { ...text, id: "text" }, { id: "music", operations: ["music.generate"] }, mixed],
      scannedModelIds: ["changed", "text", "music", "mixed"], modelScopeCurrentModels: [{ ...image, id: "changed" }] })]);
    expect(sources[0]!.groups[0]!.models).toMatchObject([{ id: "changed", kinds: ["image"] }, { id: "mixed", kinds: ["image", "video"] }]);
    expect(filterConnectionSources(sources, { ...filters, media: "video" })[0]!.groups[0]!.models.map(model => model.id))
      .toEqual(["mixed"]);
  });

  it("reads legacy ID-only records without using those IDs to bypass a later full inventory", async () => {
    const legacy = { modelCatalogModels: undefined, scannedModelIds: ["gpt-image-2", "text-assistant"] };
    const sources = await savedConnectionSources([supplier], [
      connection("old", legacy), connection("new", { ...legacy, modelCatalogModels: [] }),
    ]);
    expect(sources[0]!.groups.map(group => group.models.map(model => model.id))).toEqual([["gpt-image-2"], []]);
  });

  it("separates the last read, a disabled connection and a usable personal account", async () => {
    const cli = { ...connection("cli"), provider: "cli", config: {
      cli: { siteName: "个人站", enabled: true, executable: "/private/path" },
      cliStatus: { state: "ready" }, modelCatalogModels: [video],
    } };
    const sources = await savedConnectionSources([supplier], [connection("one", { modelScanStatus: "failed" }),
      connection("two", { modelScanStatus: "empty" }), connection("three", { usage: "disabled" }), cli]);
    expect(sources[0]!.groups).toMatchObject([
      { status: "上次读取异常", configured: false }, { status: "目录为空", models: [] }, { status: "已停用", configured: false },
    ]);
    expect(filterConnectionSources(sources, { ...filters, source: "personal" }))
      .toMatchObject([{ kind: "personal", groups: [{ label: "个人站", configured: true }] }]);
    expect(JSON.stringify(sources)).not.toContain("/private/path");
  });

  it("does not retain credentials or sensitive metadata in rendered fields or search terms", async () => {
    const test = connection("one", { baseUrl: "https://example.invalid/?token=private-value",
      modelCatalogModels: [{ ...image, name: "Bearer private-value", metadata: { secret: "private-value" } },
        { ...image, id: "sk-private-value" }] });
    test.apiKey = "private-value";
    test.credentialEpoch = "private-value";
    const sources = await savedConnectionSources([{ ...supplier, siteLogin: { configured: true, username: "private-value" } }], [test]);
    expect(JSON.stringify(sources)).not.toContain("private-value");
    expect(filterConnectionSources(sources, { ...filters, query: "private-value" })).toHaveLength(0);
    expect(sources[0]!.groups[0]!.models[0]!.id).toBe(image.id);
  });
});
