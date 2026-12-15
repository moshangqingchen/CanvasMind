const origin = "https://api.eaheng.com";
const snapshotAt = "2026-11-23T10:10:55.182Z";
const sampledIds = ["gpt-image-2", "gpt-image-2.5", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
type Interval = { resolution: string; rawAmount: number };
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Both statements are shown in the same supplier plaza. Neither supplies a final total. */
export function monsterImageBillingConflict(input: {
  siteUrl?: string | undefined; groupId: unknown; groupName?: unknown; description: unknown; modelId: string; checkedAt: string; pricing?: unknown; saved?: boolean;
}) {
  const currentImage26 = input.modelId === "gpt-image-2.6";
  if (!/^https:\/\/api\.eaheng\.com(?:\/v1)?\/?$/u.test(input.siteUrl ?? "") || String(input.groupId) !== "18" ||
      typeof input.description !== "string" || !/token\s*计费/iu.test(input.description) ||
      !(sampledIds.includes(input.modelId) || currentImage26 && input.pricing !== undefined)) return;
  let checkedAt = input.checkedAt;
  let values: Interval[];
  if (input.saved && input.pricing === undefined && Date.parse(checkedAt) <= Date.parse(snapshotAt)) {
    // This exact group and each of the six IDs returned these three raw fields in the 2026-11-23 plaza.
    checkedAt = snapshotAt;
    values = [{ resolution: "1K", rawAmount: .134 }, { resolution: "2K", rawAmount: .201 }, { resolution: "4K", rawAmount: .268 }];
  } else {
    const raw = object(input.pricing);
    if (raw.billing_mode !== "image" || !Array.isArray(raw.intervals)) return;
    values = raw.intervals.flatMap(value => {
      const tier = object(value);
      return typeof tier.tier_label === "string" && /^[124]K$/u.test(tier.tier_label) &&
        typeof tier.per_request_price === "number" && Number.isFinite(tier.per_request_price) && tier.per_request_price >= 0
        ? [{ resolution: tier.tier_label, rawAmount: tier.per_request_price }] : [];
    });
    if (!values.length) return;
    if (currentImage26 && (raw.intervals.length !== 3 || new Set(values.map(v => v.resolution)).size !== 3)) return;
  }
  const titlePrice = currentImage26 && typeof input.groupName === "string"
    ? /2\.6\s*Max\s*高质量\s*(\d+(?:\.\d+)?)\s*[/／]\s*张/iu.exec(input.groupName) : undefined;
  return { supplierPriceConflict: true, priceStatus: "conflict", priceLabel: "按档与 Token 计费说明冲突",
    priceSource: "supplier-catalog", supplierPriceGroupId: "18", priceCheckedAt: checkedAt,
    supplierPriceAlternatives: [
      { label: "模型广场分档原价", fieldPath: "pricing.intervals[].per_request_price（分组倍率前）", values,
        ...(currentImage26 ? { rawCurrency: object(input.pricing).currency ?? null, displayCurrency: "USD" } : { rawCurrency: "USD" }),
        sourceUrl: origin + "/api/v1/model-plaza", checkedAt },
      { label: "分组计费说明", text: "按 Token 计费，价格随型号和质量变化", sourceUrl: origin + "/api/v1/groups/available", checkedAt },
      ...(titlePrice ? [{ label: "分组名称中的 2.6Max 高质量报价", text: String(input.groupName), rawAmount: Number(titlePrice[1]),
        unit: "image", rawCurrency: null, sourceUrl: origin + "/api/v1/model-plaza", checkedAt }] : []),
    ] };
}
