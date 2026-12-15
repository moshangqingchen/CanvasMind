import type { CanvasDocument, CanvasEdge, CanvasNode } from "../../../components/types";

export const configurationFields = ["provider", "connectionId", "model", "inputs", "parameters", "qualityMode", "modelParameterSelections"] as const;
export type EditIdentity = { canvasId: string; epoch: number; transactionId: string; origin?: "user" | "runtime" | "metadata" | "ack" };
export type FieldValue = { exists: boolean; value?: unknown };
export interface NodeFieldChange { nodeId: string; path: string[]; before: FieldValue; after: FieldValue; parentId?: string; geometry?: true; container?: true }
export interface EdgeChange { id: string; before?: CanvasEdge; after?: CanvasEdge }
export interface FieldPatchEntry extends EditIdentity {
  kind: "patch";
  operation: "EditNodeConfiguration" | "MoveNodes";
  fields: NodeFieldChange[];
  edges: EdgeChange[];
}
export interface EditSession extends EditIdentity {
  operation: FieldPatchEntry["operation"];
  nodeIds: readonly string[];
  fields: NodeFieldChange[];
  edges: EdgeChange[];
  positions: ReadonlyMap<string, { position: CanvasNode["position"]; parentId: string | undefined }>;
}
export type EditEvent = EditIdentity & (
  | { type: "begin"; operation: FieldPatchEntry["operation"]; nodeIds: readonly string[] }
  | { type: "update"; next: CanvasDocument }
  | { type: "commit" | "cancel" }
);
export interface EditReduction { session: EditSession | null; document: CanvasDocument; entry?: FieldPatchEntry; changed: boolean }

export function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object" || Array.isArray(left) !== Array.isArray(right)) return false;
  const a = Object.keys(left), b = Object.keys(right);
  return a.length === b.length && a.every(key => Object.hasOwn(right, key) && sameValue(
    (left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]));
}

function readField(object: unknown, path: readonly string[]): FieldValue {
  let current = object;
  for (const key of path) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, key)) return { exists: false };
    current = (current as Record<string, unknown>)[key];
  }
  return { exists: true, value: structuredClone(current) };
}
function writeField(object: unknown, path: readonly string[], field: FieldValue): unknown {
  if (!path.length) return field.value;
  const [key, ...rest] = path;
  const next = { ...(object && typeof object === "object" ? object : {}) } as Record<string, unknown>;
  if (rest.length) next[key!] = writeField(next[key!], rest, field);
  else if (field.exists) next[key!] = structuredClone(field.value);
  else delete next[key!];
  return next;
}
const identical = (a: FieldValue, b: FieldValue) => a.exists === b.exists && sameValue(a.value, b.value);
const prefix = (a: readonly string[], b: readonly string[]) => a.length <= b.length && a.every((key, index) => key === b[index]);

function composeFields(previous: readonly NodeFieldChange[], changes: readonly NodeFieldChange[]): NodeFieldChange[] {
  const result = [...previous];
  for (const change of changes) {
    const parent = result.find(item => item.nodeId === change.nodeId && item.container === change.container && prefix(item.path, change.path));
    if (parent) {
      const index = result.indexOf(parent);
      result[index] = { ...parent, after: parent.path.length === change.path.length ? change.after : {
        exists: true, value: writeField(parent.after.value, change.path.slice(parent.path.length), change.after),
      } };
      continue;
    }
    const children = result.filter(item => item.nodeId === change.nodeId && item.container === change.container && prefix(change.path, item.path));
    let before = change.before;
    for (const child of children) {
      before = { exists: true, value: writeField(before.value, child.path.slice(change.path.length), child.before) };
      result.splice(result.indexOf(child), 1);
    }
    result.push({ ...change, before });
  }
  return result.filter(change => !identical(change.before, change.after));
}

function configurationChanges(before: CanvasDocument, after: CanvasDocument, ids: readonly string[]): NodeFieldChange[] {
  const result: NodeFieldChange[] = [];
  for (const nodeId of ids) {
    const a = before.nodes.find(node => node.id === nodeId), b = after.nodes.find(node => node.id === nodeId);
    if (!a || !b) continue;
    const paths: string[][] = configurationFields.flatMap(key => {
      if (key === "parameters")
        return [...new Set([...Object.keys(a.data.parameters ?? {}), ...Object.keys(b.data.parameters ?? {})])].map(parameter => ["data", key, parameter]);
      return [["data", key]];
    });
    const beforeContainer = readField(a, ["data", "parameters"]), afterContainer = readField(b, ["data", "parameters"]);
    const containerState = (value: FieldValue): FieldValue => ({ exists: value.exists,
      ...(value.exists ? { value: value.value && typeof value.value === "object" ? {} : value.value } : {}) });
    if (!identical(containerState(beforeContainer), containerState(afterContainer))) result.push({ nodeId, path: ["data", "parameters"],
      before: containerState(beforeContainer), after: containerState(afterContainer), container: true });
    // Mask controls may expand their node. Own only changed geometry fields,
    // never the rest of the node's data, selection or measured dimensions.
    paths.push(...["width", "height"].map(key => ["style", key]));
    for (const path of paths) {
      const oldValue = readField(a, path), newValue = readField(b, path);
      if (!identical(oldValue, newValue)) result.push({ nodeId, path, before: oldValue, after: newValue });
    }
  }
  return result;
}

function composeEdges(previous: readonly EdgeChange[], before: readonly CanvasEdge[], after: readonly CanvasEdge[]): EdgeChange[] {
  const result = new Map(previous.map(change => [change.id, change]));
  const a = new Map(before.map(edge => [edge.id, edge])), b = new Map(after.map(edge => [edge.id, edge]));
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (sameValue(a.get(id), b.get(id))) continue;
    result.set(id, { id, before: result.has(id) ? result.get(id)!.before : structuredClone(a.get(id)), after: structuredClone(b.get(id)) });
  }
  return [...result.values()].filter(change => !sameValue(change.before, change.after));
}

export function applyFieldPatch(document: CanvasDocument, entry: FieldPatchEntry, direction: "before" | "after"): CanvasDocument {
  let changed = false;
  const nodes = document.nodes.map(node => {
    let next = node;
    // Leaf edits precede optional-container cleanup; unrelated metadata fields survive.
    for (const field of [...entry.fields].sort((a, b) => Number(Boolean(a.container)) - Number(Boolean(b.container)))) {
      if (field.nodeId !== node.id || field.geometry && node.parentId !== field.parentId) continue;
      const current = readField(next, field.path);
      if (field.container && current.value && typeof current.value === "object" && Object.keys(current.value).length) continue;
      if (!identical(current, field[direction])) {
        next = writeField(next, field.path, field[direction]) as CanvasNode;
        changed = true;
      }
    }
    return next;
  });
  const nodeIds = new Set(nodes.map(node => node.id));
  const edges = new Map(document.edges.map(edge => [edge.id, edge]));
  for (const edge of entry.edges) {
    const value = edge[direction];
    if (value && nodeIds.has(value.source) && nodeIds.has(value.target)) edges.set(edge.id, structuredClone(value));
    else edges.delete(edge.id);
  }
  const nextEdges = [...edges.values()];
  const edgesChanged = !sameValue(document.edges, nextEdges);
  return changed || edgesChanged ? { ...document, nodes: changed ? nodes : document.nodes, edges: edgesChanged ? nextEdges : document.edges } : document;
}

export function reduceEdit(session: EditSession | null, event: EditEvent, document: CanvasDocument): EditReduction {
  if (event.origin && event.origin !== "user") return { session, document, changed: false };
  if (event.type === "begin") {
    if (session) return { session, document, changed: false };
    return { session: { ...event, fields: [], edges: [], positions: new Map(document.nodes.filter(node => event.nodeIds.includes(node.id))
      .map(node => [node.id, { position: { ...node.position }, parentId: node.parentId }])) }, document, changed: false };
  }
  if (!session || session.canvasId !== event.canvasId || session.epoch !== event.epoch || session.transactionId !== event.transactionId)
    return { session, document, changed: false };
  if (event.type === "update") {
    if (session.operation === "MoveNodes") return { session, document: event.next, changed: event.next !== document };
    return { session: { ...session,
      fields: composeFields(session.fields, configurationChanges(document, event.next, session.nodeIds)),
      edges: composeEdges(session.edges, document.edges, event.next.edges),
    }, document: event.next, changed: event.next !== document };
  }
  const fields = session.operation === "MoveNodes" ? document.nodes.flatMap(node => {
    const start = session.positions.get(node.id);
    return !start || start.parentId !== node.parentId || sameValue(start.position, node.position) ? [] : [{
      nodeId: node.id, path: ["position"], before: { exists: true, value: start.position },
      after: { exists: true, value: { ...node.position } }, parentId: start.parentId, geometry: true as const,
    }];
  }) : session.fields.filter(field => !field.container || session.fields.some(child =>
    !child.container && child.nodeId === field.nodeId && prefix(field.path, child.path)));
  const entry: FieldPatchEntry = { kind: "patch", operation: session.operation, canvasId: session.canvasId,
    epoch: session.epoch, transactionId: session.transactionId, fields, edges: session.edges };
  if (event.type === "cancel") {
    const reverted = applyFieldPatch(document, entry, "before");
    return { session: null, document: reverted, changed: reverted !== document };
  }
  return { session: null, document, changed: false, ...(fields.length || session.edges.length ? { entry } : {}) };
}
