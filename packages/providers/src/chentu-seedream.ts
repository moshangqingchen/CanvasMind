import type { ModelDescriptor } from "./contracts.js";
import { applyUserImageSizePresets } from "./image-size-presets.js";

export function isChentuSeedreamOffer(id: string, group?: string): boolean {
  return (group === "seedream生图" || group === "seedream稳定生图") &&
    (id === "seedream-5.0-pro" || id === "seedream-5.5" || group === "seedream稳定生图" && id === "seedream-5.0-pro全参");
}

/** The image guide accepts exact Key aliases. Editing needs channel-specific evidence. */
export function chentuSeedreamDescriptor(id: string, group?: string): ModelDescriptor | undefined {
  if (!isChentuSeedreamOffer(id, group)) return;
  return applyUserImageSizePresets({
    id, name: id, operations: ["image.generate"], inputKinds: ["text"], outputKinds: ["image"],
    parameters: [
      { key: "size", label: "输出尺寸", control: "dimensions", valueType: "string", allowCustomValue: true,
        description: "按选择的宽高发送 size。该组未列出专属像素范围。" },
      { key: "n", label: "生成张数", control: "number", valueType: "integer", min: 1, step: 1, default: 1 },
      { key: "response_format", label: "返回方式", control: "select", valueType: "string",
        options: [{ label: "链接", value: "url" }, { label: "Base64", value: "b64_json" }] },
    ],
    metadata: {
      supplier: "chentu", modelGroup: group, protocol: "openai-images", protocolEvidence: "supplier-documentation",
      documentationUrl: "https://tu.988236.xyz/docs/api-video-image.zh-CN.md", documentationUpdatedAt: "2026-12-05",
      marketplaceSourceUrl: "https://tu.988236.xyz/api/pricing", endpointPath: "/v1/images/generations", endpointMethod: "POST",
      operationsSource: "declared", generationVerified: false,
      imageParameterContractNote: "文生图使用辰途通用图片接口。当前分组的编辑能力、质量枚举和张数上限尚未公布。",
    },
  });
}
