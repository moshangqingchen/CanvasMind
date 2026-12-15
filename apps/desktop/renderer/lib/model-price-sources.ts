import type { ModelDescriptor, SupplierCatalogDiscovery } from "@super-canvas/providers";

type Group = SupplierCatalogDiscovery["groups"][number];
type Row = Record<string, unknown>;
const record = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const amount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const instant = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const money = (n: number) => Number(n.toFixed(2)) === n ? n.toFixed(2) : String(n);
const mikoto = "https://api.mikoto.vip";
const secure = "https://token.secure-skill.com";
const jijiu = "https://newapi.jijiucanvas.com";
const groupPath = "/api/v1/groups/available";

export function priceIsProtected(model: ModelDescriptor) {
  const md = model.metadata;
  return !!(md?.customBilling || md?.measuredPrice || md?.supplierPriceConflict || md?.priceStatus === "conflict" ||
    ["manual", "generated-result"].includes(String(md?.priceSource)) || ["manual", "paid-test"].includes(String(md?.source)) ||
    md?.protocolEvidence === "paid-test");
}

/** Shared image_price_1k can be the price of a different variant. */
function mikotoLine(id: string, description: string) {
  if (id !== "gemini-nano-banana-3" && id !== "gemini-nano-banana-3-8k") return;
  const clauses = description.split(/[\r\n；;]+/u).map(s => s.trim()).filter(s => s.split(/[\s:：]/u)[0] === id);
  if (clauses.length !== 1) return;
  const hit = /^([\w.-]+)[\s:：]+(\d+(?:\.\d+)?)\s*(?:一|每|\/|／)张(?:\s+最多\s*4k)?$/iu.exec(clauses[0]!);
  if (!hit || hit[1] !== id || !amount(Number(hit[2]))) return;
  const large = id.endsWith("-8k");
  if (large && /最多/u.test(hit[0]) || !large && !/最多\s*4k$/iu.test(hit[0])) return;
  return { value: Number(hit[2]), scope: large ? "8K" : "最高 4K", text: clauses[0]! };
}

function uniformBananaPrice(group: Group) {
  const details = group.details;
  const match = /^banana-pro统一价格[，,]\s*(\d+(?:\.\d+)?)元[/／]张分组$/u.exec(details?.description?.trim() ?? "");
  const value = Number(match?.[1]), rates = details?.imagePrices;
  if (!amount(value) || !rates || rates.length !== 3 || (details?.rateMultiplier ?? 1) !== 1 ||
      (details?.imageRateMultiplier ?? 1) !== 1 || !["1K", "2K", "4K"].every(t =>
        rates.some(r => r.resolution === t && r.amount === value))) return;
  return value;
}

/** Only enrich an existing Key row. The group catalog may contain no model list at all. */
export function withGroupDeclaration(model: ModelDescriptor, site: string | undefined, group: Group | undefined, checkedAt: string): ModelDescriptor {
  if (!group?.details || group.details.stale || group.details.source !== "key-groups" || !instant(checkedAt) ||
      priceIsProtected(model) || model.metadata?.publicCatalogOnly || model.metadata?.catalogMembershipVerified === false ||
      group.models.some(row => row.id === model.id && (row.metadata?.supplierPriceConflict || row.metadata?.officialCatalogPricing ||
        row.metadata?.secureSkillCatalogPricing || /[¥￥$]|\d\s*(?:元)?[/／]张/u.test(row.priceLabel ?? "")))) return model;
  const origin = site?.replace(/(?:\/v1)?\/?$/u, "");
  const md = model.metadata;
  if (model.pricing && md?.priceDeclaration === undefined || md?.supplierPriceGroupId && md.supplierPriceGroupId !== group.supplierGroupId ||
      Date.parse(String(model.pricing?.checkedAt ?? md?.priceCheckedAt ?? "")) > Date.parse(checkedAt)) return model;
  let priceLabel: string, text: string, pricing: ModelDescriptor["pricing"];
  if (origin === mikoto && group.supplierGroupId === "28" && group.id === "gemini生图") {
    const line = mikotoLine(model.id, group.details.description ?? "");
    if (!line) return model;
    text = line.text;
    priceLabel = `${line.value}/张（${line.scope}，分组说明）`;
  } else if (origin === secure && group.supplierGroupId === "43" && group.id === "banana-pro统一价格" &&
      ["gemini-2.5-flash-image-preview", "nano-banana-2-lite"].includes(model.id)) {
    const value = uniformBananaPrice(group);
    if (!value) return model;
    text = group.details.description!;
    priceLabel = `¥${value}/张（1K、2K、4K 分组统一价）`;
    if (model.id === "nano-banana-2-lite" && model.metadata?.canvasRunnable !== false && model.operations.some(op => op.startsWith("image."))) {
      pricing = { kind: "tiered", billingUnit: "image", currency: "CNY", confidence: "estimate",
        checkedAt, sourceUrl: origin + groupPath, tiers: [{ id: "1K", label: "1K", price: value,
          conditions: [{ parameter: "image_size", operator: "equals", value: "1K" }] }] };
    }
  } else return model;
  const sourceUrl = origin + groupPath;
  return { ...model, ...(pricing ? { pricing } : {}), metadata: { ...md, priceLabel, priceSource: "supplier-group",
    priceStatus: "published", priceCheckedAt: checkedAt, priceSourceUrl: sourceUrl, supplierPriceGroup: group.id,
    supplierPriceGroupId: group.supplierGroupId, priceDeclaration: { modelId: model.id, text, groupId: group.supplierGroupId, sourceUrl, checkedAt } } };
}

export interface ChargeSummary {
  operation: "image.generate" | "image.edit";
  size: string;
  count: number;
  amount: number;
  lastBilledAt: string;
}

export type AccountPriceReference = {
  version: 1; modelId: string; group: string; identity: string; checkedAt: string;
} & ({ kind: "charges"; samples: ChargeSummary[] } | { kind: "directory"; amount: number; verifiedAt: string });

export interface PriceNote {
  kind: "conflict" | "charges" | "directory";
  label: string;
  hint: string;
  sourceUrl: string;
  checkedAt: string;
}

export const jijiuDefaultIds = ["gemini-3-pro-image", "gemini-3.1-flash-image", "gpt-image-2-2K/4K",
  "gpt-image-2.6", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];

export function conflictPriceNote(model: ModelDescriptor): PriceNote | undefined {
  const md = model.metadata;
  if (md?.supplierPriceConflict !== true || !Array.isArray(md.supplierPriceAlternatives) ||
      !instant(md.priceCheckedAt) || model.pricing || md.customBilling || md.priceSource === "manual") return;
  const alternatives = md.supplierPriceAlternatives.map(record);
  const first = alternatives[0];
  if (!first || typeof first.sourceUrl !== "string") return;
  const base = { kind: "conflict" as const, sourceUrl: first.sourceUrl, checkedAt: md.priceCheckedAt };
  if (model.id === "doubao-seedream-5-5-x" && ["IMAGE", "全模型-无claude/gpt"].includes(String(md.supplierPriceGroup ?? md.marketplaceGroup)) &&
      first.sourceUrl === "https://ai.cangyuansuanli.cn/api/pricing" && amount(first.model_price) && typeof first.billing_expr === "string") {
    const formula = /^tier\("default",n\*(\d+(?:\.\d+)?)\)$/u.exec(first.billing_expr.replace(/\s/gu, ""));
    const rate = Number(formula?.[1]);
    if (!amount(rate) || first.model_price === rate) return;
    const value = `基础 ¥${first.model_price} · 公式 ¥${money(rate)}/张`;
    return { ...base, label: `${value}（冲突）`, hint: `${value}。目录的 model_price 与 billing_expr 不一致，暂不计算总价。` };
  }
  if (first.sourceUrl !== "https://api.eaheng.com/api/v1/model-plaza" || md.supplierPriceGroupId !== "18" ||
      !/^gpt-image-2(?:\.[56](?:-flare|-sunburst)?)?$/u.test(model.id) || !Array.isArray(first.values) ||
      !alternatives.some(row => row.sourceUrl === "https://api.eaheng.com/api/v1/groups/available" && /Token/iu.test(String(row.text))) ||
      (first.rawCurrency ?? first.displayCurrency) !== "USD") return;
  const tiers = first.values.map(record);
  if (tiers.length !== 3 || !["1K", "2K", "4K"].every(t => tiers.some(v => v.resolution === t && amount(v.rawAmount)))) return;
  const rates = tiers.map(t => Number(t.rawAmount)).sort((a, b) => a - b);
  const range = [...new Set([rates[0], rates[2]])].map(v => `$${money(v!)}`).join("–");
  return { ...base, label: `分档 ${range} · Token 冲突`,
    hint: `模型广场 1K、2K、4K 分组倍率前为 ${range}，分组说明要求按 Token 计费。两者无法合并为单张结算价。` };
}

/** These notes must never enter StructuredModelPricing, sorting by cost or request validation. */
export function modelPriceNote(model: ModelDescriptor, operation?: string): PriceNote | undefined {
  const conflict = conflictPriceNote(model);
  if (conflict) return conflict;
  const md = model.metadata, ref = md?.accountPriceReference as AccountPriceReference | undefined;
  if (!ref || ref.version !== 1 || !ref.identity || ref.modelId !== model.id || !instant(ref.checkedAt) ||
      model.pricing || priceIsProtected(model) || md?.publicCatalogOnly || md?.catalogMembershipVerified === false ||
      md?.supplierPriceGroup !== ref.group || md?.priceDeclaration) return;
  const checkedAt = ref.checkedAt;
  if (ref.kind === "directory" && ref.group === "视频-MnimaxH3" && !md.supplierPriceGroupId &&
      jijiuDefaultIds.includes(model.id) && instant(ref.verifiedAt) && amount(ref.amount)) {
    const scope = model.id.startsWith("gpt-image-2.6") ? "1K " : "";
    const label = `default 参考 · ${scope}¥${ref.amount}/请求`;
    return { kind: ref.kind, checkedAt, label, sourceUrl: jijiu + "/api/pricing",
      hint: `${label}。令牌未指定分组，账号组为 default。此为账号目录价，原连接的分组、权限和计费均未改动。` };
  }
  if (ref.kind !== "charges" || ref.group !== "生图（2k4k 高质量）" || md.supplierPriceGroupId !== "39" ||
      model.id !== "gpt-image-2.6-sunburst" || !Array.isArray(ref.samples)) return;
  const rows = ref.samples.filter(r => r && (!operation || r.operation === operation) &&
    ["image.generate", "image.edit"].includes(r.operation) && amount(r.amount) && instant(r.lastBilledAt) &&
    /^\d{3,5}x\d{3,5}$/u.test(r.size) && Number.isSafeInteger(r.count) && r.count > 0);
  if (!rows.length) return;
  const prices = [...new Set(rows.map(r => r.amount))].sort((a, b) => a - b);
  const label = `4K 实扣 $${prices[0]}${prices.length > 1 ? "–$" + prices.at(-1) : ""}/张`;
  const details = rows.map(r => `${r.operation === "image.edit" ? "编辑" : "生成"} ${r.size} × ${r.count} 笔，每笔 $${r.amount}`).join("；");
  return { kind: ref.kind, label, checkedAt, sourceUrl: mikoto + "/api/v1/usage",
    hint: `4K 单张历史账单。${details}。账单未列质量，仅供对应操作参考。` };
}
