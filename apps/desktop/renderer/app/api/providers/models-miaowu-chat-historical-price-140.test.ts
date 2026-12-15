import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRepository, type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import type { ModelDescriptor } from "@super-canvas/providers";
const actual = JSON.parse(readFileSync(new URL("../../../lib/fixtures/miaowu-fast-deal-installed-140.json", import.meta.url), "utf8")) as {
  sourceVersion: string; credentialsOmitted: boolean; connection: ProviderConnectionRecord; supplier: SupplierRecord };
const priceSource = JSON.parse(readFileSync(new URL("../../../lib/fixtures/miaowu-price-source-139.json", import.meta.url), "utf8")) as SupplierRecord;
const mocks = vi.hoisted(() => ({ repository: undefined as unknown as MemoryRepository, network: vi.fn(), discover: vi.fn() }));
vi.mock("../../../lib/server", () => ({ get repository() { return mocks.repository; }, jsonError: (error: string, status: number) => Response.json({ error }, { status }) }));
vi.mock("@super-canvas/providers", async original => ({ ...await original<typeof import("@super-canvas/providers")>(), providerFetch: mocks.network, discoverSupplierCatalog: mocks.discover }));
vi.mock("../../../lib/supplier-site-session", async original => ({ ...await original<typeof import("../../../lib/supplier-site-session")>(), openSupplierSiteSession: async () => undefined }));
vi.mock("../../../lib/supplier-document", async original => ({ ...await original<typeof import("../../../lib/supplier-document")>(), readSupplierDocument: async () => undefined }));
import { readProviderModelInventory } from "../../../lib/provider-model-inventory";
import { enrichSupplierModelPrices } from "../../../lib/supplier-model-pricing";
import { modelEstimatedCost } from "../../../lib/model-display";

const id = "seedance-2.0-fast-deal";
const model = () => structuredClone((actual.connection.config.modelCatalogModels as ModelDescriptor[]).find(model => model.id === id)!);
const historical = (m: ModelDescriptor) => {
  expect(m.metadata).toMatchObject({ priceStatus: "partial", priceLabel: "¥1.5/次（上次价格）", miaowuLegacyDreamSchemaReplacedByCurrentChat: true });
  expect(m.metadata?.catalogContractStatus).not.toBe("pending");expect(m.pricing).toEqual(model().pricing);
  const quote = selectModelQuote(m, { parameters: {} });expect(quote.historical).toBe(true);expect(quote.amount).toBeUndefined();expect(quote.estimatePricing).toBeUndefined();
  expect(modelEstimatedCost(m, {})).toBeUndefined();
};
beforeEach(() => {
  mocks.repository = new MemoryRepository();mocks.network.mockReset().mockRejectedValue(Error("No real HTTP or generation allowed"));
  mocks.discover.mockReset().mockResolvedValue({ kind: "newapi", status: "failed", complete: false, groups: [], checkedAt: "2026-11-11T12:00:00Z" });
});
async function fixture() {
  expect(actual.credentialsOmitted).toBe(true);expect(actual.sourceVersion).toBe("0.2.140");
  const supplier = await mocks.repository.saveSupplier({ ...structuredClone(priceSource), ...structuredClone(actual.supplier), catalog: structuredClone(priceSource.catalog), scanStatus: priceSource.scanStatus });
  const connection = await mocks.repository.saveConnection({ ...structuredClone(actual.connection), encryptedSecret: "same-key-fixture" });
  return { supplier, connection };
}
describe("actual140 transitioned Miaowu Chat final price projection", () => {
  it("turns the actual old unmarked1.5 Dream estimate into retained history in both offline and failed-network final price projections", async () => {
    const { supplier, connection } = await fixture(), original = model();expect(selectModelQuote(original, { parameters: {} }).amount).toBe(1.5);
    historical((await enrichSupplierModelPrices(connection, [original], false, false, { savedSupplier: supplier }))[0]!);
    historical((await enrichSupplierModelPrices(connection, [original], true, true, { savedSupplier: supplier }))[0]!);
    expect(original).toEqual(model());expect(mocks.network).not.toHaveBeenCalled();
  });
  it("repairs an already transitioned saved model through normal local GET, preserves the record and repeats readonly cached pricing without network", async () => {
    const { connection } = await fixture();
    const read = (query = "") => readProviderModelInventory(new Request(`http://localhost/api/providers/${connection.id}/models${query}`), { params: Promise.resolve({ id: connection.id }) });
    const first = await read();expect(first.status).toBe(200);historical((await first.json() as ModelDescriptor[]).find(m => m.id === id)!);
    const saved = (await mocks.repository.getConnection(connection.id))!;historical((saved.config.modelCatalogModels as ModelDescriptor[]).find(m => m.id === id)!);
    expect(saved.encryptedSecret).toBe(connection.encryptedSecret);expect(saved.config.defaultModel).toBe(connection.config.defaultModel);
    expect(saved.config.scannedModelIds).toEqual(connection.config.scannedModelIds);
    for(let i = 0; i < 2; i++) {const cached = await read("?cached=1&readonly=1");expect(cached.status).toBe(200);historical((await cached.json() as ModelDescriptor[]).find(m => m.id === id)!);}
    expect(mocks.network).not.toHaveBeenCalled();expect(mocks.discover).not.toHaveBeenCalled();
  });
  it.each(["owner-source", "group", "key", "manual-protocol", "denied", "live-Dream", "manual-price", "paid-price", "new-Chat-tariff"])("does not reclassify %s evidence", async changed => {
    const { supplier, connection } = await fixture(), original = model();
    if(changed === "owner-source") connection.config.supplierSourceId = "other-source";
    if(changed === "group") connection.config.accountKeyGroup = "other-group";
    if(changed === "key") connection.config.scannedModelIds = [];
    if(changed === "manual-protocol") connection.config.manualProtocol = true;
    if(changed === "denied") original.metadata = { ...original.metadata, catalogMembershipVerified: false };
    if(changed === "live-Dream") original.metadata = { ...original.metadata, parameterSource: "dream.video_schema", videoSchemaStale: false };
    if(changed === "manual-price") original.metadata = { ...original.metadata, priceSource: "manual" };
    if(changed === "paid-price") original.metadata = { ...original.metadata, protocolEvidence: "paid-test" };
    if(changed === "new-Chat-tariff") original.pricing = { ...original.pricing!, unitAmount: 2.7, tiers: undefined, sourceUrl: "https://api.miaowuai.store/api/pricing", checkedAt: "2026-11-11T12:00:00Z" };
    const [projected] = await enrichSupplierModelPrices(connection, [original], false, false, { savedSupplier: supplier });
    expect(projected?.pricing).toEqual(original.pricing);expect(projected?.metadata?.priceStatus).not.toBe("partial");expect(mocks.network).not.toHaveBeenCalled();
  });
});
