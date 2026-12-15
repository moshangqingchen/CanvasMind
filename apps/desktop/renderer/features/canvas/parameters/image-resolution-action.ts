import { planImageResolutionModelChange, type ImageResolutionModelSelection, type ImageTierContext } from "./image-tier-selection";

export type CurrentImageResolutionState = Omit<ImageTierContext, "selected"> & { currentModelId: string };
export type ImageResolutionUpdate = { model: string; parameters: Record<string, unknown>; qualityMode: "custom" };

/** Flush before reading. The rendered selection contains identity, never a parameter snapshot. */
export function applyImageResolutionModelSelection(selection: ImageResolutionModelSelection, effects: {
  finishEdits: () => void;
  readCurrent: () => CurrentImageResolutionState | null;
  commit: (update: ImageResolutionUpdate) => void;
}): boolean {
  effects.finishEdits();
  const current = effects.readCurrent();
  if (!current || current.currentModelId !== selection.expectedModelId ||
      current.connectionIdentity !== selection.expectedConnectionIdentity) return false;
  const plan = planImageResolutionModelChange({ ...current,
    expectedConnectionIdentity: selection.expectedConnectionIdentity, targetModelId: selection.targetModelId });
  if (!plan) return false;
  effects.commit({ model: plan.modelId, parameters: plan.parameters, qualityMode: "custom" });
  return true;
}
