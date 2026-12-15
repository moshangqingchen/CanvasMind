import { modelPriceNote } from "./model-price-sources";
import type { ModelDescriptor, StructuredModelPricing } from "@super-canvas/providers";
import { cangyuanSeedream55PriceLabel } from "@super-canvas/providers/cangyuan-current-models";
import { selectModelQuote } from "@super-canvas/providers/media-billing";
import type { CatalogModelPriceEvidence } from "./catalog-price-observations";
import { modelPickerPriceData } from "./model-picker-data";
import { miaowuInputVideoRates } from "./miaowu-price-context";

export interface ModelPriceEvidenceRow {
  kind: "published" | "historical" | "measured";
  label: string;
  amount: string;
  checkedAt?: string;
  sourceUrl?: string;
  scope?: string;
}
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function source(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  try { const url = new URL(value); if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return `${url.origin}${url.pathname}`; } catch { /* Invalid evidence stays text-only. */ }
}
const instant = (value: unknown): string | undefined => typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
function pricingLabel(pricing: StructuredModelPricing): string {
  const { evidence: _evidence, tiers, ...billing } = pricing; void _evidence;
  const clean: StructuredModelPricing = { ...billing, ...(tiers ? { tiers: tiers.map(({ evidence: _tierEvidence, ...tier }) => { void _tierEvidence; return tier; }) } : {}) };
  return modelPickerPriceData({ id: "evidence", name: "evidence", operations: [], pricing: clean });
}
function parameterScope(value: unknown): string {
  return Object.entries(object(value)).flatMap(([key, value]) => {
    if (/prompt|url|token|secret|password|cookie|authorization/iu.test(key)) return [];
    if (Array.isArray(value)) return [`${key} 数量=${value.length}`];
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean" || typeof value === "string" && /^(?:https?:|data:)/iu.test(value)) return [];
    return [`${key}=${String(value).slice(0, 128)}`];
  }).join(" · ");
}

/** Evidence presentation only. Does not infer a unit, scope, FX rate or estimate. */
export function modelPriceEvidenceRows(model: ModelDescriptor | null | undefined): ModelPriceEvidenceRow[] {
  if (!model) return [];
  const rows: ModelPriceEvidenceRow[] = [], quote = selectModelQuote(model);
  const md = model.metadata, dynamicGroup = md?.cangyuanConditionalPriceGroup;
  const note = modelPriceNote(model);
  // A plaza with raw tier rows already supplies all the amounts below.
  if (note && (note.kind !== "conflict" || model.id === "doubao-seedream-5-5-x")) rows.push({ kind: note.kind === "charges" ? "measured" : "published",
    label: note.kind === "charges" ? "历史实扣 · 仅原档位" : note.kind === "directory" ? "账号分组目录参考" : "计价依据冲突",
    amount: note.label, scope: note.hint, sourceUrl: note.sourceUrl, checkedAt: note.checkedAt });
  const declaration = object(md?.priceDeclaration);
  if (declaration.modelId === model.id && declaration.groupId === md?.supplierPriceGroupId &&
      md?.priceSource === "supplier-group" && typeof declaration.text === "string") rows.push({
    kind: "published", label: "分组说明", amount: declaration.text, scope: String(md.supplierPriceGroup),
    sourceUrl: source(declaration.sourceUrl), checkedAt: instant(declaration.checkedAt) });
  if (!model.pricing && md?.supplierPriceConflict !== true && md?.priceStatus !== "conflict" &&
      md?.cangyuanConditionalPriceSource === "https://ai.cangyuansuanli.cn/api/pricing" &&
      (dynamicGroup === "IMAGE" || dynamicGroup === "全模型-无claude/gpt") && (!md.supplierPriceGroup || dynamicGroup === md.supplierPriceGroup) &&
      typeof md.cangyuanConditionalPriceMultiplier === "number" && instant(md.cangyuanConditionalPriceCheckedAt)) {
    const amount = cangyuanSeedream55PriceLabel(model.id, md.cangyuanConditionalPriceExpression, md.cangyuanConditionalPriceMultiplier);
    if (amount && amount === md.priceLabel && !["partial", "unknown", "explicit-unpublished"].includes(String(md.priceStatus))) rows.push({
      kind: "published", label: "按实际输出结算", amount, scope: "按输出图片的实际像素与数量，加上参考图费用",
      sourceUrl: md.cangyuanConditionalPriceSource, checkedAt: instant(md.cangyuanConditionalPriceCheckedAt) });
  }
  rows.push(...miaowuInputVideoRates(model).map(rate => ({ kind: "published" as const, ...rate, scope: "参考视频原始总时长，另加输出视频费用" })));
  if (model.metadata?.supplierPriceConflict === true && Array.isArray(model.metadata.supplierPriceAlternatives)) {
    for (const value of model.metadata.supplierPriceAlternatives) {
      const item = object(value);
      if (typeof item.text === "string" && item.text.trim()) rows.push({ kind: "published", label: `冲突来源 · ${String(item.label ?? "供应商资料")}`,
        amount: item.text, sourceUrl: source(item.sourceUrl), checkedAt: instant(item.checkedAt ?? model.metadata.priceCheckedAt) });
      const values = Array.isArray(item.values) ? item.values.map(object) : [{ rawAmount: item.rawAmount }];
      for (const alternative of values) {
        const amount = alternative.rawAmount;
        if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) continue;
        rows.push({ kind: "published", label: `冲突来源 · ${String(item.label ?? "供应商资料")}${typeof alternative.resolution === "string" ? ` · ${alternative.resolution}` : ""}`,
          amount: `${amount}${typeof item.rawCurrency === "string" ? ` ${item.rawCurrency}` : "（来源原值，币种未注明）"}`,
          sourceUrl: source(item.sourceUrl), checkedAt: instant(item.checkedAt ?? model.metadata.priceCheckedAt), scope: typeof item.fieldPath === "string" ? item.fieldPath : undefined });
      }
    }
  }
  const currentLabel = model.metadata?.customBilling === true ? "自定义计费" : model.metadata?.priceSource === "manual" || model.metadata?.source === "manual" ? "人工保存报价" : "公布价";
  if (quote.pricing) {
    const pricing = quote.pricing;
    if (pricing.tiers?.length) for (const tier of pricing.tiers) {
      const provenance = tier.evidence ?? pricing.evidence, historical = provenance?.status === "retained";
      rows.push({ kind: historical ? "historical" : "published", label: historical ? "上次价格" : currentLabel, amount: pricingLabel({ ...pricing,
        tiers: [tier], ...(pricing.kind !== "token" ? { unitAmount: undefined } : {}) }), checkedAt: instant(provenance?.checkedAt ?? pricing.checkedAt),
      sourceUrl: source(provenance?.sourceUrl ?? pricing.sourceUrl) });
    } else rows.push({ kind: quote.historical ? "historical" : "published", label: quote.historical ? "上次价格" : currentLabel, amount: pricingLabel(pricing),
      checkedAt: instant(pricing.evidence?.checkedAt ?? pricing.checkedAt), sourceUrl: source(pricing.evidence?.sourceUrl ?? pricing.sourceUrl) });
  }
  const evidence = model.metadata?.catalogPriceEvidence as CatalogModelPriceEvidence | undefined;
  if (evidence?.schemaVersion === 1) for (const entry of evidence.entries ?? []) {
    if (entry.status === "explicit-unpublished" && entry.unpublishedCycles >= 3) rows.push({ kind: "published", label: "价格不再公布", amount: "—",
      checkedAt: instant(entry.checkedAt), sourceUrl: source(entry.sourceUrl), ...(entry.operation ? { scope: entry.operation } : {}) });
    for (const item of entry.history) rows.push({ kind: "historical", label: "历史公布价", amount: item.pricing ? pricingLabel(item.pricing) : item.label ?? "—",
      checkedAt: instant(item.checkedAt), sourceUrl: source(item.sourceUrl), ...(entry.operation ? { scope: entry.operation } : {}) });
  }
  const seen = new Set<string>();
  for (const measured of quote.measured) {
    const signature = JSON.stringify(measured); if (seen.has(signature)) continue; seen.add(signature);
    const charge = object(measured.actualCharge), amount = measured.amount ?? charge.amount, currency = measured.currency ?? charge.currency,
      unit = measured.unit ?? charge.unit;
    const verified = measured.parameterScope === "exact" && (typeof measured.requestId === "string" && charge.requestId === measured.requestId ||
      typeof measured.providerTaskId === "string" && charge.taskId === measured.providerTaskId);
    rows.push({ kind: "measured", label: verified ? "账单实测 · 仅对应请求" : "历史扣费记录 · 仅原范围", amount:
      typeof amount === "number" && Number.isFinite(amount) && amount >= 0 ? `${amount}${typeof currency === "string" && currency ? " " + currency : " 账户计价单位"}${unit === "image" ? " / 张" : unit === "request" ? " / 次" : unit === "second" ? " / 秒" : ""}` : "—",
      checkedAt: instant(measured.checkedAt), sourceUrl: source(measured.sourceUrl ?? charge.sourceUrl), scope: parameterScope(measured.parameters) || "原请求参数未记录" });
  }
  return rows;
}
