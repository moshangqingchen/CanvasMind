import { catalogObservationCurrentGroup, catalogObservationGroupIdentity, type CatalogGroupPatch, type CatalogPipelineState, type JsonObject,
  type ProviderConnectionRecord, type SupplierRecord } from "@super-canvas/db";
import { isDeepStrictEqual } from "node:util";
import type { ModelDescriptor } from "@super-canvas/providers";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { catalogPriceDescriptor } from "./supplier-catalog-price-merge";
import { documentedCatalogOffer } from "./catalog-documented-offer";
import { reduceCatalogPrices, type CatalogPriceState } from "./catalog-price-observations";
import { applyWeAiLivePricing } from "./weai-catalog";
import type { CatalogChange } from "./supplier-catalog-contracts";
import { catalogChanges } from "./supplier-catalog-policy";
import { applyCatalogMikotoGroupPrice, currentMikotoGroupPrice } from "./catalog-mikoto-group-price";
import { catalogModelInScope, catalogModelNeedsEnrichment, preserveExcludedModelRows, preserveHiddenModelRows } from "./model-product-scope";
import { catalogGroupHasScope, catalogScopeComparison } from "./catalog-scope-comparison";

type Group = SupplierRecord["catalog"]["groups"][number];
type OfferState = { schemaVersion: 1; lastDispatchSeq: number; groups: Record<string, string[]> };
const json = (value: unknown) => value as JsonObject;
const capability = (model: ModelDescriptor): Group["models"][number]["capability"] => model.outputKinds?.includes("image") ? "image"
  : model.outputKinds?.includes("video") ? "video" : model.outputKinds?.includes("audio") ? "music" : model.outputKinds?.includes("text") ? "chat" : "other";
const offerScope = (supplier: SupplierRecord, group: Group, modelId: string) => ({ supplierId: supplier.id,
  sourceId: supplier.state?.sourceId, sourceUrl: supplier.apiUrl ?? supplier.siteUrl,
  groupId: String(group.supplierGroupId ?? group.id), modelId });
const currentOfferModels = (supplier: SupplierRecord, group: Group, models = group.models) => models.filter(model =>
  catalogModelInScope(model, offerScope(supplier, group, model.id), { audioVisible: true }));
const offerModel = (model: ModelDescriptor): Group["models"][number] => ({ id: model.id, name: model.name, capability: capability(model),
  ...(model.inputKinds ? { inputKinds: model.inputKinds } : {}), ...(model.outputKinds ? { outputKinds: model.outputKinds } : {}),
  metadata: { ...model.metadata,
    ...(model.operations.length || model.metadata?.operationsSource === "declared" ? { modelScopeOperations: [...model.operations] } : {}),
    ...(model.pricing ? { officialCatalogPricing: model.pricing } : {}) } });

/** Generic price rows do not revoke a separately read same-group contract.
 * Explicit fields still replace their old value; prices use the reducer below. */
function retainCatalogDeclaration(previous: Group["models"][number] | undefined, current: Group["models"][number]) {
  if (!previous) return current;
  const contractBillingFields = new Set(["billingIncludesInputDuration", "referenceVideoPricingUnpublished", "priceContractWarning",
    "videoReferenceVideoBilling", "jijiuReferenceVideoDurationBilling", "videoAutomaticBillingSeconds", "chentuBillingUsageSchema",
    "cangyuanAudioBillingBasis", "cangyuanAudioBillingEvidence", "cangyuanAudioRawBillingValues"]);
  const metadata = Object.fromEntries(Object.entries(previous.metadata ?? {}).filter(([key]) =>
    key !== "supplierCatalogModelStale" && (contractBillingFields.has(key) || !/price|pricing|billing/iu.test(key)) &&
    !/^tk1688(?:FxRate|PlatformMarkupPercent|RetailPriceIncludesMarkup)/u.test(key)));
  return { ...previous, ...current,
    ...(current.protocol === "unknown" && previous.protocol ? { protocol: previous.protocol } : {}),
    ...((current.capability === "other" && current.metadata?.outputKindsSource !== "declared" || current.metadata?.outputKindsSource === "inferred") && previous.outputKinds?.length
      ? { capability: previous.capability, outputKinds: previous.outputKinds } : {}),
    metadata: { ...metadata, ...current.metadata } };
}

/** These are offers only. This projection never writes a Key's membership. */
function groupsFromFact(fact: CatalogReadObservation): Group[] {
  if (fact.facts.supplierGroups) return fact.facts.supplierGroups.map(group => ({ ...structuredClone(group), source: "catalog" }));
  const source = fact.facts.sourceFacts;
  if (source?.kind === "cangyuan") return structuredClone(source.value.snapshot?.marketplaceGroups ?? []).map(group => ({ ...group, label: group.id,
    source: "catalog" as const, models: group.models.map(model => ({ ...model, capability: model.capability === "audio" ? "music" : model.capability })) }));
  if (source?.kind === "weai") return source.value.groups.map(group => ({ id: group.groupId, label: group.groupId, source: "catalog",
    models: applyWeAiLivePricing(Object.keys(group.models).map(id => ({ id, name: id, operations: [] })), group).map(offerModel) }));
  const groups = new Map<string, Group>();
  for (const entry of fact.facts.groups ?? []) {
    const descriptors = fact.facts.models.filter(model => entry.modelIds.includes(model.id) &&
      (model.metadata?.catalogGroup === entry.id || model.metadata?.supplierPriceGroup === entry.id ||
        (fact.facts.groups?.filter(group => group.modelIds.includes(model.id)).length ?? 0) === 1));
    groups.set(entry.id, { id: entry.id, label: entry.label, source: "catalog", models: descriptors.map(offerModel) });
  }
  for (const model of fact.facts.models) {
    const id = model.metadata?.catalogGroup;
    if (typeof id !== "string") continue;
    const group = groups.get(id) ?? { id, label: id, source: "catalog" as const, models: [] };
    if (!group.models.some(row => row.id === model.id)) group.models.push(offerModel(model)); groups.set(id, group);
  }
  return [...groups.values()];
}

export function projectCatalogOffers(pipeline: CatalogPipelineState, supplier: SupplierRecord | undefined,
  fact: CatalogReadObservation, mode: string, observedAt: string, observations: readonly CatalogReadObservation[] = [fact]): {
    groups: CatalogGroupPatch[]; state: Array<{ key: string; expected?: JsonObject; value: JsonObject }>; changes: CatalogChange[];
  } {
  const result: ReturnType<typeof projectCatalogOffers> = { groups: [], state: [], changes: [] };
  const receipt = fact.receipt;
  if (!supplier || receipt.context.identityEpoch !== pipeline.identityEpoch || receipt.status !== "succeeded" || !receipt.complete ||
    receipt.freshness !== "live" || receipt.spec.authScope.kind === "connection-key" ||
    receipt.spec.applyScope.supplierId !== supplier.id || supplier.state && receipt.spec.applyScope.supplierSourceId !== supplier.state.sourceId) return result;
  const priceContext = { identityEpoch: pipeline.identityEpoch, observationCycleId: receipt.context.observationCycleId, observedAt };
  // A channel price fact is not membership. Only the existing exact group/model
  // receives the independently joined two-source price; no offers are invented.
  if (receipt.spec.role === "price" && supplier.siteUrl === "https://api.mikoto.vip" &&
    receipt.spec.sourceUrl === "https://api.mikoto.vip/api/v1/channels/available") {
    const old = catalogObservationCurrentGroup(supplier.catalog.groups, "site-id:16");
    if (!old || old.source === "manual" || old.status === "missing" || old.details?.stale === true) return result;
    const virtual: ProviderConnectionRecord = { id: `offer:${supplier.id}:site-id:16`, name: old.label, provider: "openai",
      config: { baseUrl: supplier.apiUrl ?? supplier.siteUrl, supplierId: supplier.id, supplierSourceId: supplier.state?.sourceId,
        accountKeyGroupId: "16", accountKeyGroup: old.id, modelCatalogModels: old.models.map(catalogPriceDescriptor) },
      createdAt: supplier.createdAt, updatedAt: supplier.updatedAt };
    if (!currentMikotoGroupPrice(virtual, supplier, observations, priceContext)) return result;
    const current = currentOfferModels(supplier, old);
    if (current.length === 0) return result;
    const eligible = current.filter(model => catalogModelNeedsEnrichment(model, offerScope(supplier, old, model.id)));
    const projected = new Map(applyCatalogMikotoGroupPrice(virtual, supplier, eligible.map(catalogPriceDescriptor), observations, priceContext).map(model => [model.id, model]));
    const models = preserveExcludedModelRows(old.models, current.map(model => {
      const priced = projected.get(model.id);
      return priced ? { ...model, pricing: priced.pricing, priceLabel: String(priced.metadata?.priceLabel ?? model.priceLabel ?? ""), metadata: priced.metadata ?? model.metadata } : model;
    }), offerScope(supplier, old, ""));
    if (!isDeepStrictEqual(models, old.models)) result.groups.push({ kind: "fields", groupId: "site-id:16",
      fields: { expected: { models: old.models }, set: { models } } });
    return result;
  }
  if (receipt.spec.role !== "catalog-offer") return result;
  const key = `offers:${receipt.spec.sourceKey}`, prior = pipeline.entries[key] as unknown as OfferState | undefined;
  if (prior && prior.lastDispatchSeq >= receipt.context.dispatchSeq) return result;
  const incoming = groupsFromFact(fact), groupOptionsOnly = receipt.coverage?.domain === "group-options";
  // An empty feed can be transient. Preserve its contribution so that the
  // next complete, nonempty list can retract only this source's prior offers.
  if (!groupOptionsOnly && (!receipt.coverage?.exhaustive ||
      !receipt.coverage.modelIds.length && !incoming.some(group => group.models.length))) return result;
  const otherGroups = new Map<string, Set<string>>();
  for (const [entryKey, value] of Object.entries(pipeline.entries)) {
    if (!entryKey.startsWith("offers:") || entryKey === key) continue;
    for (const [identity, ids] of Object.entries((value as unknown as OfferState).groups ?? {})) {
      const members = otherGroups.get(identity) ?? new Set<string>();
      for (const id of ids) members.add(id);
      otherGroups.set(identity, members);
    }
  }
  const contribution: OfferState = { schemaVersion: 1, lastDispatchSeq: receipt.context.dispatchSeq, groups: {} };
  for (const group of incoming) {
    const identity = catalogObservationGroupIdentity(group), old = catalogObservationCurrentGroup(supplier.catalog.groups, identity);
    contribution.groups[identity] = groupOptionsOnly ? prior?.groups[identity] ?? [] : currentOfferModels(supplier, group).map(model => model.id);
    if (old?.source === "manual") continue;
    const otherIds = otherGroups.get(identity);
    const genericPricing = receipt.spec.entryId.startsWith("supplier:pricing:");
    const declarations = genericPricing ? group.models.map(model => retainCatalogDeclaration(old?.models.find(row => row.id === model.id), model)) : group.models;
    const current = old?.status === "missing" ? [] : old?.models ?? [];
    const models = preserveHiddenModelRows(old?.models ?? [], currentOfferModels(supplier, group, groupOptionsOnly ? current : [...declarations,
      ...current.filter(model => otherIds?.has(model.id) && !group.models.some(row => row.id === model.id))]), id => offerScope(supplier, group, id));
    if (!old && group.models.length > 0 && models.length === 0) continue;
    if (old && old.models.length > 0 && currentOfferModels(supplier, old).length === 0 && models.length === 0) continue;
    // Public prices share the exact same reducer/selector as connection menus.
    const virtual: ProviderConnectionRecord = { id: `offer:${supplier.id}:${identity}`, name: group.label, provider: "openai",
      config: { baseUrl: supplier.apiUrl ?? supplier.siteUrl, supplierId: supplier.id, supplierSourceId: supplier.state?.sourceId,
        ...(group.supplierGroupId !== undefined ? { accountKeyGroupId: group.supplierGroupId } : { modelGroup: group.id }),
        modelCatalogModels: (old?.models ?? []).map(catalogPriceDescriptor) }, createdAt: supplier.createdAt, updatedAt: supplier.updatedAt };
    const priceKey = `offer-prices:${identity}`;
    const eligible = models.filter(model => catalogModelNeedsEnrichment(model, offerScope(supplier, group, model.id)));
    const prices = reduceCatalogPrices(pipeline.entries[priceKey] as unknown as CatalogPriceState | undefined,
      { connection: virtual, supplier, models: eligible.map(catalogPriceDescriptor), observations: [fact], identityEpoch: pipeline.identityEpoch, mode, observedAt });
    const scopedPrices = new Map(applyCatalogMikotoGroupPrice(virtual, supplier, prices.models, observations, priceContext).map(model => [model.id, model]));
    const incomingIds = new Set(group.models.map(row => row.id));
    const pricedModels = models.map(model => {
      const priced = scopedPrices.get(model.id);
      const offer = priced ? { ...model, pricing: priced.pricing, priceLabel: String(priced.metadata?.priceLabel ?? model.priceLabel ?? ""), metadata: priced.metadata ?? model.metadata } : model;
      return !groupOptionsOnly && incomingIds.has(model.id) ? documentedCatalogOffer(supplier, group, offer) : offer;
    });
    const next = { ...group, models: preserveExcludedModelRows(old?.models ?? [], pricedModels, offerScope(supplier, group, "")), status: "available" as const,
      ...(!groupOptionsOnly && old?.details?.stale && group.models.length
        ? { details: { source: old.details.source, ...group.details, stale: false } } : {}) };
    if (!old) {
      result.groups.push({ kind: "insert", group: next });
      if (catalogGroupHasScope(next.models, id => offerScope(supplier, next, id)))
        result.changes.push({ kind: "group-added", groupId: identity, after: group.label });
    }
    else {
      const fields = { label: next.label, source: "catalog" as const, models: next.models, status: next.status };
      const expected = { label: old.label, source: old.source, models: old.models, status: old.status };
      const details = next.details ? Object.fromEntries(Object.entries(next.details).filter(([field]) => field !== "ledgerPrices")) : undefined;
      const detailFields = details ? { expected: Object.fromEntries(Object.keys(details).map(field => [field, old.details?.[field as keyof NonNullable<Group["details"]>]])), set: details } : undefined;
      if (!isDeepStrictEqual(fields, expected) || detailFields && !isDeepStrictEqual(detailFields.expected, detailFields.set))
        result.groups.push({ kind: "fields", groupId: identity, fields: { expected, set: fields }, ...(detailFields ? { details: detailFields } : {}) });
      const publishedGroup: Group = { ...old, ...next, details: next.details ? { ...old.details, ...next.details } : old.details };
      result.changes.push(...catalogChanges(virtual, virtual,
        { ...supplier, catalog: { ...supplier.catalog, groups: [old] } },
        { ...supplier, catalog: { ...supplier.catalog, groups: [publishedGroup] } })
        .filter(change => change.modelId === undefined && ["price", "group-changed"].includes(change.kind))
        .map(change => ({ ...change, groupId: identity })));
    }
    if (!groupOptionsOnly) {
      result.state.push({ key: priceKey, expected: pipeline.entries[priceKey], value: json(prices.state) });
      result.changes.push(...catalogChanges(virtual, { ...virtual, config: { ...virtual.config, modelCatalogModels: pricedModels.map(catalogPriceDescriptor) } })
        .filter(change => change.kind !== "price").map(change => ({ ...change, groupId: identity })));
      const displayScope = catalogScopeComparison(old?.models ?? [], pricedModels, id => offerScope(supplier, group, id));
      result.changes.push(...prices.changes.filter(change => change.modelId === undefined ||
        displayScope.before.has(change.modelId) || displayScope.after.has(change.modelId)));
    }
  }
  // Only an already accepted source may retract its own public group. A failed
  // or first-ever list never proves another source's group disappeared.
  if (!groupOptionsOnly && receipt.coverage?.exhaustive) for (const identity of Object.keys(prior?.groups ?? {})) {
    if (Object.hasOwn(contribution.groups, identity)) continue;
    const other = otherGroups.get(identity);
    const old = catalogObservationCurrentGroup(supplier.catalog.groups, identity);
    if (!old || old.source === "manual" || old.status === "missing") continue;
    const current = currentOfferModels(supplier, old);
    if (!current.length) continue;
    if (!other) {
      result.groups.push({ kind: "fields", groupId: identity, fields: { expected: { status: old.status }, set: { status: "missing" } } });
      if (catalogGroupHasScope(old.models, id => offerScope(supplier, old, id)))
        result.changes.push({ kind: "group-removed", groupId: identity, before: "该来源目录不再列出此分组" });
    } else {
      // A selectable group can outlive one feed's offers. Retract that
      // feed's IDs, but retain models still supplied by a sibling directory.
      const withdrawn = new Set(prior!.groups[identity]!.filter(id => !other.has(id)));
      const models = preserveExcludedModelRows(old.models, current.filter(model => !withdrawn.has(model.id)), offerScope(supplier, old, ""));
      if (models.length === old.models.length) continue;
      result.groups.push({ kind: "fields", groupId: identity, fields: { expected: { models: old.models }, set: { models } } });
      for (const model of catalogScopeComparison(current, models, id => offerScope(supplier, old, id)).before.values()) if (withdrawn.has(model.id))
        result.changes.push({ kind: "model-removed", groupId: identity, modelId: model.id, before: model.priceLabel });
    }
  }
  result.state.push({ key, expected: pipeline.entries[key], value: json(contribution) });
  return result;
}
