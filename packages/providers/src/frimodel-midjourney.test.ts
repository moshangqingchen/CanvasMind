import { describe, expect, it, vi } from "vitest";
import { StaticConnectionResolver, type NormalizedRequest } from "./index.js";
import { FRIMODEL_MIDJOURNEY_MODEL_IDS, FriModelMidjourneyAdapter, friModelMidjourneyModel, isFriModelMidjourneyConnection, isFriModelMidjourneyResult, isFriModelMidjourneyScope } from "./frimodel-midjourney.js";
const config = { baseUrl: "https://api.frimodel.com/v1", usage: "canvas", modelGroup: "mj_image", accountKeyGroup: "mj_image", modelScanStatus: "live", scannedModelIds: [...FRIMODEL_MIDJOURNEY_MODEL_IDS] };
const resolver = (settings: Record<string, unknown> = config) => new StaticConnectionResolver([{ id: "offline", provider: "openai", apiKey: "offline", baseUrl: "https://api.frimodel.com/v1", settings }]);
const req = (model: string, parameters: Record<string, unknown> = {}): NormalizedRequest => ({ connectionId: "offline", operation: model === "mj_imagine" ? "image.generate" : "image.edit", model, parameters, prompt: "", idempotencyKey: "offline" });
describe("FriModel native Midjourney", () => {
  it("keeps public group membership distinct from permissions and text Describe", () => {
    expect(FRIMODEL_MIDJOURNEY_MODEL_IDS).toHaveLength(13);
    expect(isFriModelMidjourneyConnection(config, "mj_imagine")).toBe(true);
    for (const settings of [{ ...config, scannedModelIds: [] }, { ...config, accountKeyGroup: "gpt_image_adobe" }, { ...config, modelScanStatus: "unauthorized" }, { ...config, baseUrl: "https://other.example/v1" }]) expect(isFriModelMidjourneyConnection(settings, "mj_imagine")).toBe(false);
    const describe = friModelMidjourneyModel({ provider: "openai", config }, { id: "mj_describe", name: "describe", operations: [] });
    expect(describe).toMatchObject({ operations: [], outputKinds: ["text"], metadata: { canvasRunnable: false } });
  });
  it("sends original Blend bytes in order, saves one task and resumes its GET only", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ code: 1, result: "same-task", description: "submitted" }))
      .mockResolvedValueOnce(Response.json({ id: "same-task", status: "SUCCESS", imageUrl: "https://media.example/original.png" }));
    const adapter = new FriModelMidjourneyAdapter(resolver(), { fetch: fetcher });
    const images = [new Uint8Array([137, 80, 78, 71, 0, 255]), new Uint8Array([137, 80, 78, 71, 255, 0])];
    const input = { ...req("mj_blend", { dimensions: "LANDSCAPE", state: "original-reference" }), assets: images.map((data, i) => ({ id: String(i), kind: "image" as const, mimeType: "image/png", data })) }, before = structuredClone(input);
    const task = await adapter.submit(input);
    const body = JSON.parse(String(fetcher.mock.calls[0]![1]?.body));
    expect(body).toEqual({ botType: "MID_JOURNEY", dimensions: "LANDSCAPE", state: "original-reference", base64Array: images.map(a => Buffer.from(a).toString("base64")) });
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://api.frimodel.com/mj/submit/blend");
    expect(isFriModelMidjourneyResult(task.result)).toBe(true);
    const restored = JSON.parse(JSON.stringify(task));
    const current = await new FriModelMidjourneyAdapter(resolver(), { fetch: fetcher }).poll(restored);
    expect(current.status).toBe("succeeded"); expect(isFriModelMidjourneyResult(current.result)).toBe(true);
    expect(String(fetcher.mock.calls[1]![0])).toBe("https://api.frimodel.com/mj/task/same-task/fetch");
    expect(await adapter.extractOutputs(current.result)).toMatchObject([{ kind: "image", url: "https://media.example/original.png" }]);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1); expect(input).toEqual(before);
  });
  it("keeps exact parent buttons and never submits Modal while polling an action", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ code: 21, description: "Waiting for window confirm", result: "action-original" }))
      .mockResolvedValueOnce(Response.json({ id: "action-original", status: "MODAL", buttons: [] }));
    const a = new FriModelMidjourneyAdapter(resolver(), { fetch: fetcher });
    const customId = "opaque-parent-button::CustomZoom::unchanged", request = { ...req("mj_custom_zoom", { taskId: "parent-original", customId, enableRemix: true }), metadata: { midjourneyParentButtons: [{ customId }] } };
    const task = await a.submit(request);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ taskId: "parent-original", customId, enableRemix: true });
    expect((await a.poll(task)).status).toBe("running");
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect((await a.validate({ ...request, parameters: { ...request.parameters, customId: "fabricated" } })).valid).toBe(false);
  });
  it("retains marker after restoring a received response and does not retry a missing task receipt", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: 1, description: "submitted" }));
    const a = new FriModelMidjourneyAdapter(resolver(), { fetch: fetcher }), input = { ...req("mj_imagine"), prompt: "original prompt --ar 16:9" };
    const restored = await a.restoreCloudTask(input, { code: 1, result: "recovered-original" });
    expect(restored.providerTaskId).toBe("recovered-original"); expect(isFriModelMidjourneyResult(restored.result)).toBe(true);
    await expect(a.submit(input)).rejects.toMatchObject({ details: { submissionMayHaveOccurred: true, retryable: false } });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("prepends prepared Imagine reference URLs in original order without inventing an upload", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: 1, result: "imagine-original" }));
    const a = new FriModelMidjourneyAdapter(resolver(), { fetch: fetcher });
    const input: NormalizedRequest = { ...req("mj_imagine"), operation: "image.edit", prompt: "original subject --ar 16:9", assets: [
      { id: "one", kind: "image", mimeType: "image/png", url: "https://media.example/original-alpha.png" },
      { id: "two", kind: "image", mimeType: "image/png", url: "https://media.example/original-style.png" }] };
    const before = structuredClone(input); await a.submit(input);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ botType: "MID_JOURNEY", prompt: `${input.assets![0]!.url} ${input.assets![1]!.url} ${input.prompt}` });
    expect(input).toEqual(before); expect(fetcher).toHaveBeenCalledTimes(1);
    const noUpload = { ...input, assets: [{ id: "local", kind: "image" as const, mimeType: "image/png", data: new Uint8Array([1, 2, 3]) }] };
    expect((await a.validate(noUpload)).valid).toBe(false); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("routes a revoked native scope to explicit denial while restoring the original task without another POST", async () => {
    const revoked = { ...config, modelScanStatus: "unauthorized", scannedModelIds: [] };
    expect(isFriModelMidjourneyScope(revoked, "mj_imagine")).toBe(true);
    expect(isFriModelMidjourneyConnection(revoked, "mj_imagine")).toBe(false);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "original-task", status: "IN_PROGRESS" }));
    const a = new FriModelMidjourneyAdapter(resolver(revoked), { fetch: fetcher }), input = { ...req("mj_imagine"), prompt: "saved original" };
    expect((await a.validate(input)).valid).toBe(false);
    await expect(a.submit(input)).rejects.toThrow(); expect(fetcher).not.toHaveBeenCalled();
    const task = await a.restoreCloudTask(input, { code: 1, result: "original-task" });
    expect(task.providerTaskId).toBe("original-task"); expect(isFriModelMidjourneyResult(task.result)).toBe(true);
    await a.poll(JSON.parse(JSON.stringify(task)));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![1]?.method).toBe("GET");
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://api.frimodel.com/mj/task/original-task/fetch");
  });
});
