import type { StructuredModelPricing, StructuredPriceTier } from "./contracts.js";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : undefined;
export function isChentuFullParameterImage26PriceGroup(modelId: unknown, group: string): boolean {
  return (modelId === "gpt-image-2.6-sunburst" || modelId === "gpt-image-2.6-flare") &&
    (group === "新渠道image2.5全参" || group === "image2.5全参");
}

type Condition = { field: "quality" | "billing_image_resolution"; value: string; unequal: boolean };
type Branch = { label: string; price: number; conditions?: Condition[]; every?: boolean };

/** Parse only the published image tariff grammar; never execute supplier text. */
function imageBranches(value: unknown): Branch[] | undefined {
  if (typeof value !== "string" || value.length > 4096) return undefined;
  const outer = /^\(([\s\S]+)\)\s*\*\s*image_count$/u.exec(value.trim());
  if (!outer) return undefined;
  let rest = outer[1]!.trim();
  const branches: Branch[] = [];
  while (rest && branches.length < 12) {
    let conditions: Condition[] | undefined, every = false;
    if (!rest.startsWith('tier("')) {
      const question = rest.indexOf("?");
      if (question < 0) return undefined;
      const predicate = rest.slice(0, question).trim();
      const atom = /param\("(quality|billing_image_resolution)"\)\s*(==|!=)\s*"([^"\\]{0,32})"/gu;
      const matches = [...predicate.matchAll(atom)];
      if (!matches.length) return undefined;
      const shape = predicate.replace(atom, "P").replace(/\s/gu, "");
      every = shape === matches.map(() => "P").join("&&");
      if (!every && shape !== matches.map(() => "P").join("||")) return undefined;
      conditions = matches.map(match => ({ field: match[1] as Condition["field"], unequal: match[2] === "!=", value: match[3]! }));
      rest = rest.slice(question + 1).trim();
    }
    const tier = /^tier\("([^"\\]{1,80})",\s*fixed\(\s*(\d+(?:\.\d+)?)\s*\)\s*\)/u.exec(rest);
    if (!tier) return undefined;
    const price = Number(tier[2]);
    if (!Number.isFinite(price)) return undefined;
    branches.push({ label: tier[1]!, price, ...(conditions ? { conditions, every } : {}) });
    rest = rest.slice(tier[0].length).trim();
    if (!conditions) return rest ? undefined : branches;
    if (!rest.startsWith(":")) return undefined;
    rest = rest.slice(1).trim();
  }
  return undefined;
}

/** A group override replaces the global placeholder price, including when its
 * expression cannot be parsed. Currency and group multiplier are applied once.
 */
export function chentuGroupImagePricing(value: unknown, options: {
  supplierSiteUrl?: string | undefined; group: string; multiplier: number; currency?: string | undefined; checkedAt?: string | undefined;
}): { pricing?: StructuredModelPricing; priceLabel: string; billingLabel: string; metadata: RecordValue } | undefined {
  try {
    const url = new URL(options.supplierSiteUrl ?? "");
    if (url.origin !== "https://tu.988236.xyz" || url.username || url.password || url.search || url.hash || !/^(?:\/v1)?\/?$/u.test(url.pathname)) return undefined;
  } catch { return undefined; }
  const row = record(value), override = record(record(row?.group_pricing)?.[options.group]);
  // A resolution override is a final group price. Only the base uses the group multiplier.
  if (row?.model_name === "gemini-nano-banana-3" && !override && row.quota_type === 1 &&
      Array.isArray(row.enable_groups) && row.enable_groups.includes(options.group) &&
      ["低价gemni生图", "稳定gemini生图", "香蕉2和2.1"].includes(options.group)) {
    const special = record(record(row.group_image_resolution_prices)?.[options.group])?.["8K"];
    if (typeof special !== "number" || !Number.isFinite(special) || special < 0 || typeof row.model_price !== "number" ||
        !Number.isFinite(row.model_price * options.multiplier) || row.model_price < 0 || options.multiplier < 0 ||
        !["CNY", "RMB"].includes(String(row.currency ?? options.currency ?? "CNY").toUpperCase())) return;
    const base = Number((row.model_price * options.multiplier).toPrecision(10));
    const pricing: StructuredModelPricing = { kind: "tiered", currency: "CNY", billingUnit: "request", confidence: "exact",
      checkedAt: options.checkedAt ?? "", sourceUrl: "https://tu.988236.xyz/api/pricing", tiers: [
        { id: "8K", label: "8K", price: special, conditionMode: "any",
          conditions: ["image_size", "imageSize", "resolution", "size", "size_tier"].map(parameter => ({ parameter, operator: "equals", value: "8K" })) },
        { id: "base", label: "其他档位", price: base, otherwise: true },
      ] };
    return { pricing, priceLabel: base === special ? `¥${base}/请求` : `1K–4K ¥${base} · 8K ¥${special}/请求`, billingLabel: "按分辨率计次",
      metadata: { chentuImageGroupPricing: true, chentuImagePriceGroup: options.group, chentuPriceSourceUrl: pricing.sourceUrl } };
  }
  // Each full-parameter group has its own multiplier for these per-request
  // rows. The same model in another group can carry a conditional tariff.
  if (row && isChentuFullParameterImage26PriceGroup(row.model_name, options.group) &&
      Array.isArray(row.enable_groups) && row.enable_groups.includes(options.group)) {
    const unit = typeof row.model_price === "number" ? row.model_price * options.multiplier : NaN;
    const sourceUrl = "https://tu.988236.xyz/api/pricing";
    const metadata = { supplierPriceGroup: options.group, chentuPriceSourceUrl: sourceUrl };
    if (row.quota_type !== 1 || row.billing_mode || row.billing_expr || row.billing_usage_schema || row.video_unit_prices ||
        row.request_unit && !["request", "per_request"].includes(String(row.request_unit)) ||
        row.group_pricing !== undefined && (!record(row.group_pricing) || Object.hasOwn(row.group_pricing as RecordValue, options.group)) ||
        !Array.isArray(row.supported_endpoint_types) || !row.supported_endpoint_types.includes("image-generation") ||
        !Number.isFinite(unit) || unit < 0 || options.multiplier < 0 || Number(row.model_price) < 0 ||
        !["CNY", "RMB"].includes(String(row.currency ?? options.currency ?? "CNY").toUpperCase()))
      return { priceLabel: "—", billingLabel: "以平台为准", metadata: { ...metadata, chentuImageGroupPricingIncomplete: true } };
    const unitAmount = Number(unit.toPrecision(10));
    const pricing: StructuredModelPricing = { kind: "per-request", currency: "CNY", unitAmount, sourceUrl,
      checkedAt: options.checkedAt ?? "", confidence: "exact" };
    return { pricing, priceLabel: `¥${unitAmount}/请求`, billingLabel: "按次计费", metadata: { ...metadata, officialCatalogPricing: pricing } };
  }
  if (!row || !override || !Array.isArray(row.enable_groups) || !row.enable_groups.includes(options.group) ||
      !["生图official", "非ad渠道"].includes(options.group)) return undefined;
  const id = String(row.model_name ?? "");
  if (!/^gpt-image-2(?:\.[56]-(?:flare|sunburst))?$/u.test(id) &&
      !["gemini-3-pro-image-preview", "gemini-3.1-flash-image-preview", "gemini-nano-banana-2.1"].includes(id)) return undefined;
  const sourceUrl = "https://tu.988236.xyz/api/pricing", checkedAt = options.checkedAt ?? "";
  const metadata = { chentuImageGroupPricing: true, chentuImageBillingExpression: override.billing_expr,
    chentuImagePriceGroup: options.group, chentuPriceSourceUrl: sourceUrl, chentuPriceCheckedAt: checkedAt };
  const incomplete = { priceLabel: "—", billingLabel: "按图片条件计费", metadata: { ...metadata,
    chentuImageGroupPricingIncomplete: true, priceUnavailableReason: "当前分组图片计价表达式未完整解析" } };
  const branches = override.billing_mode === "tiered_expr" ? imageBranches(override.billing_expr) : undefined;
  const currency = String(options.currency ?? "CNY").toUpperCase();
  if (!branches || !["CNY", "RMB", "USD"].includes(currency) || !Number.isFinite(options.multiplier) || options.multiplier < 0) return incomplete;
  const resolutionDependent = branches.some(branch => branch.conditions?.some(condition => condition.field === "billing_image_resolution"));
  const qualityDependent = branches.some(branch => branch.conditions?.some(condition => condition.field === "quality"));
  const resolutions = resolutionDependent ? ["1K", "2K", "4K"] : [""];
  const qualities = qualityDependent ? [...new Set(branches.flatMap(branch => branch.conditions?.filter(condition => condition.field === "quality").map(condition => condition.value) ?? [])), undefined] : [undefined];
  const tiers: StructuredPriceTier[] = [];
  for (const resolution of resolutions) for (const quality of qualities) {
    const branch = branches.find(branch => {
      if (!branch.conditions) return true;
      const match = (condition: Condition) => {
        const selected = condition.field === "quality" ? quality ?? "" : resolution;
        return condition.unequal ? selected !== condition.value : selected === condition.value;
      };
      return branch.every ? branch.conditions.every(match) : branch.conditions.some(match);
    });
    if (!branch) return incomplete;
    const price = Number((branch.price * options.multiplier).toPrecision(12));
    if (!Number.isFinite(price)) return incomplete;
    const conditions = [...(resolutionDependent ? [{ parameter: "resolution", operator: "equals" as const, value: resolution }] : []),
      ...(quality !== undefined ? [{ parameter: "quality", operator: "equals" as const, value: quality }] : [])];
    tiers.push({ id: `${resolution || "all"}:${quality ?? "default"}`, label: [resolution, quality ?? (qualityDependent ? "其他/默认" : "")].filter(Boolean).join(" / "), price,
      ...(conditions.length ? { conditions, conditionMode: "all" as const } : { otherwise: true }) });
  }
  const pricing: StructuredModelPricing = { kind: "tiered", currency, billingUnit: "image", tiers, sourceUrl, checkedAt, confidence: "exact" };
  const symbol = currency === "USD" ? "$" : "¥";
  const labels = branches.map(branch => `${branch.label} ${symbol}${Number((branch.price * options.multiplier).toPrecision(12))}/张`);
  return { pricing, priceLabel: [...new Set(labels)].join(" · "), billingLabel: "按图片条件计费", metadata };
}
