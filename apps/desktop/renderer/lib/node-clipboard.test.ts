import { afterEach, describe, expect, it } from "vitest";
import type { CanvasNodeClipboard } from "./node-clipboard";
import { decodeNodeClipboard, encodeNodeClipboard, NODE_CLIPBOARD_TEXT_PREFIX, NODE_CLIPBOARD_TYPE, readNodeClipboard, rememberNodeClipboard, writeNodeClipboard } from "./node-clipboard";

const clipboard: CanvasNodeClipboard = {
  nodes: [
    { id: "source", type: "workflow", position: { x: 10, y: 20 }, data: { label: "Source", nodeType: "prompt", canvasGroupId: "group",
      parts: [{ type: "text", text: "Use " }, { type: "asset", assetId: "original-image", role: "reference" }], outputs: [{ id: "prompt", kind: "text", label: "Prompt" }] } },
    { id: "target", type: "workflow", position: { x: 400, y: 20 }, data: { label: "Target", nodeType: "image-generation", canvasGroupId: "group",
      provider: "openai", connectionId: "chosen-group-connection", model: "chosen-full-model", qualityMode: "custom",
      parameters: { size: "3840x2160", quality: "max", max_tokens: 100, maskAssetId: "mask", maskSourceAssetId: "original-image" },
      inputs: [{ id: "prompt", kind: "text", label: "Prompt" }], outputs: [{ id: "image", kind: "image", label: "Image" }] } },
  ],
  edges: [{ id: "edge", source: "source", target: "target", sourceHandle: "prompt", targetHandle: "prompt", data: { referenceOrder: 3 } }],
};
function transfer() {
  const values = new Map<string, string>();
  return { values, setData: (type: string, value: string) => { values.set(type, value); }, getData: (type: string) => values.get(type) ?? "" };
}
afterEach(() => rememberNodeClipboard(null));

describe("node clipboard", () => {
  it("carries the complete graph into another window without memory state, preserving chosen configuration and groups", () => {
    const data = transfer();
    expect(writeNodeClipboard(data, clipboard)).toBe(true);
    rememberNodeClipboard(null);
    expect(data.getData(NODE_CLIPBOARD_TYPE)).not.toBe("1");
    expect(readNodeClipboard(data)).toEqual(clipboard);
    data.values.delete(NODE_CLIPBOARD_TYPE);
    expect(readNodeClipboard(data)).toEqual(clipboard);
  });

  it("removes actual credentials and executable configuration without changing model parameters or source objects", () => {
    const source = structuredClone(clipboard);
    Object.assign(source.nodes[1]!.data, { apiKey: "do-not-copy", connection: { config: { headers: { Authorization: "secret", "x-api-key": "nested-secret" }, access_token: "private" } },
      __runtimeConnection: { apiKey: "runtime-secret" }, cli: { executable: "private.exe" }, connectionOptions: [{ apiKey: "transient-secret" }] });
    source.nodes[1]!.data.parameters!.nested = { password: "sensitive", size: "user-value" };
    source.nodes[1]!.data.parameters!.assets = ["parameter-asset-reference"];
    const payload = encodeNodeClipboard(source)!;
    expect(payload).not.toMatch(/do-not-copy|nested-secret|runtime-secret|transient-secret|private\.exe|sensitive/);
    const restored = decodeNodeClipboard(payload)!;
    expect(restored.nodes[1]!.data).toMatchObject({ connectionId: "chosen-group-connection", model: "chosen-full-model", qualityMode: "custom",
      parameters: { size: "3840x2160", quality: "max", max_tokens: 100, maskAssetId: "mask", assets: ["parameter-asset-reference"], nested: { size: "user-value" } } });
    expect(source.nodes[1]!.data.apiKey).toBe("do-not-copy");
  });

  it("does not paste remembered nodes over ordinary text or a malformed new payload", () => {
    rememberNodeClipboard(clipboard);
    const data = transfer();
    data.setData("text/plain", "user copied document text");
    expect(readNodeClipboard(data)).toBeNull();
    data.setData(NODE_CLIPBOARD_TYPE, "{bad json");
    expect(readNodeClipboard(data)).toBeNull();
    data.setData(NODE_CLIPBOARD_TYPE, "1");
    expect(readNodeClipboard(data)).toEqual(clipboard);
  });

  it("rejects unsupported, oversized or malformed graphs before rendering them", () => {
    const payload = JSON.parse(encodeNodeClipboard(clipboard)!);
    expect(decodeNodeClipboard(JSON.stringify({ ...payload, version: 2 }))).toBeNull();
    expect(decodeNodeClipboard(NODE_CLIPBOARD_TEXT_PREFIX + "x".repeat(8 * 1024 * 1024))).toBeNull();
    expect(decodeNodeClipboard(JSON.stringify({ ...payload, nodes: [payload.nodes[0], payload.nodes[0]] }))).toBeNull();
    expect(decodeNodeClipboard(JSON.stringify({ ...payload, edges: [{ id: "missing", source: "missing", target: "target" }] }))).toBeNull();
    payload.nodes[0].data.parts = "not an array";
    expect(decodeNodeClipboard(JSON.stringify(payload))).toBeNull();
  });
});
