import type { ModelDescriptor } from "./contracts.js";
import { applyUserImageSizePresets } from "./image-size-presets.js";

export const CHENTU_AZ_IMAGE_MODELS = [
  "AZ-gpt-image-2",
  "AZ-gpt-image-2.5-flare",
  "AZ-gpt-image-2.5-sunburst",
] as const;

export function isChentuAzImageModel(id: string): boolean {
  return (CHENTU_AZ_IMAGE_MODELS as readonly string[]).includes(id);
}

export const CHENTU_AZ_IMAGE_SIZES = [
  "1024x1024",
  "1536x1024",
  "1024x1536",
  "1824x1024",
  "1024x1824",
  "1792x768",
  "768x1792",
  "1024x768",
  "768x1024",
] as const;

/** Exact keyed generation/edit probes; see docs/chentu-az-live-test-2026-09-15.md. */
export function chentuAzImageDescriptor(
  id: string,
  group?: string,
): ModelDescriptor | undefined {
  if (
    !isChentuAzImageModel(id) ||
    (group && !["image2官key", "image2官key生图"].includes(group))
  )
    return undefined;
  return {
    id,
    name: id,
    operations: ["image.generate", "image.edit"],
    inputKinds: ["text", "image"],
    outputKinds: ["image"],
    parameters: [
      {
        key: "size",
        label: "输出尺寸（1K 实测）",
        control: "select",
        valueType: "string",
        default: "1024x1024",
        options: CHENTU_AZ_IMAGE_SIZES.map((value, index) => ({
          label: `1K · ${["1:1", "3:2", "2:3", "16:9", "9:16", "21:9", "9:21", "4:3", "3:4"][index]} · ${value.replace("x", " × ")}`,
          value,
        })),
        description: "当前官 key 分组仅接受 1K 档；2K 和 4K 已实测被拒绝。",
      },
      {
        key: "quality",
        label: "质量（渠道限定）",
        control: "select",
        valueType: "string",
        default: "low",
        options: [{ label: "low（1K 渠道已验证）", value: "low" }],
        description:
          "此渠道将 medium/high 用于选择 2K/4K，AZ 型号会被拒绝；不能套用 Adobe 的 max 质量。",
      },
    ],
    limits: {
      maxInputImages: 1,
      supportedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
    },
    metadata: {
      supplier: "chentu",
      protocol: "openai-images",
      canvasRunnable: true,
      fixedOutputCount: 1,
      fixedQuality: "low",
      imageQualitySource: "key-group",
      supportsImageEdit: true,
      azVerifiedAt: "2026-09-15",
      verificationSource: "docs/chentu-az-live-test-2026-09-15.md",
      imageSupportedResolutions: ["1K"],
      imageUnsupportedResolutions: ["2K", "4K"],
      ratioVerificationSource: "docs/chentu-az-ratio-test-2026-09-15.md",
    },
  };
}

/** The token group's new full IDs do not inherit the older official-key
 * group's paid 1K/low limitation. Pixels and max are application presets;
 * this projection makes no claim that those outputs were generated or billed.
 */
export function applyChentuAzTokenImageCapabilities(
  connection: { provider: string; config: Readonly<Record<string, unknown>> },
  model: ModelDescriptor,
): ModelDescriptor {
  const config = connection.config;
  if (connection.provider !== "openai" || config.manualProtocol === true || config.supplierArchived === true ||
      ["agent", "disabled"].includes(String(config.usage)) ||
      !["AZ-gpt-image-2.5-flare", "AZ-gpt-image-2.5-sunburst", "AZ-gpt-image-2.6-flare", "AZ-gpt-image-2.6-sunburst"].includes(model.id) ||
      String(config.accountKeyGroupId ?? config.accountKeyGroup ?? config.modelGroup ?? "") !== "az渠道image系列token计费" ||
      model.metadata?.source === "manual" || model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test" ||
      model.metadata?.protocol && model.metadata.protocol !== "openai-images") return model;
  try {
    const url = new URL(String(config.baseUrl ?? ""));
    if (url.protocol !== "https:" || url.hostname !== "tu.988236.xyz" || url.port || url.username || url.password ||
        url.search || url.hash || !["/", "/v1", "/v1/"].includes(url.pathname)) return model;
  } catch { return model; }
  if (!model.operations.some(operation => operation.startsWith("image."))) return model;
  const parameters = [...model.parameters ?? []];
  if (!parameters.some(parameter => parameter.key === "size")) parameters.push({
    key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", allowCustomValue: true,
    description: "使用用户指定的档位与比例尺寸预设，按所选宽高发送。",
  });
  return applyUserImageSizePresets({ ...model, parameters, metadata: { ...model.metadata,
    supplier: "chentu", protocol: "openai-images", modelGroup: "az渠道image系列token计费",
    imageSizeContract: "chentu-az-token-user-presets-20261029",
  } });
}
