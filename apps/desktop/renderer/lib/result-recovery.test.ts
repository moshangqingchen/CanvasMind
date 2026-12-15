import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReactFlowProvider } from "@xyflow/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasNodeData } from "../components/types";
import { ResultFailureFeedback } from "../components/result-failure-feedback";
import { localizeRunError } from "./error-localization";
import { failureDiagnosis } from "./failure-diagnosis";
import { nodeVisualStatus } from "./node-state-presentation";
import { hasArchivedResultSlot, hasCompletedProviderResult, missingOutputSlotError } from "./result-recovery";
import { taskOutcomeLabel, taskOutcomeNote } from "./task-evidence";

afterEach(() => vi.unstubAllGlobals());

const archiveError = {
  message: "供应商任务已完成，但输出归档失败：read ECONNRESET", code: "artifact_archive_failed",
  failureCategory: "network" as const, charge: { status: "unknown" as const, source: "unconfirmed" as const },
};

async function resultMarkup(overrides: Partial<CanvasNodeData> = {}) {
  vi.stubGlobal("React", React);
  const { WorkflowNode } = await import("../components/workflow-node");
  return renderToStaticMarkup(React.createElement(ReactFlowProvider, null, React.createElement(WorkflowNode, {
    id: "archive-result", type: "workflow", selected: false, draggable: true, dragging: false,
    selectable: true, deletable: true, zIndex: 0, isConnectable: true, positionAbsoluteX: 0, positionAbsoluteY: 0,
    data: {
      nodeType: "asset-input", label: "图片结果", assetKind: "image", generatedResult: true, generatedStatus: "needs_attention",
      generatedError: archiveError, generatedRecoveryAction: "resume_archive", generatedFromRunId: "original-run",
      generatedDetails: { taskEvidence: { taskId: "original-task", status: "succeeded" } },
      onRecoverResult: vi.fn(), onRegenerate: vi.fn(), inputs: [], outputs: [], ...overrides,
    },
  } satisfies React.ComponentProps<typeof WorkflowNode>)));
}

describe("completed result recovery presentation", () => {
  it("requires completion evidence and never promotes ordinary network or material failures", () => {
    expect(hasCompletedProviderResult({ providerTaskStatus: "succeeded" })).toBe(true);
    expect(hasCompletedProviderResult({ recoveryAction: "resume_archive" })).toBe(true);
    expect(hasCompletedProviderResult({ errorCode: "artifact_archive_failed" })).toBe(true);
    expect(hasCompletedProviderResult({ errorCode: "ECONNRESET" })).toBe(false);
    expect(hasCompletedProviderResult({ providerTaskStatus: "running", recoveryAction: "resume_poll" })).toBe(false);
    expect(hasCompletedProviderResult({ providerTaskStatus: "failed", recoveryAction: "resume_archive" })).toBe(false);
    expect(hasCompletedProviderResult({ errorCode: "MATERIAL_PREPARATION_FAILED", recoveryAction: "resume_archive" })).toBe(false);
    expect(nodeVisualStatus("needs_attention", { providerTaskStatus: "succeeded" })).toBe("awaiting_result");
    expect(nodeVisualStatus("needs_attention", { providerTaskStatus: "running" })).toBe("needs_attention");
  });

  it("keeps a missing second output distinct when a two-image task returned only its first image", async () => {
    const outputs = ["first-output"];
    const first = { id: "first-output", metadata: {} };
    expect(hasArchivedResultSlot({ outputIndex: 0, outputAssetIds: outputs, assetId: first.id, asset: first })).toBe(true);
    expect(hasArchivedResultSlot({ outputIndex: 1, outputAssetIds: outputs })).toBe(false);
    expect(hasArchivedResultSlot({ outputIndex: 1, outputAssetIds: outputs, assetId: first.id, asset: first })).toBe(false);
    expect(hasArchivedResultSlot({ outputIndex: 0, outputAssetIds: outputs, assetId: "other-output", asset: { id: "other-output", metadata: {} } })).toBe(false);
    const missing = missingOutputSlotError();
    expect(hasCompletedProviderResult({ providerTaskStatus: "succeeded", recoveryAction: "resume_archive", errorCode: missing.code })).toBe(false);
    const markup = await resultMarkup({ generatedStatus: "failed", generatedOutputIndex: 1,
      generatedParameters: { n: 2 }, generatedRecoveryAction: undefined, generatedError: missing });
    expect(markup).toContain('aria-label="状态：失败"');
    expect(markup).toContain("供应商未返回该结果");
    expect(markup).not.toMatch(/状态：待取回|生成成功|结果已取回|取回已有结果|下载或保存错误原文/u);
  });

  it.each(["needs_attention", "failed", "cancelled"] as const)("shows a consistent archive-only card for a completed result with local status %s", async generatedStatus => {
    const original = structuredClone(archiveError);
    const markup = await resultMarkup({ generatedStatus });
    for (const text of ['data-node-status="awaiting_result"', 'aria-label="状态：待取回"', "生成成功，结果待取回",
      "生成已完成，但下载结果时网络连接中断", "取回已有结果", "不会重新提交生成", "结果取回诊断", "下载或保存错误原文",
      "read ECONNRESET", "original-task", "扣费待确认"])
      expect(markup).toContain(text);
    expect(markup).not.toMatch(/暂时无法确认原任务状态|状态：失败|生成失败|失败诊断|生成已取消|重新生成<\/button>|不会再次扣费/u);
    expect(archiveError).toEqual(original);
  });

  it("keeps ordinary submitted network uncertainty and confirmed pre-submission failure distinct", async () => {
    const uncertain = await resultMarkup({ generatedError: { message: "网络连接中断", code: "ECONNRESET", failureCategory: "network" },
      generatedRecoveryAction: "resume_poll", generatedDetails: { taskEvidence: { taskId: "original-task", status: "running" } } });
    expect(uncertain).toContain("暂时无法确认原任务状态");
    expect(uncertain).toContain("恢复查询");
    expect(uncertain).not.toContain("生成成功");
    const unsubmitted = await resultMarkup({ generatedStatus: "failed", generatedRecoveryAction: undefined, generatedDetails: {},
      generatedError: { message: "素材准备失败，尚未提交生成", code: "MATERIAL_PREPARATION_FAILED", source: "local_validation",
        failureCategory: "local_network", submissionMayHaveOccurred: false, charge: { status: "not_charged", source: "not_submitted" } } });
    expect(unsubmitted).toContain("尚未提交生成");
    expect(unsubmitted).toContain("未产生生成费用");
    expect(unsubmitted).not.toMatch(/生成成功|状态：待取回|扣费待确认/u);
  });

  it("shows recovered media as completed while retaining the original local status in data", async () => {
    const markup = await resultMarkup({ assetId: "original-output", assets: [{ id: "original-output", name: "原图", kind: "image",
      mimeType: "image/png", size: 123, storageKey: "original-output.png", metadata: {}, createdAt: "2026-10-22T00:00:00Z" }] });
    expect(markup).toContain('data-node-status="succeeded"');
    expect(markup).toContain('data-generated-status="needs_attention"');
    expect(markup).toContain('aria-label="状态：完成"');
    expect(markup).toContain("已取回 · 生成成功");
    expect(markup).not.toMatch(/data-result-problem|原任务失败|原任务待处理|状态：失败|结果待取回/u);
    expect(taskOutcomeLabel("needs_attention", { taskId: "original-task", status: "succeeded" }, "resume_archive", true)).toBe("生成成功，结果已取回");
    expect(taskOutcomeNote("needs_attention", { taskId: "original-task", status: "succeeded" }, "resume_archive", true)).toContain("原运行记录与扣费证据保留");
  });

  it("labels recovered diagnostics as history and never infers a free original generation", () => {
    vi.stubGlobal("React", React);
    const markup = renderToStaticMarkup(React.createElement(ResultFailureFeedback, {
      error: localizeRunError(archiveError), rawError: archiveError, taskId: "original-task", status: "needs_attention",
      providerTaskStatus: "succeeded", recoveryAction: "resume_archive", resultRecovered: true,
    }));
    expect(markup).toContain("生成已完成，结果已取回并保存");
    expect(markup).toContain("历史取回诊断");
    expect(markup).toContain("read ECONNRESET");
    expect(markup).toContain("扣费待确认");
    expect(markup).not.toMatch(/尚未成功下载|结果待取回|暂时无法确认原任务状态|本次未产生生成费用/u);
    expect(failureDiagnosis(localizeRunError({ ...archiveError, charge: { status: "not_charged", source: "not_submitted" } }), {
      providerTaskStatus: "succeeded", recoveryAction: "resume_archive",
    }).chargeStatus).toBe("unknown");
  });

  it("updates a source node only when its archived output belongs to the current run", async () => {
    const source: Partial<CanvasNodeData> = { nodeType: "image-generation", generatedResult: false, status: "needs_attention",
      runError: archiveError, lastOutputAssetIds: ["original-output"], runStartedAt: "2026-10-22T00:00:00Z" };
    expect(await resultMarkup({ ...source, lastOutputCreatedAt: "2026-10-21T00:00:00Z" })).toContain('aria-label="状态：待取回"');
    const recovered = await resultMarkup({ ...source, lastOutputCreatedAt: source.runStartedAt });
    expect(recovered).toContain('aria-label="状态：完成"');
    expect(recovered).not.toMatch(/状态：待取回|状态：失败/u);
  });
});
