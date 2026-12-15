export interface ResultRecoveryEvidence {
  providerTaskStatus?: string;
  recoveryAction?: string;
  errorCode?: string;
}

export const MISSING_OUTPUT_SLOT_CODE = "artifact_output_slot_missing";
export const missingOutputSlotError = () => ({ code: MISSING_OUTPUT_SLOT_CODE, message: "供应商未返回该结果" });

/** A sibling output cannot prove that this particular result slot was saved. */
export function hasArchivedResultSlot(options: {
  outputIndex?: number;
  outputAssetIds?: readonly string[];
  assetId?: string;
  asset?: { id: string; metadata: { fake?: unknown } };
}): boolean {
  if (options.asset?.metadata.fake === true) return false;
  if (options.outputAssetIds) {
    if (Number.isSafeInteger(options.outputIndex) && options.outputIndex! >= 0) {
      const id = options.outputAssetIds[options.outputIndex!];
      return Boolean(id && (!options.asset || options.asset.id === id));
    }
    return Boolean(options.assetId && options.asset?.id === options.assetId && options.outputAssetIds.includes(options.assetId));
  }
  return Boolean(options.assetId && options.asset?.id === options.assetId);
}

/** A network error or a task ID alone never proves generation completed. */
export function hasCompletedProviderResult(evidence: ResultRecoveryEvidence = {}): boolean {
  if ([MISSING_OUTPUT_SLOT_CODE, "MATERIAL_PREPARATION_FAILED", "LOCAL_REFERENCE_ASSET_PREFLIGHT_FAILED"].includes(evidence.errorCode ?? "")) return false;
  if (evidence.providerTaskStatus) return evidence.providerTaskStatus === "succeeded";
  return evidence.recoveryAction === "resume_archive" || evidence.errorCode === "artifact_archive_failed";
}
