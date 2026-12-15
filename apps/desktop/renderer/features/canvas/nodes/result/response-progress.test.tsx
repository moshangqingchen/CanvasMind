import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderTransfer } from "@super-canvas/providers";
import type { CanvasNodeData, RunSnapshot } from "../../../../components/types";
import { CreativeThreadView } from "../../../../components/creative-thread-view";
import { ResponseProgress, TaskProgressSummary } from "../../../../components/response-progress";
import { generationPercent, responseProgress, taskProgress, updateCanvasReadings } from "../../../../lib/response-progress";
import { collectIslandTasks } from "../../../../lib/dynamic-island";
import { taskSummary } from "../../../../lib/task-center-summary";
import { reconcileRunSnapshot } from "../../../../lib/run-snapshot-version";
import { serializableNode } from "../../document/serialization";
import { resultNodeState } from "./result-state";
import { ResultNode } from "./result-node";

const time = (second: number) => new Date(second * 1000).toISOString();
const sample: ProviderTransfer = { startedAt: time(0), lastByteAt: time(5), sampledAt: time(6),
  receivedBytes: 2048, totalBytes: 4096, bytesPerSecond: 1024 };
const snapshot = (id = "r", transfer = sample): RunSnapshot => ({
  run: { id, scope: "all", canvasId: "c", status: "running", createdAt: time(0) },
  nodes: [{ id: id + "-node", nodeId: "source", status: "submitting", updatedAt: time(4), outputAssetIds: [],
    request: { model: "example", submissionPhase: "receiving", transfer } }],
});
const generating = (progress: number, second = 5, id = "r"): RunSnapshot => {
  const live = snapshot(id);
  const providerProgressAt = time(second);
  return {
    run: { ...live.run, progress, providerProgressAt },
    nodes: [{ ...live.nodes[0]!, status: "running", progress, providerProgressAt,
      request: { model: "example", submissionPhase: "generating" }, taskEvidence: { taskId: id, status: "running" } }],
  };
};

beforeEach(() => { vi.stubGlobal("React", React); });
afterEach(() => vi.unstubAllGlobals());

describe("live response progress", () => {
  it("shows the actual rate and response percentage on the generation card and canvas", () => {
    const draft = { prompt: "test", mode: "image" as const, references: [], files: [], assets: [],
      modelId: "example", connectionId: "connection", parameters: {} };
    const thread = renderToStaticMarkup(<CreativeThreadView turns={[{ snapshot: snapshot(), draft, outputs: [] }]}
      busy={false} onEdit={vi.fn()} onRegenerate={vi.fn()} onAttach={vi.fn()} onPreview={vi.fn()} />);
    const data: CanvasNodeData = { nodeType: "asset-input", label: "result", generatedResult: true,
      generatedStatus: "submitting", generatedDetails: { submissionPhase: "receiving" }, runTransfer: sample };
    const canvas = renderToStaticMarkup(<ResultNode id="image" data={data} mediaZoom={1} state={resultNodeState(data)} />);
    for (const markup of [thread, canvas]) {
      expect(markup).toContain("正在接收供应商结果");
      expect(markup).toContain("2.0 KB / 4.0 KB");
      expect(markup).toContain("1.0 KB/s");
      expect(markup).toContain('aria-label="响应接收进度"');
      expect(markup).toContain('value="50"');
    }
    expect(serializableNode({ id: "image", data, position: { x: 0, y: 0 } }).data).not.toHaveProperty("runTransfer");
  });

  it("uses only known valid totals and never rounds an incomplete response up to 100%", () => {
    const html = renderToStaticMarkup(<ResponseProgress transfer={{ ...sample, totalBytes: undefined }} />);
    expect(html).toContain("2.0 KB");
    expect(html).not.toContain("<progress");
    expect(html).not.toContain("%");
    expect(responseProgress({ ...sample, totalBytes: 12 }).percent).toBeUndefined();
    expect(responseProgress({ ...sample, totalBytes: 2049 }).percent).toBe(99);
  });

  it("times idle periods from the first wait or last byte on the sampler's clock and clears on recovery", () => {
    const idle = { ...sample, bytesPerSecond: 0, lastByteAt: undefined, receivedBytes: 0, sampledAt: time(30) };
    const html = renderToStaticMarkup(<ResponseProgress transfer={idle} />);
    expect(html).toContain("已 30 秒未收到新数据，仍在等待原请求");
    expect(html).not.toContain("重试");
    expect(responseProgress({ ...sample, sampledAt: time(34) }).idleSeconds).toBeUndefined();
    expect(responseProgress({ ...sample, sampledAt: time(35) }).idleSeconds).toBe(30);
    expect(responseProgress({ ...sample, sampledAt: time(36), lastByteAt: time(36) }).idleSeconds).toBeUndefined();
  });

  it("separates concurrent runs of a source and clears finished measurements", () => {
    const first = snapshot(), second = snapshot("r2", { ...sample, receivedBytes: 7 });
    const both = updateCanvasReadings(updateCanvasReadings(new Map(), first), second);
    expect(both.get("r")?.get("source")?.runTransfer?.receivedBytes).toBe(2048);
    expect(both.get("r2")?.get("source")?.runTransfer?.receivedBytes).toBe(7);
    first.run.status = "failed";
    expect(updateCanvasReadings(both, first).has("r")).toBe(false);
    expect(taskSummary(first).progress).toBeUndefined();
  });

  it("refreshes summary revisions for byte-only changes and ignores older samples", () => {
    const before = snapshot(), after = snapshot("r", { ...sample, sampledAt: time(7), receivedBytes: 3000 });
    expect(taskSummary(before).progress).toEqual({ transfer: sample });
    expect(taskSummary(before).revision).not.toEqual(taskSummary(after).revision);
    expect(reconcileRunSnapshot(after, before)).toEqual(after);
    expect(reconcileRunSnapshot(before, after)).toEqual(after);
  });

  it("does not label an entire run as queued for one waiting node", () => {
    expect(taskProgress([{ status: "queued" }])).toEqual({ queue: "local" });
    expect(taskProgress([{ status: "queued" }, { status: "running" }])).toBeUndefined();
    expect(taskProgress([{ status: "queued" }, ...snapshot().nodes])).toEqual({ transfer: sample });
    expect(taskProgress([...snapshot().nodes, ...snapshot("r2").nodes])).toEqual({ transfer: sample, multiple: true });
  });
});

describe("supplier generation readings", () => {
  it.each([0, 32.5, 99, 100])("shows a reported %s%% on active video turns, canvas, island and task list without completing the job", progress => {
    const live = generating(progress);
    const draft = { prompt: "test", mode: "video" as const, references: [], files: [], assets: [],
      modelId: "example", connectionId: "connection", parameters: {} };
    const thread = renderToStaticMarkup(<CreativeThreadView turns={[{ snapshot: live, draft, outputs: [] }]}
      busy={false} onEdit={vi.fn()} onRegenerate={vi.fn()} onAttach={vi.fn()} onPreview={vi.fn()} />);
    const data: CanvasNodeData = { nodeType: "asset-input", label: "result", generatedResult: true, assetKind: "video",
      generatedFromRunId: "r", generatedFromNodeId: "source", generatedStatus: "running", generatedDetails: { submissionPhase: "generating" },
      ...updateCanvasReadings(new Map(), live).get("r")?.get("source") };
    const canvas = renderToStaticMarkup(<ResultNode id="video" data={data} mediaZoom={1} state={resultNodeState(data)} />);
    const row = renderToStaticMarkup(<TaskProgressSummary progress={taskSummary(live).progress!} />);
    for (const html of [thread, canvas, row]) {
      expect(html).toContain("供应商进度");
      expect(html).toContain(`>${progress}%<`);
      expect(html).toContain('aria-label="供应商生成进度"');
      expect(html).toContain(`value="${progress}"`);
      expect(html).not.toContain("已完成");
      expect(html).not.toContain("响应接收进度");
    }
    const card = { id: "video", data, position: { x: 0, y: 0 } };
    expect(collectIslandTasks([card], new Map(), new Map(), new Map())[0]?.progress).toEqual(progress);
    expect(serializableNode(card).data).not.toHaveProperty("runProgress");
  });

  it("keeps concurrent runs separate and clears supplier readings for receipt, download, archiving and terminal states", () => {
    const first = generating(99), second = generating(22, 6, "r2");
    const both = updateCanvasReadings(updateCanvasReadings(new Map(), first), second);
    expect(both.get("r")?.get("source")).toEqual({ runProgress: 99 });
    expect(both.get("r2")?.get("source")).toEqual({ runProgress: 22 });
    expect(taskProgress([...first.nodes, ...second.nodes])).toEqual({ percent: 99, multiple: true });
    const node = first.nodes[0]!;
    node.request = snapshot().nodes[0]!.request;
    expect(updateCanvasReadings(both, first).get("r")?.get("source")).toEqual({ runTransfer: sample });
    expect(taskSummary(first).progress).toEqual({ transfer: sample });
    node.request = { submissionPhase: "downloading" };
    expect(updateCanvasReadings(both, first).has("r")).toBe(false);
    expect(taskSummary(first).progress).toEqual({ phase: "downloading" });
    node.status = "archiving";
    expect(taskSummary(first).progress).toEqual({ phase: "archiving" });
    first.run.status = "succeeded";
    expect(taskSummary(first).progress).toBeUndefined();
    expect(updateCanvasReadings(both, first).has("r2")).toBe(true);
  });

  it("refreshes for progress-only changes and ignores late readings for the same task, even when a supplier corrects its value down", () => {
    const before = generating(80, 5), after = generating(55, 6);
    expect(taskSummary(before).revision).not.toEqual(taskSummary(after).revision);
    expect(reconcileRunSnapshot(after, before)).toEqual(after);
    expect(reconcileRunSnapshot(before, after)).toEqual(after);
  });

  it("does not invent generation percentages for missing, malformed, queued or terminal samples", () => {
    for (const progress of [undefined, NaN, Infinity, -1, 100.1])
      expect(generationPercent({ status: "running", progress })).toBeUndefined();
    for (const status of ["queued", "archiving", "succeeded", "failed", "cancelled", "needs_attention"])
      expect(generationPercent({ status, progress: 55 })).toBeUndefined();
    expect(taskProgress([{ status: "running", progress: 0, taskEvidence: { taskId: "r", status: "queued" } }])).toEqual({ queue: "provider" });
  });
});
