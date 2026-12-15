import { createHash } from "node:crypto";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";
import type { CatalogReadObservation } from "./catalog-read-contracts";
import { catalogConnectionScopes } from "./catalog-source-plan";
import { jijiuDefaultIds, modelPriceNote, priceIsProtected, withGroupDeclaration,
  type AccountPriceReference, type ChargeSummary } from "./model-price-sources";

type Row = Record<string, unknown>;
const record = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const mikoto = "https://api.mikoto.vip", jijiu = "https://newapi.jijiucanvas.com", secure = "https://token.secure-skill.com";
const validDate = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const sameOrigin = (c: ProviderConnectionRecord, s: SupplierRecord) =>
  !!s.state?.sourceId && c.config.supplierSourceId === s.state.sourceId && c.config.supplierId === s.id &&
  String(c.config.baseUrl).replace(/(?:\/v1)?\/?$/u, "") === s.siteUrl && c.config.accountKeyGroup === c.config.modelGroup;
const binding = (c: ProviderConnectionRecord, s: SupplierRecord) => {
  const scopes = catalogConnectionScopes(c, s);
  return createHash("sha256").update(JSON.stringify([scopes.key, scopes.apply, c.config.accountKeyId])).digest("hex");
};

/** Import matched, redacted usage receipts. No request identifier, token or user prompt is persisted. */
export function mikotoChargeReference(c: ProviderConnectionRecord, s: SupplierRecord, model: ModelDescriptor,
  input: { checkedAt: string; complete: boolean; rows: readonly unknown[] }): AccountPriceReference | undefined {
  if (!input.complete || !validDate(input.checkedAt) || !sameOrigin(c, s) || s.siteUrl !== mikoto ||
      c.config.accountKeyGroupId !== "39" || c.config.modelGroup !== "生图（2k4k 高质量）" ||
      model.id !== "gpt-image-2.6-sunburst" || priceIsProtected(model) || model.pricing) return;
  const used = new Set<string>(), totals = new Map<string, ChargeSummary>();
  for (const item of input.rows) {
    const r = record(item), operation = r.inbound_endpoint === "/v1/images/generations" ? "image.generate"
      : r.inbound_endpoint === "/v1/images/edits" ? "image.edit" : undefined;
    if (!operation || r.group_id !== 39 || r.model !== model.id || r.image_count !== 1 || r.image_size !== "4K" ||
        r.billing_mode !== "image" || r.hasRequest !== true || r.sameKey !== true || r.success === false ||
        r.status && !["success", "succeeded", "completed"].includes(String(r.status)) ||
        !validDate(r.created_at) || Date.parse(r.created_at) > Date.parse(input.checkedAt) ||
        typeof r.requestDigest !== "string" || !/^[a-f0-9]{64}$/u.test(r.requestDigest) ||
        typeof r.image_input_size !== "string" || !/^\d{3,5}x\d{3,5}$/u.test(r.image_input_size) ||
        typeof r.actual_cost !== "number" || !Number.isFinite(r.actual_cost) || r.actual_cost <= 0 ||
        r.currency !== undefined && r.currency !== "USD") continue;
    if (used.has(r.requestDigest)) return;
    used.add(r.requestDigest);
    const key = JSON.stringify([operation, r.image_input_size, r.actual_cost]);
    const prior = totals.get(key);
    totals.set(key, { operation, size: r.image_input_size, count: (prior?.count ?? 0) + 1, amount: r.actual_cost,
      lastBilledAt: prior && Date.parse(prior.lastBilledAt) > Date.parse(r.created_at) ? prior.lastBilledAt : r.created_at });
  }
  if (!totals.size) return;
  return { version: 1, group: c.config.modelGroup, kind: "charges", identity: binding(c, s), modelId: model.id,
    checkedAt: input.checkedAt, samples: [...totals.values()] };
}

type DefaultProof = { verifiedAt: string; matchedKey: boolean; tokenGroup: string; accountGroup: string; restricted: boolean };

/** An empty token group is not proof of a rename. Show the account's directory separately
 * only when every Key ID is present and that complete set identifies a single catalog group. */
export function jijiuDirectoryReference(c: ProviderConnectionRecord, s: SupplierRecord, model: ModelDescriptor,
  groups: SupplierCatalogDiscovery["groups"], proof: DefaultProof): AccountPriceReference | undefined {
  if (s.siteUrl !== jijiu || !sameOrigin(c, s) || c.config.modelGroup !== "视频-MnimaxH3" ||
      c.config.accountKeyGroupId !== undefined || !c.config.accountKeyId || !validDate(proof.verifiedAt) ||
      proof.matchedKey !== true || proof.tokenGroup !== "" || proof.accountGroup !== "default" || proof.restricted !== false ||
      !jijiuDefaultIds.includes(model.id) || model.pricing || priceIsProtected(model)) return;
  const ids = c.config.scannedModelIds;
  if (!Array.isArray(ids) || ids.length !== jijiuDefaultIds.length || !jijiuDefaultIds.every(id => ids.includes(id))) return;
  const matches = groups.filter(group => !group.details?.stale && jijiuDefaultIds.every(id =>
    group.models.filter(row => row.id === id && !row.metadata?.supplierCatalogModelStale).length === 1));
  if (matches.length !== 1 || matches[0]?.id !== "default" || groups.some(g => g.id === c.config.modelGroup && !g.details?.stale)) return;
  const row = matches[0].models.find(row => row.id === model.id);
  const price = record(row?.metadata?.officialCatalogPricing);
  const fixed = price.kind === "tiered" && price.billingUnit === "request" && Array.isArray(price.tiers) && price.tiers.length === 1
    ? record(price.tiers[0]) : {};
  const rate = price.kind === "per-request" && !price.tiers ? price.unitAmount :
    fixed.dimension === "fixed" && !fixed.conditions && !fixed.otherwise ? fixed.price : undefined;
  if (row?.metadata?.supplierPriceConflict || price.sourceUrl !== jijiu + "/api/pricing" ||
      price.currency !== "CNY" || price.confidence !== "exact" || !validDate(price.checkedAt) ||
      typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) return;
  return { version: 1, group: c.config.modelGroup, kind: "directory", identity: binding(c, s), modelId: model.id,
    checkedAt: price.checkedAt, verifiedAt: proof.verifiedAt, amount: rate };
}

export function withAccountPriceReference(c: ProviderConnectionRecord, s: SupplierRecord,
  model: ModelDescriptor, ref?: AccountPriceReference): ModelDescriptor {
  const md = { ...model.metadata };
  delete md.accountPriceReference;
  const plain = model.metadata?.accountPriceReference ? { ...model, metadata: md } : model;
  if (!ref || !sameOrigin(c, s) || ref.group !== c.config.modelGroup || ref.identity !== binding(c, s) ||
      model.id !== ref.modelId || model.pricing || priceIsProtected(model) || md.priceDeclaration ||
      md.supplierPriceGroup && md.supplierPriceGroup !== ref.group || md.catalogMembershipVerified !== true ||
      typeof md.priceLabel === "string" && /[¥￥$]|\d\s*(?:元)?[/／]张/u.test(md.priceLabel)) return plain;
  if (ref.kind === "charges" ? s.siteUrl !== mikoto || c.config.accountKeyGroupId !== "39" :
      s.siteUrl !== jijiu || c.config.accountKeyGroupId !== undefined ||
      !Array.isArray(c.config.scannedModelIds) || c.config.scannedModelIds.length !== jijiuDefaultIds.length ||
      !jijiuDefaultIds.every(id => (c.config.scannedModelIds as string[]).includes(id))) return plain;
  const result = { ...model, metadata: { ...md, accountPriceReference: ref, supplierPriceGroup: ref.group,
    ...(ref.kind === "charges" ? { supplierPriceGroupId: "39" } : {}) } };
  return modelPriceNote(result) ? result : plain;
}

/** Called after protocol binding; neither an empty group catalog nor a read of a
 * different endpoint can replace or re-date an observed price. */
export function applyCatalogPriceSources(connection: ProviderConnectionRecord, supplier: SupplierRecord | undefined,
  models: ModelDescriptor[], facts: readonly CatalogReadObservation[],
  context: { identityEpoch: string; observationCycleId: string; observedAt: string }) {
  const previous = Array.isArray(connection.config.modelCatalogModels) ? connection.config.modelCatalogModels as ModelDescriptor[] : [];
  const old = new Map(previous.map(m => [m.id, m]));
  const valid = supplier && [mikoto, secure, jijiu].includes(supplier.siteUrl ?? "") && sameOrigin(connection, supplier);
  if (!valid || !supplier) {
    if (!models.some(m => m.metadata?.accountPriceReference)) return models;
    return models.map(m => {
      if (!m.metadata?.accountPriceReference) return m;
      const metadata = { ...m.metadata }; delete metadata.accountPriceReference;
      return { ...m, metadata };
    });
  }
  const scopes = catalogConnectionScopes(connection, supplier);
  const current = facts.filter(({ receipt: r }) => r.context.identityEpoch === context.identityEpoch &&
    r.context.observationCycleId === context.observationCycleId && r.spec.applyScope.supplierId === supplier.id &&
    r.spec.applyScope.supplierSourceId === scopes.apply.supplierSourceId &&
    r.spec.sourceUrl === supplier.siteUrl + "/api/v1/groups/available" && r.spec.role === "catalog-offer" &&
    r.spec.authScope.kind === "site-account" && r.spec.authScope.principalRef === scopes.account.principalRef &&
    r.spec.authScope.credentialEpoch === scopes.account.credentialEpoch)
    .sort((a, b) => b.receipt.context.dispatchSeq - a.receipt.context.dispatchSeq)[0];
  const receipt = current?.receipt;
  const complete = receipt?.status === "succeeded" && receipt.complete && receipt.freshness === "live" &&
    Date.parse(receipt.checkedAt) <= Date.parse(context.observedAt);
  const groups = complete ? current?.facts.supplierGroups?.filter(g => g.supplierGroupId === connection.config.accountKeyGroupId) : [];
  const group = groups?.length === 1 && groups[0]?.id === connection.config.modelGroup ? groups[0] : undefined;
  return models.map(model => {
    const saved = old.get(model.id);
    const ref = (model.metadata?.accountPriceReference ?? saved?.metadata?.accountPriceReference) as AccountPriceReference | undefined;
    if (ref) model = withAccountPriceReference(connection, supplier, model, ref);
    if (model.metadata?.catalogMembershipVerified !== true || priceIsProtected(model)) return model;
    if (group && receipt) {
      const updated = withGroupDeclaration(model, supplier.siteUrl, group, receipt.checkedAt);
      if (updated !== model) return updated;
    }
    const declaration = record(saved?.metadata?.priceDeclaration);
    if (complete || !saved?.metadata || model.pricing || model.metadata?.priceDeclaration || !declaration.modelId ||
        declaration.modelId !== model.id || declaration.groupId !== connection.config.accountKeyGroupId ||
        declaration.sourceUrl !== supplier.siteUrl + "/api/v1/groups/available" ||
        saved.metadata?.supplierPriceGroup !== connection.config.modelGroup || saved.metadata.priceSource !== "supplier-group") return model;
    const md = saved.metadata;
    return { ...model, ...(saved.pricing ? { pricing: saved.pricing } : {}), metadata: { ...model.metadata,
      priceLabel: md.priceLabel, priceDeclaration: declaration, priceCheckedAt: md.priceCheckedAt, priceSourceUrl: md.priceSourceUrl,
      supplierPriceGroupId: md.supplierPriceGroupId, supplierPriceGroup: md.supplierPriceGroup, priceSource: md.priceSource,
      priceStatus: receipt ? "partial" : md.priceStatus } };
  });
}
