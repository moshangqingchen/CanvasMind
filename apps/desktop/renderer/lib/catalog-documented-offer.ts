import type { SupplierRecord } from "@super-canvas/db";
import { applySecureSkillImageCapabilities, chentuDecemberOfferContract, cangyuanVideoModel, isCangyuanVideoModel, type ModelDescriptor } from "@super-canvas/providers";
import { cangyuanCurrentModel, isCangyuanTopazId } from "@super-canvas/providers/cangyuan-current-models";
import { remainingVideoModel } from "@super-canvas/providers/remaining-video-contracts";
import { applyChuangxiangCurrentImageCapabilities, CHUANGXIANG_SERIES_MODEL } from "@super-canvas/providers/chuangxiang-image-contract";
import { catalogPriceDescriptor } from "./supplier-catalog-price-merge";

type Group = SupplierRecord["catalog"]["groups"][number];
type Offer = Group["models"][number] & Partial<Pick<ModelDescriptor, "parameters" | "pricing">>;
type Site = Pick<SupplierRecord, "apiUrl" | "siteUrl">;
const isDocumentedOrigin = (url: string | undefined, origin: string) => {
  if (!url) return false;
  try {
    const target = new URL(url);
    return target.origin === origin && !target.username && !target.password && !target.search && !target.hash && /^(?:\/v1)?\/?$/u.test(target.pathname);
  } catch { return false; }
};

/** A public offer confirms membership of the marketplace group only. Recover fields from that
 * supplier's dedicated contract even after a previous refresh stored a pricing-only card. */
export function documentedCatalogOffer(site: Site | undefined, group: Group, offer: Offer): Offer {
  if (!site || group.source === "manual" || group.status === "missing" || group.details?.stale === true ||
      ["manual", "paid-test"].includes(String(offer.metadata?.source)) || offer.metadata?.protocolEvidence === "paid-test") return offer;
  const origin = site.apiUrl || site.siteUrl;
  const id = offer.id;
  const documented = chentuDecemberOfferContract(origin, group.id, id);
  if (documented) return { ...offer, ...documented, metadata: { ...offer.metadata, ...documented.metadata } };
  let contract: ModelDescriptor;
  if (id === CHUANGXIANG_SERIES_MODEL && offer.capability === "image" && String(group.supplierGroupId) === "43" &&
      isDocumentedOrigin(origin, "https://vapi.chuangxiangai.asia")) {
    contract = applyChuangxiangCurrentImageCapabilities({ provider: "openai", config: { baseUrl: origin, accountKeyGroup: "生图", accountKeyGroupId: "43" } },
      catalogPriceDescriptor(offer));
  } else if (isDocumentedOrigin(origin, "https://token.secure-skill.com") && String(group.supplierGroupId) === "76" &&
    /^gpt-image-(?:2|2\.[56]-(?:flare|sunburst))$/u.test(id)) {
    const descriptor = catalogPriceDescriptor(offer);
    contract = applySecureSkillImageCapabilities({ provider: "openai", config: { baseUrl: origin, accountKeyGroupId: group.supplierGroupId } },
      { ...descriptor, operations: ["image.generate", "image.edit"], inputKinds: ["text", "image", "image[]"], outputKinds: ["image"] });
    offer = { ...offer, capability: "image", protocol: "openai-images" };
  } else if (isDocumentedOrigin(origin, "https://token.secure-skill.com") && (id === "magi-2" || id === "magi-2-times" ||
    (id === "kling-video-v4" && String(group.supplierGroupId) === "77"))) {
    const model = remainingVideoModel("secure", id, catalogPriceDescriptor(offer), { baseUrl: origin, group: group.id, officialGroupId: group.supplierGroupId });
    if (!model) return offer;
    contract = model;
    offer = { ...offer, capability: "video", protocol: "openai-videos" };
  } else if (isDocumentedOrigin(origin, "https://ai.cangyuansuanli.cn") || isDocumentedOrigin(origin, "https://direct-api.cangyuansuanli.cn")) {
    const image = offer.capability === "image", video = offer.capability === "video";
    if (!(image || video) || (group.id !== (image ? "IMAGE" : "VIDEO") && group.id !== "全模型-无claude/gpt")) return offer;
    if ((image && (id === "midjourney" || id === "doubao-seedream-5-5-x" || /^gpt-image-(?:2|2\.[56]-(?:flare|sunburst))-[124]k$/u.test(id))) || (isCangyuanTopazId(id) && (id === "topaz-video-upscale") === video))
      contract = cangyuanCurrentModel(catalogPriceDescriptor(offer));
    else if (video && isCangyuanVideoModel(id)) contract = cangyuanVideoModel(catalogPriceDescriptor(offer));
    else return offer;
  } else return offer;
  if (!contract.parameters?.length) return offer;
  const metadata: Record<string, unknown> = { ...offer.metadata, ...contract.metadata, modelScopeOperations: [...contract.operations] };
  // A plaza declaration must not grant a Key permission to submit.
  if (offer.metadata?.canvasRunnable === undefined) delete metadata.canvasRunnable;
  else metadata.canvasRunnable = offer.metadata.canvasRunnable;
  const next: Offer = { ...offer, inputKinds: contract.inputKinds, outputKinds: contract.outputKinds, limits: contract.limits,
    parameters: contract.parameters, metadata, ...(contract.pricing ? { pricing: contract.pricing } : {}) };
  if (contract.metadata?.topazPostProcessing === true && offer.metadata?.priceSource !== "manual" && offer.metadata?.customBilling !== true &&
      offer.metadata?.priceSource !== "generated-result") {
    delete next.pricing;
    delete metadata.officialCatalogPricing;
    const condition = contract.metadata.priceConditions;
    if (typeof metadata.topazTariffLabel === "string") next.priceLabel = metadata.priceLabel = metadata.topazTariffLabel;
    else if (typeof condition === "string") next.priceLabel = metadata.priceLabel = `按${condition}计费`;
  }
  return next;
}
