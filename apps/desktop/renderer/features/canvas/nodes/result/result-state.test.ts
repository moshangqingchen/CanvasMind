import { describe, expect, it } from "vitest";
import type { AssetView, CanvasNodeData } from "../../../../components/types";
import { resultNodeState } from "./result-state";

const asset: AssetView = { id: "result-original", name: "original.png", kind: "image", mimeType: "image/png", size: 12,
  storageKey: "offline/original.png", metadata: {}, createdAt: "2026-11-17T00:00:00.000Z" };
const data = (extra: Partial<CanvasNodeData> = {}): CanvasNodeData => ({ nodeType: "asset-input", label: "图片结果", generatedResult: true,
  generatedStatus: "running", assetKind: "image", ...extra });

describe("generated result fact projection", () => {
  it.each(["blocked", "queued", "submitting", "running", "archiving", "cancel_requested"] as const)("keeps %s pending even if an old asset is present", generatedStatus => {
    const state = resultNodeState(data({ generatedStatus, assetId: asset.id }), asset, "/preview");
    expect(state.generatedPending).toBe(true);
    expect(state.hasArchivedGeneratedMedia).toBe(false);
  });

  it("preserves a failed raw status after a proven original result is recovered", () => {
    const node = data({ generatedStatus: "needs_attention", assetId: asset.id, generatedRecoveryAction: "resume_archive",
      generatedError: { message: "保存中断", code: "artifact_archive_failed" }, generatedDetails: { taskEvidence: { taskId: "original-task", status: "succeeded" } } });
    const before = structuredClone(node);
    expect(resultNodeState(node, asset, "/preview")).toMatchObject({ generatedStatus: "needs_attention", generatedProblem: true,
      completedGeneratedResult: true, hasArchivedGeneratedMedia: true, recoveredGeneratedMedia: true });
    expect(node).toEqual(before);
  });

  it("does not convert a missing output slot into a recoverable completed result", () => {
    const state = resultNodeState(data({ generatedStatus: "failed", generatedError: { message: "供应商未返回该结果", code: "artifact_output_slot_missing" },
      generatedDetails: { taskEvidence: { taskId: "one-of-two", status: "succeeded" } } }));
    expect(state).toMatchObject({ completedGeneratedResult: false, generatedRecoveryAvailable: false, hasArchivedGeneratedMedia: false, generatedFailed: true });
  });

  it("distinguishes archived media from fake or absent media, including historical video and audio", () => {
    for (const assetKind of ["image", "video", "audio"] as const) {
      const node = data({ generatedStatus: "succeeded", assetId: asset.id, assetKind });
      expect(resultNodeState(node, { ...asset, kind: assetKind }, "/content").hasArchivedGeneratedMedia).toBe(true);
      expect(resultNodeState(node, { ...asset, metadata: { fake: true } }, "/content").hasArchivedGeneratedMedia).toBe(false);
      expect(resultNodeState(node, asset, null).hasArchivedGeneratedMedia).toBe(false);
    }
  });

  it("offers query/archive recovery only when the saved action explicitly allows it", () => {
    expect(resultNodeState(data({ generatedStatus: "needs_attention", generatedRecoveryAction: "resume_poll" })).generatedRecoveryAvailable).toBe(true);
    expect(resultNodeState(data({ generatedStatus: "cancelled", generatedRecoveryAction: "resume_archive" })).generatedRecoveryAvailable).toBe(true);
    expect(resultNodeState(data({ generatedStatus: "failed" })).generatedRecoveryAvailable).toBe(false);
  });

  it("uses the saved prompt and source identity without replacing its values", () => {
    const node = data({ generatedPromptText: "完整历史提示词", generatedModel: "full-model-id", generatedFromRunId: "original-run-id" });
    const state = resultNodeState(node);
    expect(state.generatedPrompt).toBe(node.generatedPromptText);
    expect(state.generatedProvenance).toContain("full-model-id");
    expect(state.generatedProvenance).toContain("#original");
  });
});
