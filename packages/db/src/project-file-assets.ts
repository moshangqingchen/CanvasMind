import { collectReferencedAssetIds } from "./asset-references.js";
import type { AssetRecord, CanvasRecord, JsonObject, WorkflowRunRecord } from "./types.js";

export interface ProjectFileLookup {
  fileId: string;
  name: string;
}

function sourceFileId(asset?: AssetRecord): string | undefined {
  const file = asset?.metadata?.projectFile;
  if (file && typeof file === "object" && !Array.isArray(file) &&
      "fileId" in file && typeof file.fileId === "string") return file.fileId;
  return undefined;
}

/** Index physical imports by exact version, and generated archives by the
 * existing --assetId suffix. Never treat either match as project ownership. */
export class ProjectFileAssetIndex {
  private readonly byFile = new Map<string, Set<string>>();
  private readonly order = new Map<string, number>();
  private readonly graphReferences = new WeakMap<JsonObject, Set<string>>();

  index(asset: AssetRecord, previous?: AssetRecord): void {
    if (!this.order.has(asset.id)) this.order.set(asset.id, this.order.size);
    const before = sourceFileId(previous);
    if (before) {
      const old = this.byFile.get(before);
      old?.delete(asset.id);
      if (!old?.size) this.byFile.delete(before);
    }
    const after = sourceFileId(asset);
    if (!after || asset.deleted) return;
    const entries = this.byFile.get(after) ?? new Set<string>();
    entries.add(asset.id);
    this.byFile.set(after, entries);
  }

  match(file: ProjectFileLookup, canvas: CanvasRecord, assets: ReadonlyMap<string, AssetRecord>,
    runs: ReadonlyMap<string, WorkflowRunRecord>): AssetRecord | null {
    const ids = new Set(this.byFile.get(file.fileId));
    // Legal IDs themselves may contain "--". Check each possible boundary
    // within the 96-character limit, preserving the previous suffix semantics.
    const stem = file.name.slice(0, file.name.lastIndexOf("."));
    for (let i = Math.max(0, stem.length - 98); i < stem.length - 2; i++) {
      if (!stem.startsWith("--", i)) continue;
      const id = stem.slice(i + 2);
      if (/^[\w-]{1,96}$/u.test(id)) ids.add(id);
    }
    let best: AssetRecord | undefined;
    for (const id of ids) {
      const asset = assets.get(id);
      if (!asset || asset.deleted) continue;
      const owner = asset.metadata.runId;
      if (asset.metadata.canvasId !== canvas.id &&
          !(typeof owner === "string" && runs.get(owner)?.canvasId === canvas.id)) {
        let references = this.graphReferences.get(canvas.graph);
        if (!references) {
          references = new Set(collectReferencedAssetIds(canvas.graph));
          this.graphReferences.set(canvas.graph, references);
        }
        if (!references.has(id)) continue;
      }
      // Same stable newest-first ordering as listAssets(), including equal
      // timestamps after an archive retry or snapshot import.
      if (!best || best.createdAt.localeCompare(asset.createdAt) < 0 ||
          best.createdAt === asset.createdAt && this.order.get(id)! < this.order.get(best.id)!) best = asset;
    }
    return best ? structuredClone(best) : null;
  }
}
