import { withProviderSubmissionProgress, fetchProviderJson, getProviderTransfer } from "@super-canvas/providers";
import { describe, expect, it, vi } from "vitest";

import {
  maskConnection,
  nodeRunRecoveryAction,
  publicRunSnapshot,
  publicRunRequest,
  publicRuntimeEvent,
  runService,
} from "./server";

describe("maskConnection", () => {
  it("exposes an opaque credential identity that changes only when encrypted Key material changes", () => {
    const connection = { id: "manual-key", name: "Manual", provider: "openai" as const, config: {},
      encryptedSecret: "encrypted-key-a", createdAt: "before", updatedAt: "before" };
    const before = maskConnection(connection)!;
    const renamed = maskConnection({ ...connection, name: "Renamed", updatedAt: "after" })!;
    const rotated = maskConnection({ ...connection, encryptedSecret: "encrypted-key-b" })!;
    expect(before.credentialEpoch).toMatch(/^[a-f0-9]{64}$/u);
    expect(renamed.credentialEpoch).toBe(before.credentialEpoch);
    expect(rotated.credentialEpoch).not.toBe(before.credentialEpoch);
    expect(JSON.stringify([before, renamed, rotated])).not.toMatch(/encrypted-key-[ab]/u);
    expect(maskConnection({ ...connection, encryptedSecret: undefined })?.credentialEpoch).toBeUndefined();
  });
  it("deeply masks sensitive headers from legacy provider configs", () => {
    const masked = maskConnection({
      id: "legacy-rest",
      name: "Legacy REST",
      provider: "rest",
      encryptedSecret: "encrypted-value",
      config: {
        headers: {
          Authorization: "Bearer legacy-secret",
          Cookie: "session=legacy-secret",
          Accept: "application/json",
        },
        connector: {
          submit: {
            headers: {
              "X-API-Key": "legacy-secret",
              "Content-Type": "application/json",
            },
          },
          poll: {
            headers: { "Proxy-Authorization": "legacy-secret" },
          },
        },
      },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    expect(JSON.stringify(masked)).not.toContain("legacy-secret");
    expect(masked?.config).toMatchObject({
      headers: {
        Authorization: "********",
        Cookie: "********",
        Accept: "application/json",
      },
      connector: {
        submit: {
          headers: {
            "X-API-Key": "********",
            "Content-Type": "application/json",
          },
        },
        poll: {
          headers: { "Proxy-Authorization": "********" },
        },
      },
    });
  });
});

describe("public run snapshots", () => {
  it("publishes only the complete durable mask binding outside provider parameters", () => {
    expect(publicRunRequest({ imageMask: { maskAssetId: "mask", maskSourceAssetId: "original", width: 1024,
      sourceUrl: "https://private.test", data: "private-bytes", nested: { secret: "private" } }, parameters: { quality: "high" } }))
      .toEqual({ imageMask: { maskAssetId: "mask", maskSourceAssetId: "original" }, parameters: { quality: "high" } });
    for (const imageMask of [{ maskAssetId: "mask" }, { maskAssetId: 42, maskSourceAssetId: "source" },
      { maskAssetId: "mask", maskSourceAssetId: "" }, { maskAssetId: " ", maskSourceAssetId: "source" }])
      expect(publicRunRequest({ imageMask })).toBeNull();
  });
  it("publishes only recognized submission phases without cloud credentials", () => {
    expect(publicRunRequest({ submissionPhase: "generating", cloudGeneration: { endpoint: "https://cloud.example.com", encryptedToken: "private" } })).toEqual({ submissionPhase: "generating" });
    expect(publicRunRequest({ submissionPhase: "private arbitrary value" })).toBeNull();
  });
  it("preserves reusable image and video settings, including empty parameter sets", () => {
    const parameters = { size_tier: "2K", image_quality: "low", output_quality: "medium", background: "opaque",
      output_compression: 0, response_format: "b64_json", style: "natural", seed: 0, generate_audio: false,
      audio: true, negative_prompt: "avoid artifacts ".repeat(30), reference_mode: "frame", seconds: 10 };
    expect(publicRunRequest({ parameters })?.parameters).toEqual(parameters);
    expect(publicRunRequest({ parameters: {} })).toEqual({ parameters: {} });
    expect(publicRunRequest({ provider: "rest" })?.parameters).toBeUndefined();
  });

  it("preserves custom model parameters declared in the frozen run without exposing secrets", () => {
    const snapshot = recoverySnapshot();
    const result = publicRunSnapshot({
      ...snapshot,
      run: { ...snapshot.run, revisionGraph: { nodes: [{ id: "image", data: { __runtimeConnection: { config: {
        modelCatalogModels: [{ id: "custom-model", parameters: [
          { key: "motion_strength" }, { key: "camera_fixed" }, { key: "api_key" },
        ] }],
      } } } }] } },
      nodes: [{ ...snapshot.nodes[0]!, inputJson: { model: "custom-model", parameters: {
        motion_strength: 0.5, camera_fixed: false, api_key: "private-secret", untrusted: "private-value",
      } } }],
    });
    expect(result?.nodes[0]?.request?.parameters).toEqual({ motion_strength: 0.5, camera_fixed: false });
    expect(JSON.stringify(result)).not.toContain("private");
  });
  it("publishes reference metadata and only includes the sanitized prompt on a details request", () => {
    const input = {
      prompt: "Use both references. token=private-token",
      assetIds: ["ref-1", "ref-1", "ref-2", 42],
      inputAssets: [
        { id: "ref-1", name: "Reference.png", kind: "image", role: "reference", url: "https://private.test/?token=secret", data: "private-bytes" },
        { id: "ref-2", name: "Frame.png", kind: "image", role: "firstFrame" },
        { id: "mask", name: "Mask.png", kind: "image", role: "mask", data: "private-bytes" },
        { name: "invalid" },
      ],
    };
    const result = publicRunRequest(input, true);
    expect(result?.inputAssetIds).toEqual(["ref-1", "ref-2"]);
    expect(result?.inputAssets).toEqual([
      { id: "ref-1", name: "Reference.png", kind: "image", role: "reference" },
      { id: "ref-2", name: "Frame.png", kind: "image", role: "firstFrame" },
      { id: "mask", name: "Mask.png", kind: "image", role: "mask" },
    ]);
    expect(result?.prompt).toBe("Use both references. token=[redacted]");
    expect(JSON.stringify(result)).not.toMatch(/private|https/);
    expect(publicRunRequest(input)?.prompt).toBeUndefined();
    expect(publicRunRequest({})).toBeNull();
    expect(publicRunRequest({ assetIds: [], inputAssets: [] })).toEqual({ inputAssetIds: [], inputAssets: [] });
  });

  const recoverySnapshot = () => ({
    run: {
      id: "cancelled-run", canvasId: "canvas", clientRequestId: "request",
      scope: "node" as const, status: "cancelled" as const,
      revisionGraph: { nodes: [], edges: [], localRecoveryExpired: true },
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:01.000Z",
    },
    nodes: [{
      id: "cancelled-node", workflowRunId: "cancelled-run", nodeId: "image",
      status: "cancelled" as const, attempt: 1, providerTaskId: "provider-task",
      inputJson: { provider: "openai", providerTask: {
        status: "succeeded", providerTaskId: "provider-task",
        result: { response: { data: [{ url: "https://private.test/original.png?token=secret" }] } },
      } },
      outputAssetIds: [] as string[], errorJson: null,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:01.000Z",
    }],
  });

  it("surfaces the live percentage for exactly one active provider task without leaking its response", () => {
    const { run, nodes } = recoverySnapshot();
    const node = { ...nodes[0]!, status: "running" as const, inputJson: {
      providerProgress: 60, providerProgressAt: "hidden", provider: "rest", submissionPhase: "generating",
      providerTask: { providerTaskId: "provider-task", status: "queued", result: { key: "hidden" } },
    } };
    const read = (list: typeof node[]) => publicRunSnapshot({ run: { ...run, status: "running" }, nodes: list });
    const at = "2026-12-13T13:33:19.000Z";
    const live = vi.spyOn(runService, "getProviderProgress").mockImplementation(id =>
      id === node.id ? { providerTaskStatus: "running" as const, providerProgress: 99, providerProgressAt: at } : undefined);
    try {
      const single = read([node]);
      expect(single?.run).toMatchObject({ progress: 99, providerProgressAt: at, status: "running" });
      expect(single?.nodes[0]).toMatchObject({ progress: 99, providerProgressAt: at });
      expect(single?.nodes[0]?.taskEvidence?.status).toBe("running");
      expect(JSON.stringify(single)).not.toContain("hidden");
      const multiple = read([node, { ...node, id: "second" }]);
      expect(multiple?.run.progress).toBeUndefined();
      expect(multiple?.nodes.map(n => n.progress)).toEqual([99, 60]);
      expect(multiple?.nodes[1]?.providerProgressAt).toBeUndefined();
      expect(read([{ ...node, inputJson: { ...node.inputJson, submissionPhase: "downloading" } }])?.run.progress).toBeUndefined();
      expect(publicRunSnapshot({run, nodes})?.nodes[0]?.progress).toBeUndefined();
    } finally { live.mockRestore(); }
    for (const value of [-1, NaN, 101, Infinity, 0, 1, 100]) {
      const projected = read([{ ...node, inputJson: { ...node.inputJson, providerProgress: value } }]);
      expect(projected?.run.progress).toBe(value >= 0 && value <= 100 ? value : undefined);
    }
  });

  it("only returns active counters for their actual node and ignores user-supplied transfer fields", async () => {
    const original = recoverySnapshot();
    const node = original.nodes[0]!;
    const read = (status: "cancelled" | "submitting") => publicRunSnapshot({
      run: { ...original.run, status: "running" },
      nodes: [{ ...node, status, inputJson: { submissionPhase: "receiving", transfer: { receivedBytes: 999, secret: "forged" } } }],
    })!.nodes[0]!.request;
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
    const task = withProviderSubmissionProgress(async () => {}, () => fetchProviderJson(
      async () => new Response(body, { headers: { "content-type": "application/json" } }),
      "https://93.184.216.34/mock", {}, { phase: "submit", timeoutMs: 0 }), undefined, node.id);
    stream.enqueue(new TextEncoder().encode("{}"));
    try {
      await vi.waitFor(() => expect(getProviderTransfer(node.id)?.receivedBytes).toBe(2));
      expect(read("submitting")?.transfer?.receivedBytes).toBe(2);
      expect(read("cancelled")?.transfer).toBeUndefined();
      expect(JSON.stringify(read("submitting"))).not.toContain("forged");
    } finally {
      stream.close();
      await task;
    }
    expect(read("submitting")?.transfer).toBeUndefined();
  });

  it("retains preparation phase and only bounded cloud task identities in public failures", () => {
    const input = recoverySnapshot();
    const publish = (cloudTaskEvidence: unknown) => publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: {
      message: "素材准备失败，尚未提交生成", code: "MATERIAL_PREPARATION_FAILED", phase: "prepare",
      cloudTaskEvidence, pollingHeaders: { Authorization: "private-capsule" }, pollBody: "private-capsule",
    } }] })!.nodes[0]!.errorJson;
    expect(publish({ jobId: "a".repeat(64), upstreamTaskId: "upstream-1\n", headers: { Authorization: "private-capsule" }, body: "private-capsule" }))
      .toMatchObject({ phase: "prepare", cloudTaskEvidence: { jobId: "a".repeat(64), upstreamTaskId: "upstream-1" } });
    expect(JSON.stringify(publish({ jobId: "a".repeat(64), upstreamTaskId: "original token=private-secret" })))
      .not.toMatch(/private|pollingHeaders|pollBody|headers/u);
    expect(publish({ jobId: "invalid", upstreamTaskId: "task" })?.cloudTaskEvidence).toBeUndefined();
    expect(publish({ jobId: "a".repeat(64), upstreamTaskId: "x".repeat(1025) })?.cloudTaskEvidence).toEqual({ jobId: "a".repeat(64) });
  });

  it.each(["cancelled", "failed", "needs_attention"] as const)(
    "offers archive-only recovery for %s even after graph retention expires",
    (status) => {
      const input = recoverySnapshot();
      const snapshot = publicRunSnapshot({ ...input, run: { ...input.run, status } });
      expect(snapshot?.run.canRecoverOutputs).toBe(true);
      expect(snapshot?.run.canResume).toBe(false);
      expect(JSON.stringify(snapshot)).not.toMatch(/providerTask|original\.png|secret/);
    },
  );

  it("exposes CLI cancellation support without leaking command or job paths", () => {
    const input = recoverySnapshot();
    const node = input.nodes[0]!;
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...node, inputJson: {
      provider: "cli", providerTask: { status: "running", providerTaskId: "site-task", result: {
        cli: { supportsCancel: false, jobKey: "private-job-key" },
        remote: { path: "C:/private/video.mp4" },
      } },
      __runtimeConnection: { executable: "C:/private/bridge.exe" },
    } }] });
    expect(snapshot?.nodes[0]?.cliCancelSupported).toBe(false);
    expect(JSON.stringify(snapshot)).not.toMatch(/private|executable|providerTask/);
  });

  it("does not offer archive-only recovery without a saved successful unarchived result", () => {
    const input = recoverySnapshot();
    const node = input.nodes[0]!;
    const task = node.inputJson.providerTask;
    for (const changed of [
      { ...node, outputAssetIds: ["existing-asset"] },
      { ...node, providerTaskId: "different-task" },
      { ...node, inputJson: { ...node.inputJson, provider: "" } },
      { ...node, inputJson: { ...node.inputJson, providerTask: { ...task, status: "running" } } },
      { ...node, inputJson: { ...node.inputJson, providerTask: { ...task, result: null } } },
    ]) {
      expect(publicRunSnapshot({ ...input, nodes: [changed] })?.run.canRecoverOutputs).toBe(false);
    }
    expect(publicRunSnapshot({ ...input, run: { ...input.run, status: "running" } })?.run.canRecoverOutputs).toBe(false);
  });

  it("keeps an interrupted archive recoverable without resubmission", () => {
    expect(
      nodeRunRecoveryAction({
        id: "node-run-archive",
        workflowRunId: "run-archive",
        nodeId: "image-archive",
        status: "archiving",
        attempt: 1,
        providerTaskId: "provider-task-archive",
        inputJson: {
          providerTask: { status: "succeeded" },
        },
        outputAssetIds: [],
        errorJson: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:01.000Z",
      }),
    ).toBe("resume_archive");
  });

  it("does not offer a pointless cloud poll after a terminal supplier 524", () => {
    expect(
      nodeRunRecoveryAction({
        id: "node-run-cloud-524",
        workflowRunId: "run-cloud-524",
        nodeId: "image-cloud-524",
        status: "needs_attention",
        attempt: 1,
        providerTaskId: "cloud:abc",
        inputJson: {
          cloudGeneration: { endpoint: "https://cloud.example.com" },
          providerTask: { status: "running" },
        },
        outputAssetIds: [],
        errorJson: { code: "HTTP 524", statusCode: 524 },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:01.000Z",
      }),
    ).toBeUndefined();
  });

  it("does not offer recovery after the local snapshot retention limit", () => {
    const snapshot = publicRunSnapshot({
      run: {
        id: "expired-run",
        canvasId: "canvas-1",
        clientRequestId: "expired-request",
        scope: "all",
        status: "needs_attention",
        revisionGraph: {
          schemaVersion: 1,
          nodes: [],
          edges: [],
          localRecoveryExpired: true,
        },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:01.000Z",
      },
      nodes: [
        {
          id: "expired-node-run",
          workflowRunId: "expired-run",
          nodeId: "image-1",
          status: "needs_attention",
          attempt: 1,
          providerTaskId: "provider-task-1",
          inputJson: { providerTask: { status: "running" } },
          outputAssetIds: [],
          errorJson: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:01.000Z",
        },
      ],
    });

    expect(snapshot?.run.canResume).toBe(false);
  });

  it("omits recovery payloads and provider response material", () => {
    const snapshot = publicRunSnapshot({
      run: {
        id: "run-1",
        canvasId: "canvas-1",
        clientRequestId: "request-1",
        scope: "all",
        nodeId: null,
        status: "needs_attention",
        revisionGraph: {
          nodes: [{ data: { headers: { Authorization: "graph-secret" } } }],
        },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:01.000Z",
      },
      nodes: [
        {
          id: "node-run-1",
          workflowRunId: "run-1",
          nodeId: "image-1",
          status: "needs_attention",
          attempt: 1,
          providerTaskId: "provider-task-1",
          inputJson: {
            provider: "weai",
            supplier: "weai",
            connectionId: "connection-1",
            connectionName: "We-AI · Adobe 按次",
            modelGroup: "生图-openai-adobe-按次",
            operation: "image.generate",
            model: "gpt-image-2::4k",
            prompt: "private prompt",
            parameters: {
              size: "2176x3264",
              quality: "high",
              n: 1,
              untrusted: "must-not-be-public",
            },
            providerTask: {
              status: "succeeded",
              raw: {
                headers: { Authorization: "provider-secret" },
                image: "data:image/png;base64,QUJDREVGRw==",
              },
            },
          },
          outputAssetIds: ["asset-1", 42 as unknown as string],
          errorJson: {
            message: "provider failed: apiKey=provider-secret",
            type: "请求参数错误",
            code: "invalid_request",
            api: "OpenAI Images API",
            statusCode: 400,
            source: "provider_response",
            providerMessage: "Unsupported size; token=provider-secret",
            docsUrl:
              "https://platform.openai.com/docs/guides/error-codes/api-errors",
            raw: "data:image/png;base64,QUJDREVGRw==",
          },
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:01.000Z",
        },
      ],
    });

    expect(snapshot).toEqual({
      run: {
        id: "run-1",
        canvasId: "canvas-1",
        clientRequestId: "request-1",
        scope: "all",
        nodeId: null,
        status: "needs_attention",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:01.000Z",
        canResume: true,
        canRecoverOutputs: false,
      },
      nodes: [
        {
          id: "node-run-1",
          nodeId: "image-1",
          status: "needs_attention",
          updatedAt: "2026-01-01T00:00:01.000Z",
          outputAssetIds: ["asset-1"],
          errorJson: {
            message: "provider failed: apiKey=[redacted]",
            type: "请求参数错误",
            code: "invalid_request",
            api: "OpenAI Images API",
            statusCode: 400,
            source: "provider_response",
            providerMessage: "Unsupported size; token=[redacted]",
            docsUrl:
              "https://platform.openai.com/docs/guides/error-codes/api-errors",
          },
          recoveryAction: "resume_archive",
          taskEvidence: { taskId: "provider-task-1", status: "succeeded" },
          request: {
            provider: "weai",
            supplier: "weai",
            connectionId: "connection-1",
            connectionName: "We-AI · Adobe 按次",
            modelGroup: "生图-openai-adobe-按次",
            operation: "image.generate",
            model: "gpt-image-2::4k",
            parameters: {
              size: "2176x3264",
              quality: "high",
              n: 1,
            },
          },
        },
      ],
    });
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("providerTask");
    expect(serialized).toContain("provider-task-1");
    expect(serialized).not.toContain("provider-secret");
    expect(serialized).not.toContain("QUJDREVGRw==");
    expect(serialized).not.toContain("revisionGraph");
    expect(serialized).not.toContain("private prompt");
    expect(serialized).not.toContain("must-not-be-public");
  });

  it("exposes the original supplier task behind a cloud receipt, without exposing recovery secrets", () => {
    const input = recoverySnapshot();
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!,
      providerTaskId: `cloud:${"a".repeat(64)}`,
      inputJson: { provider: "openai", providerTask: {
        providerTaskId: "img-bb5984b0-c8d2", status: "failed", raw: { token: "private" },
      } },
      errorJson: { message: "502", phase: "poll", retryable: true, submissionMayHaveOccurred: false },
    }] });
    expect(snapshot?.nodes[0]?.taskEvidence).toEqual({ taskId: "img-bb5984b0-c8d2", status: "failed" });
    expect(snapshot?.nodes[0]?.errorJson).toMatchObject({ phase: "poll", retryable: true, submissionMayHaveOccurred: false });
    expect(JSON.stringify(snapshot)).not.toMatch(/cloud:|private|providerTask/);
  });

  it("publishes failure classification and bounded per-request charge evidence without billing secrets", () => {
    const input = recoverySnapshot();
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!,
      errorJson: {
        message: "No available compatible accounts", failureCategory: "supplier_capacity",
        charge: { status: "charged", amount: 0.125, currency: "CNY", source: "provider_response",
          account: "private-account", apiKey: "private-key", response: { authorization: "private-header" } },
      },
    }] });
    expect(snapshot?.nodes[0]?.errorJson).toEqual({
      message: "No available compatible accounts", failureCategory: "supplier_capacity",
      charge: { status: "charged", amount: 0.125, currency: "CNY", source: "provider_response" },
    });
    expect(JSON.stringify(snapshot)).not.toContain("private");
  });

  it("publishes bounded local validation reasons and keeps their origin through the public API", () => {
    const input = recoverySnapshot();
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: {
      message: "请求未提交：输出分辨率不支持当前值", source: "local_validation",
      localMessage: "输出分辨率不支持当前值; token=private-secret", phase: "submit",
      submissionMayHaveOccurred: false, charge: { status: "not_charged", source: "not_submitted" },
    } }] });
    expect(snapshot?.nodes[0]?.errorJson).toMatchObject({ source: "local_validation",
      localMessage: "输出分辨率不支持当前值; token=[redacted]", submissionMayHaveOccurred: false });
    expect(snapshot?.nodes[0]?.errorJson).not.toHaveProperty("providerMessage");
    expect(JSON.stringify(snapshot)).not.toContain("private-secret");
    const malformed = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: {
      message: "校验失败", source: "private-secret", localMessage: "x".repeat(3_000),
    } }] });
    expect(malformed?.nodes[0]?.errorJson).not.toHaveProperty("source");
    expect(malformed?.nodes[0]?.errorJson?.localMessage).toHaveLength(2_048);
  });

  it.each([
    { status: "not_charged", amount: 0, currency: "credits", source: "provider_response" },
    { status: "not_charged", amount: 0, source: "not_submitted" },
    { status: "refunded", amount: 1.5, currency: "USD", source: "provider_response" },
    { status: "charged", source: "provider_response" },
  ])("preserves supported charge evidence: %j", (charge) => {
    const input = recoverySnapshot();
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: { message: "failed", charge } }] });
    expect(snapshot?.nodes[0]?.errorJson?.charge).toEqual(charge);
  });

  it.each([
    { status: "unknown", amount: 99, currency: "USD", source: "provider_response" },
    { status: "charged", amount: 1, source: "not_submitted" },
    { status: "not_charged", amount: 1, source: "provider_response" },
    { status: "not_charged", amount: -1, source: "provider_response" },
    { status: "charged", amount: 0, source: "provider_response" },
    { status: "charged", amount: 1, source: "unconfirmed" },
  ])("does not publish contradictory charge evidence as confirmed: %j", (charge) => {
    const input = recoverySnapshot();
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: { message: "failed", charge } }] });
    expect(snapshot?.nodes[0]?.errorJson?.charge).toEqual({ status: "unknown", source: "unconfirmed" });
  });

  it("rejects arbitrary classifications and malformed amounts/currencies without inventing free billing", () => {
    const input = recoverySnapshot();
    const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: {
      message: "failed", failureCategory: "private-token", charge: {
        status: "charged", amount: Number.NaN, currency: "token=private-secret", source: "provider_response",
      },
    } }] });
    expect(snapshot?.nodes[0]?.errorJson).toEqual({
      message: "failed", charge: { status: "charged", source: "provider_response" },
    });
    const historical = publicRunSnapshot({ ...input, nodes: [{ ...input.nodes[0]!, errorJson: {
      message: "poll failed", phase: "poll", submissionMayHaveOccurred: false,
    } }] });
    expect(historical?.nodes[0]?.errorJson?.charge).toBeUndefined();
    expect(JSON.stringify(snapshot)).not.toContain("private");
  });

  it("does not present local, conflicting, unsafe or absent identifiers as supplier task IDs", () => {
    const input = recoverySnapshot();
    const node = input.nodes[0]!;
    for (const taskId of [null, `cloud:${"a".repeat(64)}`, `openai:${node.workflowRunId}:${node.id}`, `weai:${node.workflowRunId}:${node.id}`, `rest:sync:${node.workflowRunId}:${node.id}`, "https://private.test/?token=secret", "Bearer private", "C:/private/job.json", "x".repeat(257)]) {
      const snapshot = publicRunSnapshot({ ...input, nodes: [{ ...node, providerTaskId: taskId, inputJson: { provider: "openai" } }] });
      expect(snapshot?.nodes[0]?.taskEvidence).toBeUndefined();
    }
    expect(publicRunSnapshot({ ...input, nodes: [{ ...node, inputJson: { provider: "openai", providerTask: { providerTaskId: "conflicting-id", status: "failed" } } }] })?.nodes[0]?.taskEvidence).toBeUndefined();
  });

  it("keeps SSE events to the public status/output subset", () => {
    const event = publicRuntimeEvent({
      type: "node",
      runId: "run-1",
      nodeRunId: "node-run-1",
      at: "2026-01-01T00:00:00.000Z",
      payload: {
        nodeId: "image-1",
        status: "succeeded",
        output: {
          kind: "image",
          assetIds: ["asset-1"],
          prompt: "private prompt",
          providerTask: { raw: "provider-secret" },
        },
        inputJson: { Authorization: "provider-secret" },
      },
    });

    expect(event).toEqual({
      type: "node",
      runId: "run-1",
      nodeRunId: "node-run-1",
      at: "2026-01-01T00:00:00.000Z",
      payload: {
        nodeId: "image-1",
        status: "succeeded",
        output: { kind: "image", assetIds: ["asset-1"] },
      },
    });
    expect(JSON.stringify(event)).not.toContain("provider-secret");
    expect(JSON.stringify(event)).not.toContain("private prompt");
  });
});
