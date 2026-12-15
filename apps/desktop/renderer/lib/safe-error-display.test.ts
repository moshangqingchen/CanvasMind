import { describe, expect, it } from "vitest";
import { safeErrorDisplay, safeErrorRecord } from "./safe-error-display";
import { resultFailureFeedback, resultFailureStage } from "./result-failure-feedback";
import { localizeRunError } from "./error-localization";

describe("error presentation without internal call stacks", () => {
  it.each([
    ["Error: upstream response unavailable\n    at archive (D:/private/service.ts:52:8)\n    at async run (node:internal/tasks:10:4)", "Error: upstream response unavailable"],
    ['Traceback (most recent call last):\n  File "/private/task.py", line 18, in save\n    persist(result)\nValueError: invalid result', "ValueError: invalid result"],
    ["java.lang.IllegalStateException: upstream rejected\n    at com.example.Worker.save(Worker.java:42)\n    ... 12 more", "java.lang.IllegalStateException: upstream rejected"],
  ])("retains the provider reason while omitting stack frames: %s", (raw, visible) => {
    expect(safeErrorDisplay(raw)).toBe(visible);
  });

  it("keeps ordinary provider text, task identifiers, amounts and retry guidance", () => {
    const text = "E_CUSTOM_42\nTask ID: task-abc\nPrice: 0.25 USD\nRetry at 10:30 after checking the original task.";
    expect(safeErrorDisplay(text)).toBe(text);
  });

  it("clones nested records for display and leaves original diagnostic bytes unchanged", () => {
    const raw = { message: "Provider reason\n    at send (/private/request.ts:8:4)", stack: "PRIVATE_STACK",
      details: { traceback: "PRIVATE_PYTHON", taskId: "task-original", reason: "请核对原任务" }, traceId: "trace-public" };
    const original = JSON.stringify(raw);
    expect(safeErrorRecord(raw)).toEqual({ message: "Provider reason", details: { taskId: "task-original", reason: "请核对原任务" }, traceId: "trace-public" });
    expect(safeErrorDisplay(original)).not.toMatch(/PRIVATE_STACK|PRIVATE_PYTHON|private\/request/u);
    expect(JSON.stringify(raw)).toBe(original);
  });

  it("does not let an unknown category summary expose a stack or replace its raw evidence", () => {
    const raw = { message: "E_CUSTOM_42\n    at handler (/private/handler.ts:8:4)" };
    const feedback = resultFailureFeedback(localizeRunError(raw), raw);
    expect(feedback).toMatchObject({ kind: "unknown", cause: "E_CUSTOM_42", raw: raw.message });
    expect(feedback.action).toContain("核对原任务");
  });
});

describe("recorded failure phases", () => {
  const material = { message: "素材准备失败", code: "MATERIAL_PREPARATION_FAILED", source: "local_validation" as const,
    phase: "prepare" as const, submissionMayHaveOccurred: false, charge: { status: "not_charged" as const, source: "not_submitted" as const } };

  it("requires complete non-submission evidence and rejects contradictory accepted-task evidence", () => {
    expect(resultFailureStage(localizeRunError(material), material)).toBe("素材准备 · 尚未提交生成");
    expect(resultFailureStage(localizeRunError(material), material, "accepted-task")).toBe("素材准备");
    expect(resultFailureStage(localizeRunError(material), { ...material, charge: undefined })).toBe("素材准备");
  });

  it.each([["connect", "连接检查"], ["prepare", "素材准备"], ["submit", "提交请求"], ["poll", "查询任务"], ["cancel", "取消任务"], ["archive", "结果下载与保存"]])("uses the recorded %s phase without a billing inference", (phase, label) => {
    const raw = { message: "E_CUSTOM", phase };
    expect(resultFailureStage(localizeRunError(raw), raw)).toBe(label);
    expect(resultFailureFeedback(localizeRunError(raw), raw).action).not.toContain("未产生生成费用");
  });

  it("prefers proven completed-output recovery and keeps an absent phase unknown", () => {
    expect(resultFailureStage(null, { message: "download failed" }, "task", { recoveryAction: "resume_archive" })).toBe("结果下载与保存");
    expect(resultFailureStage(null, { message: "please prepare materials" })).toBe("未确认");
    expect(resultFailureStage(null, { code: "artifact_output_slot_missing" }, "task", { providerTaskStatus: "succeeded" })).toBe("未确认");
  });

  it.each(["toString", "constructor", "__proto__", "future-phase"])("treats an unknown saved phase %s as unconfirmed", phase => {
    expect(resultFailureStage(null, { message: "原始错误", phase })).toBe("未确认");
  });
});
