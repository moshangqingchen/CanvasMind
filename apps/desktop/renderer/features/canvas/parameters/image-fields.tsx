"use client";
import type { ReactNode } from "react";
import { Settings2 } from "lucide-react";
import type { ModelDescriptor, ModelParameterDescriptor, ProviderOperation, ValidationIssue } from "@super-canvas/providers";
import { AdvancedSection } from "../../../ui/AdvancedSection";
import { ResolutionSegments } from "./resolution-segments";
import { imageTierUnitPrice } from "./image-tier-price";
import { advancedParameterSummary } from "./advanced-parameter-summary";
import { imageTierPresentation, planImageResolutionModelChange } from "./image-tier-selection";
import type { ImageResolutionModelSelection } from "./image-tier-selection";

export interface ImageFieldsProps {
  model?: ModelDescriptor | null;
  models: readonly ModelDescriptor[];
  connectionIdentity: string;
  provider: string;
  operation: ProviderOperation;
  parameters: Readonly<Record<string, unknown>>;
  descriptors: readonly ModelParameterDescriptor[];
  issues: readonly Pick<ValidationIssue, "path">[];
  common: ReactNode;
  advanced: ReactNode;
  customSize?: boolean;
  advancedRequest?: number;
  onResolutionModelChange?: (selection: ImageResolutionModelSelection) => void;
}

/** One common/advanced layout owns both portions of a mounted size controller. */
export function ImageFields({ model, models, connectionIdentity, provider, operation, parameters, descriptors, issues,
  common, advanced, customSize, advancedRequest = 0, onResolutionModelChange }: ImageFieldsProps) {
  const tiers = imageTierPresentation({ selected: model, models, connectionIdentity, provider, parameters, operation });
  const summary = advancedParameterSummary({ model, descriptors, parameters, issues, customSize });
  const attentionKey = summary.attentionKey || advancedRequest
    ? JSON.stringify([connectionIdentity, model?.id, summary.attentionKey, advancedRequest]) : undefined;
  return <div className="image-parameter-fields">
    <section className="parameter-section" aria-label="常用参数" data-parameter-section="image-common">
      {tiers.kind === "model" && <div className="field image-tier-field">
        <ResolutionSegments heading={<label>分辨率</label>} compactPrices animated label="输出分辨率档位" value={model?.id ?? ""} options={tiers.choices.map(choice => {
          const plan = model && planImageResolutionModelChange({ models, connectionIdentity, provider, currentModelId: model.id,
            targetModelId: choice.model.id, parameters, operation });
          const candidateParameters = plan?.parameters ?? parameters;
          const price = plan || choice.model.id === model?.id ? imageTierUnitPrice(choice.model, candidateParameters, operation) : "—";
          return { value: choice.model.id, label: choice.tier, detail: price,
            disabled: choice.model.id !== model?.id && (!plan || !onResolutionModelChange),
            title: choice.model.id };
        })} onChange={targetModelId => {
          if (!model || targetModelId === model.id) return;
          onResolutionModelChange?.({ targetModelId, expectedModelId: model.id, expectedConnectionIdentity: connectionIdentity });
        }} />
      </div>}
      {tiers.kind === "fixed" && tiers.fixedTier && <div className="field image-tier-field" aria-label="固定分辨率">
        <label>分辨率</label><span className="parameter-fixed-value">{tiers.fixedTier}</span>
      </div>}
      <div className="parameter-grid">{common}</div>
    </section>
    <AdvancedSection className="image-advanced-section" summary={<><Settings2 size={16} aria-hidden="true"/>{summary.summary}</>}
      attentionKey={attentionKey} ariaLabel="高级设置">
      <div className="parameter-grid image-advanced-fields">{advanced}</div>
    </AdvancedSection>
  </div>;
}
