/** The supplier charges input-video seconds separately from generated seconds. */
export interface MiaowuInputVideoPricing {
  version: 1;
  modelId: string;
  group: string;
  currency: "CNY" | "USD";
  unit: "second";
  sourceUrl: string;
  checkedAt: string;
  status?: "invalid";
  rules?: readonly { resolution?: string; price: number }[];
}
export interface MiaowuInputVideoQuote {
  applies: boolean;
  complete: boolean;
  currency?: string;
  rate?: number;
  seconds?: number;
  additionalAmount?: number;
  reason?: string;
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Duration context must come from measured input assets, never requested output duration. */
export function quoteMiaowuInputVideo(model: { id?: string; metadata?: Readonly<Record<string, unknown>> }, parameters: Readonly<Record<string, unknown>> = {}): MiaowuInputVideoQuote {
  const value = model.metadata?.miaowuInputVideoPricing;
  if (value === undefined) return { applies: false, complete: true, additionalAmount: 0 };
  const videos = parameters.video_urls ?? parameters.reference_videos;
  const explicit = parameters.has_reference_video;
  if (videos !== undefined && (!Array.isArray(videos) || videos.some(v => typeof v !== "string" && !object(v) || typeof v === "string" && !v.trim())))
    return { applies: true, complete: false, reason: "参考视频列表必须是有效数组，不能用无视频标记覆盖无效列表" };
  if (explicit !== undefined && typeof explicit !== "boolean") return { applies: true, complete: false, reason: "参考视频状态必须是布尔值" };
  const present = explicit === true || Array.isArray(videos) && videos.length > 0 ? true
    : explicit === false || Array.isArray(videos) && videos.length === 0 ? false : undefined;
  if (explicit === false && Array.isArray(videos) && videos.length) return { applies: true, complete: false, reason: "参考视频状态与实际列表冲突，无法估算输入视频费用" };
  if (present === false) return { applies: false, complete: true, additionalAmount: 0 };
  if (!object(value) || value.version !== 1 || value.modelId !== model.id || value.group !== model.metadata?.marketplaceGroup ||
      value.sourceUrl !== `https://api.miaowuai.store/v1/dream/model_schema?model=${encodeURIComponent(model.id ?? "")}` && value.sourceUrl !== "https://api.miaowuai.store/v1/dream/model_list" && value.sourceUrl !== "https://api.miaowuai.store/api/pricing" ||
      value.unit !== "second" || !["CNY", "USD"].includes(String(value.currency)) || value.status === "invalid" || !Array.isArray(value.rules) || !value.rules.length)
    return { applies: true, complete: false, reason: "当前分组的输入视频计价合同缺失、冲突或身份不匹配" };
  const currency = String(value.currency);
  if (present === undefined) return { applies: true, complete: false, currency, reason: "尚未确认是否带参考视频，无法给出完整总价" };
  const resolution = parameters.resolution ?? parameters.size;
  const validRules = value.rules.filter(object);
  if (validRules.length !== value.rules.length || validRules.some(r => typeof r.price !== "number" || !Number.isFinite(r.price) || r.price < 0 || r.resolution !== undefined && typeof r.resolution !== "string") ||
      new Set(validRules.map(r => r.resolution ?? "")).size !== validRules.length)
    return { applies: true, complete: false, currency, reason: "输入视频费率表无法唯一匹配" };
  const rule = validRules.find(r => r.resolution === resolution && resolution !== undefined) ?? validRules.find(r => r.resolution === undefined);
  if (!rule) return { applies: true, complete: false, currency, reason: "当前分辨率没有输入视频费率" };
  const rate = rule.price as number;
  let seconds = parameters.reference_video_seconds;
  if (seconds === undefined && Array.isArray(videos) && videos.length && videos.every(v => object(v) && typeof v.durationSeconds === "number" && Number.isFinite(v.durationSeconds) && v.durationSeconds > 0))
    seconds = videos.reduce<number>((sum, v) => sum + (v as { durationSeconds: number }).durationSeconds, 0);
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0)
    return { applies: true, complete: false, currency, rate, reason: "带参考视频时需先取得全部原视频的实际时长，不能按出片时长代算" };
  const additionalAmount = Number((rate * seconds).toPrecision(12));
  if (!Number.isFinite(additionalAmount)) return { applies: true, complete: false, currency, rate, reason: "输入视频费用超出有效范围" };
  return { applies: true, complete: true, currency, rate, seconds, additionalAmount };
}
