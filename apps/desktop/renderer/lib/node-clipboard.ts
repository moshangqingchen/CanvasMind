import { PromptPartsSchema, validateGraph } from "@super-canvas/core";
import type { CanvasEdge, CanvasNode } from "../components/types";
import { CanvasGraphSchema } from "./api-validation";
import { withoutLocalExecutionConfig } from "./project-local-config";

export const NODE_CLIPBOARD_TYPE = "application/x-super-canvas-nodes";
export const NODE_CLIPBOARD_TEXT_PREFIX = "SuperCanvas nodes v1\n";
const MAX_CLIPBOARD_LENGTH = 8 * 1024 * 1024;
const credentialKeys = /^(?:(?:x[-_]?)?api[-_]?key|encrypted[-_]?api[-_]?key|api[-_]?key[-_]?encrypted|token|access[-_]?token|refresh[-_]?token|x[-_]auth[-_]token|authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|secret|client[-_]?secret|password|credentials?|private[-_]?key)$/iu;
const transientKeys = new Set(["connectionOptions", "modelOptions", "catalogPickerDirectory", "assets", "mentionAssets", "linkedAssets"]);

export interface CanvasNodeClipboard { nodes: CanvasNode[]; edges: CanvasEdge[] }
let remembered: CanvasNodeClipboard | null = null;

/** A window-local fallback for legacy markers and commands; actual copy events carry the graph. */
export function rememberNodeClipboard(clipboard: CanvasNodeClipboard | null): void { remembered = clipboard; }
export function rememberedNodeClipboard(): CanvasNodeClipboard | null { return remembered; }

function clipboardJson(value: unknown): string {
  return JSON.stringify(withoutLocalExecutionConfig(value), (key, child: unknown) =>
    credentialKeys.test(key) || typeof child === "function" ? undefined : child);
}

function withoutNodePresentation(nodes: unknown): unknown {
  if (!Array.isArray(nodes)) return nodes;
  return nodes.map(node => {
    if (!node || typeof node !== "object" || !node.data || typeof node.data !== "object" || Array.isArray(node.data)) return node;
    return { ...node, data: Object.fromEntries(Object.entries(node.data).filter(([key]) => !transientKeys.has(key))) };
  });
}

/** Keep model/connection references and chosen parameters, never connection secrets or local commands. */
export function encodeNodeClipboard(clipboard: CanvasNodeClipboard): string | null {
  try {
    const payload = clipboardJson({ format: "super-canvas-nodes", version: 1, nodes: withoutNodePresentation(clipboard.nodes), edges: clipboard.edges });
    return payload.length <= MAX_CLIPBOARD_LENGTH && decodeNodeClipboard(payload) ? payload : null;
  } catch { return null; }
}

export function decodeNodeClipboard(value: string): CanvasNodeClipboard | null {
  if (!value || value.length > MAX_CLIPBOARD_LENGTH) return null;
  try {
    const raw: unknown = JSON.parse(value.startsWith(NODE_CLIPBOARD_TEXT_PREFIX) ? value.slice(NODE_CLIPBOARD_TEXT_PREFIX.length) : value);
    if (!raw || typeof raw !== "object" || !("format" in raw) || raw.format !== "super-canvas-nodes" || !("version" in raw) || raw.version !== 1 || !("nodes" in raw) || !("edges" in raw)) return null;
    const parsed = CanvasGraphSchema.safeParse(JSON.parse(clipboardJson({ schemaVersion: 1, nodes: withoutNodePresentation(raw.nodes), edges: raw.edges, viewport: { x: 0, y: 0, zoom: 1 } })));
    if (!parsed.success || !parsed.data.nodes.length) return null;
    // Canvas nodes need concrete positions, titles and array ports for rendering.
    // The shared schema already validates each port and every edge endpoint.
    if (parsed.data.nodes.some(node => !node.position || !node.data || typeof node.data.label !== "string" ||
      node.data.inputs !== undefined && !Array.isArray(node.data.inputs) ||
      node.data.outputs !== undefined && !Array.isArray(node.data.outputs) ||
      node.data.parts !== undefined && !PromptPartsSchema.safeParse(node.data.parts).success ||
      node.data.prompt !== undefined && typeof node.data.prompt !== "string" && !PromptPartsSchema.safeParse(node.data.prompt).success)) return null;
    if (!validateGraph(parsed.data, { checkPorts: false, checkRequiredInputs: false }).valid) return null;
    return { nodes: parsed.data.nodes as CanvasNode[], edges: parsed.data.edges as CanvasEdge[] };
  } catch { return null; }
}

export function writeNodeClipboard(data: Pick<DataTransfer, "setData">, clipboard: CanvasNodeClipboard): boolean {
  const payload = encodeNodeClipboard(clipboard);
  if (!payload) return false;
  data.setData(NODE_CLIPBOARD_TYPE, payload);
  // Native clipboards may drop custom MIME types between windows. The tagged
  // plain-text representation is also usable by the context-menu copy command.
  data.setData("text/plain", NODE_CLIPBOARD_TEXT_PREFIX + payload);
  return true;
}

export function readNodeClipboard(data: Pick<DataTransfer, "getData">): CanvasNodeClipboard | null {
  const payload = data.getData(NODE_CLIPBOARD_TYPE);
  if (payload === "1") return remembered;
  if (payload) return decodeNodeClipboard(payload);
  const text = data.getData("text/plain");
  return text.startsWith(NODE_CLIPBOARD_TEXT_PREFIX) ? decodeNodeClipboard(text) : null;
}
