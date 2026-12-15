import type { ModelDescriptor, ModelParameterDescriptor } from "./contracts.js";
import type { ImageEditingConnection } from "./image-editing-capabilities.js";
import { applyVerifiedImageEditingCapabilities } from "./image-editing-capabilities.js";
import { applyCOpenImageCapabilities } from "./c-open-image-contract.js";
import { applyBananaImageCapabilities } from "./banana-image-contract.js";
import { applyChuangxiangCurrentImageCapabilities } from "./chuangxiang-image-contract.js";
import { applyPdogImageCapabilities } from "./pdog-image-contract.js";
import { applyJiasuImageCapabilities } from "./jiasu-image-contract.js";
import { secureSeedreamImageContract } from "./secure-seedream-image-contract.js";
import { applySecureSkillImageCapabilities } from "./secure-skill-image-contract.js";
import { restoreLangframeImageQualityExamples } from "./langframe-catalog.js";
import { applyJijiuImageCapabilities } from "./jijiu-image-contract.js";
import { applySupplierImageConstraints } from "./supplier-image-constraints.js";
import { applyUserImageSizePresets } from "./image-size-presets.js";
import { applyChentuAzTokenImageCapabilities } from "./chentu-az.js";
import { applyUserImageQualityPresets, isChentuFullParameterImage26 } from "./user-image-quality-presets.js";

/** The existing Images size field carries W/H even when the group has no pixel table. */
export function chentuOpenImageDimensions(model: ModelDescriptor, contract: string, oneK = false): ModelDescriptor {
  const size = model.parameters?.find(parameter => parameter.key === "size");
  if (model.metadata?.imageSizeOptionsCompleteEnum === true ||
      size?.options?.some(option => /^(?:[124]K|\d+:\d+)$/iu.test(String(option.value)))) return model;
  const parameters: ModelParameterDescriptor[] = [
    { ...size, key: "size", label: "输出尺寸", control: "dimensions", valueType: "string",
      default: size?.default ?? "auto", allowCustomValue: true, options: size?.options ?? [{ value: "auto", label: "自动" }],
      description: "使用现有 Images 接口的 size 字段发送所选宽高；预设为用户指定，实际输出以原图为准。",
      operations: size?.operations ?? ["image.generate", "image.edit"] },
    ...(model.parameters ?? []).filter(parameter => parameter.key !== "size"),
  ];
  if (!parameters.some(parameter => parameter.key === "aspect_ratio")) parameters.push({
    key: "aspect_ratio", label: "画面比例偏好", control: "text", valueType: "string", default: "auto", allowCustomValue: true,
    description: "通过所选 size 宽高表达比例，保存原值，不添加独立上游比例字段。", operations: ["image.generate", "image.edit"],
  });
  return { ...model, parameters, metadata: { ...model.metadata, protocol: "openai-images",
    imageNativeParameterContract: true, imageOpenSizePreferences: true, imageSizeOptionsCompleteEnum: false, imageMenuContract: contract,
    ...(oneK ? { imageFixedResolution: "1K", imageSizeContract: "group-1k-only" } : {}) } };
}

/** Restore the same controls in the saved menu, renderer and request adapter. */
export function applyChentuFullParameterImage26Contract(connection: ImageEditingConnection, model: ModelDescriptor): ModelDescriptor {
  const config = connection.config;
  const group = String(config.accountKeyGroup ?? config.modelGroup ?? "");
  if (connection.provider !== "openai" || !isChentuFullParameterImage26(model.id, group) ||
      !/^https:\/\/tu\.988236\.xyz(?:\/v1)?\/?$/u.test(String(config.baseUrl)) ||
      config.manualProtocol === true || config.supplierArchived === true || ["agent", "disabled"].includes(String(config.usage)) ||
      ["manual", "paid-test"].includes(String(model.metadata?.source)) || model.metadata?.protocolEvidence === "paid-test" ||
      !model.operations.some(operation => operation.startsWith("image.")) || ["empty", "unauthorized"].includes(String(config.modelScanStatus)) ||
      !Array.isArray(config.scannedModelIds) || !config.scannedModelIds.includes(model.id) ||
      config.accountKeyGroup !== undefined && config.modelGroup !== undefined && config.accountKeyGroup !== config.modelGroup) return model;
  return chentuOpenImageDimensions(applyUserImageQualityPresets(model, group), "chentu-image26-open-request");
}

/**
 * Rebuild the shared image contract from an already-read, exact model record.
 * Each supplier projection retains its own origin/group/model guard. This is
 * pure: it neither discovers models nor changes a connection or saved choice.
 * Keep transport-specific enrichment upstream and application presets last.
 */
export function resolveImageModelContract(
  connection: ImageEditingConnection,
  model: ModelDescriptor,
): ModelDescriptor {
  if (connection.config.manualProtocol === true || model.metadata?.source === "manual" ||
      model.metadata?.source === "paid-test" || model.metadata?.protocolEvidence === "paid-test") return model;
  let current = applyCOpenImageCapabilities(connection, model);
  current = applyBananaImageCapabilities(connection, current);
  current = applyChuangxiangCurrentImageCapabilities(connection, current);
  current = applyPdogImageCapabilities(connection, current);
  current = applyJiasuImageCapabilities(connection, current);
  current = secureSeedreamImageContract(connection, current);
  current = applySecureSkillImageCapabilities(connection, current);
  current = applyJijiuImageCapabilities(connection, current);
  current = applyChentuAzTokenImageCapabilities(connection, current);
  current = applyChentuFullParameterImage26Contract(connection, current);
  current = applySupplierImageConstraints(connection, current);
  current = applyVerifiedImageEditingCapabilities(connection, current);
  if (connection.provider === "langframe") current = restoreLangframeImageQualityExamples(current, connection.config.baseUrl);
  return applyUserImageSizePresets(current);
}

export { secureSeedreamImageContract } from "./secure-seedream-image-contract.js";
