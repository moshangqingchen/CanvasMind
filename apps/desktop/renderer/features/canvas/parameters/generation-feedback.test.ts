import { expect, it } from "vitest";
import { generationFeedback } from "./generation-feedback";

it.each(["needs_attention", "awaiting_result", "cancelled"])("keeps %s distinct from idle readiness", status => {
  expect(generationFeedback(status)).toMatchObject({ phase: "attention", message: expect.any(String) });
});
it.each(["queued", "blocked", "submitting", "running", "polling", "downloading", "archiving", "cancel_requested"])("keeps active %s factual even if the next action is blocked", status => {
  expect(generationFeedback(status, true)?.phase).toBe("running");
});
it("distinguishes queued tasks and cancellation requests from active work", () => {
  expect(generationFeedback("queued")?.message).toContain("排队");
  expect(generationFeedback("cancel_requested")?.message).toContain("等待原任务确认");
});
it("only shows feedback for actual task or validation states", () => {
  expect(generationFeedback("succeeded")?.phase).toBe("done");
  expect(generationFeedback("failed")?.phase).toBe("failed");
  expect(generationFeedback(undefined, true)?.phase).toBe("attention");
  expect(generationFeedback(undefined, false)).toBeNull();
});
it("uses archive evidence to distinguish a pending result from a failed generation", () => {
  expect(generationFeedback("failed", false, { errorCode: "artifact_archive_failed" })?.phase).toBe("attention");
  expect(generationFeedback("failed", false, { errorCode: "artifact_archive_failed", hasArchivedResult: true })?.phase).toBe("done");
  expect(generationFeedback("needs_attention", false, { errorCode: "ECONNRESET", hasArchivedResult: true })?.phase).toBe("attention");
});
