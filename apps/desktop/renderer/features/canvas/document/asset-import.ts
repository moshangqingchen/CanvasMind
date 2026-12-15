import { port, createNode, setImportedNodeAspectRatio, positiveDimension } from "../../../lib/canvas-node-factory";
import { placeCanvasBatch, repairCanvasBatch } from "../../../lib/canvas-placement";
import { type CanvasNode } from "../../../components/types";
import { nodeDimensions } from "./result-graph";

export const importFileAspectRatios = new WeakMap<File, number>();
export interface CanvasImportBatch {
  nodeIds: string[];
  positions: Map<string, { x: number; y: number }>;
  anchor: { x: number; y: number };
  lastAt?: number;
  projectId: string | null;
}

export function repairImportedNodes(nodes: CanvasNode[], batches: ReadonlyMap<string, CanvasImportBatch>, nodeId: string): CanvasNode[] {
  const batch = batches.get(nodeId);
  if (!batch) return nodes;
  const ids = new Set(batch.nodeIds);
  const rect = (node: CanvasNode) => ({ id: node.id, position: node.position,
    width: positiveDimension(node.style?.width) ?? nodeDimensions(node).width,
    height: positiveDimension(node.style?.height) ?? nodeDimensions(node).height });
  const positions = repairCanvasBatch(nodes.filter(node => ids.has(node.id)).map(rect), batch.positions,
    nodes.filter(node => !ids.has(node.id) && !node.hidden).map(rect));
  const next = nodes.map(node => {
    const position = positions.get(node.id);
    if (!position || (position.x === node.position.x && position.y === node.position.y)) return node;
    batch.positions.set(node.id, position);
    return { ...node, position };
  });
  return next;
}

export function placeImportedNodeBatch(
  added: CanvasNode[], occupied: readonly CanvasNode[], anchor: { x: number; y: number },
  batches: Map<string, CanvasImportBatch>, projectId: string | null,
): CanvasNode[] {
  const positions = placeCanvasBatch(added.map(node => ({ id: node.id, ...nodeDimensions(node) })), anchor,
    occupied.filter(node => !node.hidden).map(node => ({ id: node.id, position: node.position, ...nodeDimensions(node) })));
  const batch: CanvasImportBatch = { nodeIds: added.map(node => node.id), positions, anchor, projectId };
  return added.map(node => {
    batches.set(node.id, batch);
    return { ...node, selected: true, position: positions.get(node.id)! };
  });
}

export interface PendingAssetImport {
  file: File;
  node: CanvasNode;
  nodeId: string;
  previewUrl?: string;
}

export interface PendingNativeDrop {
  nodeId: string;
  createdAt: number;
}

export const NATIVE_DROP_DEDUPE_WINDOW_MS = 8_000;

export function nativeDropContentKey(input: {
  name: string;
  size: number;
}): string {
  return JSON.stringify([input.name, input.size]);
}

export function filesForNativeDrop(
  fileListFiles: readonly File[],
  itemFiles: readonly File[],
): File[] {
  // `DataTransfer.files` and `DataTransfer.items` usually expose the same
  // files as separate File objects. Prefer the canonical file list so two
  // genuinely distinct files with identical metadata are not collapsed.
  return [...(fileListFiles.length > 0 ? fileListFiles : itemFiles)];
}

interface NativeDropFileHandle {
  kind: string;
  getFile?: () => Promise<File>;
}

interface NativeDropFileEntry {
  isFile: boolean;
  file: (
    success: (file: File) => void,
    failure?: (error: DOMException) => void,
  ) => void;
}

type ExtendedNativeDropItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<NativeDropFileHandle | null>;
  webkitGetAsEntry?: () => NativeDropFileEntry | null;
};

function fileFromNativeDropEntry(
  entry: NativeDropFileEntry | null,
): Promise<File | null> {
  if (!entry?.isFile) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      entry.file(resolve, () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Chromium can expose files dragged from desktop applications through three
 * different surfaces. WeChat and other Electron apps sometimes leave the
 * classic FileList empty while still exposing a File System Access handle or
 * a legacy FileEntry, so try all of them while the drop permission is active.
 */
export async function filesFromNativeDrop(
  fileListFiles: readonly File[],
  transferItems: readonly DataTransferItem[],
): Promise<File[]> {
  if (fileListFiles.length > 0) return [...fileListFiles];

  const fileItems = transferItems.filter((item) => item.kind === "file");
  const pending = fileItems.map((rawItem) => {
    const item = rawItem as ExtendedNativeDropItem;
    const direct = item.getAsFile();
    if (direct) return { direct, handle: null, entry: null };

    let handle: Promise<NativeDropFileHandle | null> | null = null;
    try {
      handle = item.getAsFileSystemHandle?.() ?? null;
    } catch {
      handle = null;
    }

    let entry: NativeDropFileEntry | null = null;
    try {
      entry =
        (
          rawItem as unknown as {
            webkitGetAsEntry?: () => NativeDropFileEntry | null;
          }
        ).webkitGetAsEntry?.() ?? null;
    } catch {
      entry = null;
    }
    return { direct: null, handle, entry };
  });

  const files = await Promise.all(
    pending.map(async ({ direct, handle, entry }) => {
      if (direct) return direct;
      if (handle) {
        try {
          const resolved = await handle;
          if (resolved?.kind === "file" && resolved.getFile)
            return await resolved.getFile();
        } catch {
          // Fall through to the older FileEntry API below.
        }
      }
      return fileFromNativeDropEntry(entry);
    }),
  );
  return files.filter((file): file is File => Boolean(file));
}

export function availablePendingNativeDrop(
  entries: readonly PendingNativeDrop[],
  unavailableNodeIds: ReadonlySet<string>,
  now: number,
): PendingNativeDrop | undefined {
  return entries.find(
    (entry) =>
      now - entry.createdAt < NATIVE_DROP_DEDUPE_WINDOW_MS &&
      !unavailableNodeIds.has(entry.nodeId),
  );
}

export function createPendingAssetInputNode(
  file: File,
  position: { x: number; y: number },
): { node: CanvasNode; previewUrl?: string } {
  const kind = file.type.startsWith("video/")
    ? "video"
    : file.type.startsWith("audio/")
      ? "audio"
      : "image";
  const previewUrl =
    (kind === "image" || kind === "video" || kind === "audio") &&
    typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(file)
      : undefined;
  const node = createNode("asset-input", position);
  node.id = `pending-import-${crypto.randomUUID()}`;
  node.data = {
    ...node.data,
    label: file.name || "剪贴板素材",
    description: "素材已放入画布，正在后台导入…",
    assetKind: kind,
    pendingImport: true,
    ...(previewUrl ? { pendingPreviewUrl: previewUrl } : {}),
    outputs: [
      port(
        "asset",
        kind,
        kind === "video" ? "视频" : kind === "audio" ? "音频" : "图片",
      ),
    ],
  };
  const ratio = importFileAspectRatios.get(file);
  if (ratio) setImportedNodeAspectRatio(node, ratio);
  return { node, ...(previewUrl ? { previewUrl } : {}) };
}
