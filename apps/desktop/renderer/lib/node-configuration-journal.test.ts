import { describe, expect, it } from "vitest";
import type { CanvasNode } from "../components/types";
import {
  applyPendingNodeConfigurations as applyConfigurations,
  acknowledgeNodeConfigurations,
  adoptPendingNodeConfigurations,
  clearPersistedNodeConfigurations,
  journalNodeConfiguration as journalConfiguration,
  nodeConfigurationRecoveryConflicts,
  nodeConfigurationMatches,
  readPendingNodeConfigurations,
  synchronizePendingNodeConfigurations as synchronizeConfigurations,
} from "./node-configuration-journal";
import { LatestTaskQueue } from "./latest-task-queue";
import { canvasDraftSessionId } from "./canvas-drafts";

const journalNodeConfiguration = (id: string, node: CanvasNode, storage: Storage) => journalConfiguration(id, node, storage, 4);
const synchronizePendingNodeConfigurations = (id: string, nodes: readonly CanvasNode[], storage: Storage) => synchronizeConfigurations(id, nodes, storage, 4);
const applyPendingNodeConfigurations = (nodes: CanvasNode[], id: string, entries: ReturnType<typeof journalConfiguration>) => applyConfigurations(nodes, id, entries, 4);

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

function videoNode(model: string): CanvasNode {
  return {
    id: "video-1",
    type: "workflow",
    position: { x: 0, y: 0 },
    data: {
      label: "视频生成",
      nodeType: "video-generation",
      provider: "rest",
      connectionId: "connection-1",
      model,
      inputs: [{ id: "prompt", kind: "text", label: "Prompt" }],
      parameters: { duration: 15, aspect_ratio: "16:9" },
    },
  };
}

describe("node configuration refresh journal", () => {
  for (const owner of ["same", "foreign"]) it(`does not lose a ${owner} session edit inserted between acknowledgement read and write`, () => {
    class InterleavedStorage extends MemoryStorage {
      afterRead?: () => void;
      override getItem(key: string) {
        const value = super.getItem(key);
        if (key.endsWith(":discarded:old")) {
          const action = this.afterRead; this.afterRead = undefined; action?.();
        }
        return value;
      }
    }
    const storage = new InterleavedStorage();
    const old = { ...journalNodeConfiguration("canvas-1", videoNode("old"), storage)[0]!, token: "old" };
    storage.clear();
    storage.setItem("super-canvas:node-configuration-journal:v1:entry:old", JSON.stringify(old));
    const newer = { ...old, token: "new", sessionId: owner === "same" ? canvasDraftSessionId() : "another-window", data: { model: "newer" } };
    storage.afterRead = () => storage.setItem("super-canvas:node-configuration-journal:v1:entry:new", JSON.stringify(newer));
    acknowledgeNodeConfigurations([old], "canvas-1", 4, 5, storage);
    expect(readPendingNodeConfigurations(storage)).toEqual([newer]);
  });

  it("retains the previous durable configuration when storage quota rejects its replacement", () => {
    class QuotaStorage extends MemoryStorage {
      rejectWrites = false;
      override setItem(key: string, value: string) {
        if (this.rejectWrites) throw new DOMException("full", "QuotaExceededError");
        super.setItem(key, value);
      }
    }
    const storage = new QuotaStorage();
    const old = journalNodeConfiguration("canvas-1", videoNode("durable-old"), storage);
    storage.rejectWrites = true;
    journalNodeConfiguration("canvas-1", videoNode("not-yet-durable"), storage);
    expect(readPendingNodeConfigurations(storage)).toEqual(old);
    synchronizePendingNodeConfigurations("canvas-1", [videoNode("undo-choice")], storage);
    expect(readPendingNodeConfigurations(storage)).toEqual(old);
  });

  it("recognizes an already persisted legacy journal by exact configuration, including nested key order", () => {
    const storage = new MemoryStorage();
    const saved = videoNode("same-model");
    const entry = { ...journalNodeConfiguration("canvas-1", saved, storage)[0]!, baseRevision: undefined };
    const server = { ...saved, data: { ...saved.data, parameters: { aspect_ratio: "16:9", duration: 15 } } };
    expect(nodeConfigurationMatches(server, entry)).toBe(true);
    expect(nodeConfigurationMatches(videoNode("different-model"), entry)).toBe(false);
    expect(nodeConfigurationMatches(undefined, entry)).toBe(false);
  });
  it("does not apply legacy or stale configurations to a newer server revision and keeps them recoverable", () => {
    const storage = new MemoryStorage();
    const entries = journalNodeConfiguration("canvas-1", videoNode("old-unsaved"), storage);
    const legacy = { ...entries[0]!, token: "legacy", sessionId: undefined, baseRevision: undefined, savedAt: Date.now() - 7 * 86400_000 };
    storage.setItem("super-canvas:node-configuration-journal:v1", JSON.stringify([...entries, legacy]));
    const saved = [videoNode("newer-server")];
    expect(applyConfigurations(saved, "canvas-1", readPendingNodeConfigurations(storage), 7)).toBe(saved);
    expect(nodeConfigurationRecoveryConflicts(readPendingNodeConfigurations(storage), 7)).toBe(true);
    expect(readPendingNodeConfigurations(storage)).toHaveLength(2);
    expect(applyConfigurations(saved, "canvas-1", [legacy], 7, true)[0]?.data.model).toBe("old-unsaved");
  });

  it("keeps another session and unknown legacy entries during ordinary saves, undo and acknowledgements", () => {
    const storage = new MemoryStorage();
    const own = journalNodeConfiguration("canvas-1", videoNode("mine"), storage);
    const foreign = { ...own[0]!, token: "foreign", sessionId: "another-live-window", data: { model: "theirs" } };
    const legacy = { ...foreign, token: "legacy", sessionId: undefined, baseRevision: undefined };
    storage.setItem("super-canvas:node-configuration-journal:v1", JSON.stringify([...own, foreign, legacy]));
    const saved = synchronizePendingNodeConfigurations("canvas-1", [videoNode("undone")], storage);
    expect(saved).toHaveLength(1);
    acknowledgeNodeConfigurations(saved, "canvas-1", 4, 5, storage);
    expect(readPendingNodeConfigurations(storage)).toEqual([foreign, legacy]);
    adoptPendingNodeConfigurations("canvas-1", "another-live-window", storage);
    expect(readPendingNodeConfigurations(storage)[0]?.sessionId).toBe(canvasDraftSessionId());
    expect(readPendingNodeConfigurations(storage)[1]?.sessionId).toBeUndefined();
  });

  it("rebases a newer in-flight choice only after the same session's prior save is acknowledged", () => {
    const storage = new MemoryStorage();
    const older = journalNodeConfiguration("canvas-1", videoNode("first"), storage);
    const newer = journalNodeConfiguration("canvas-1", videoNode("second"), storage);
    acknowledgeNodeConfigurations(older, "canvas-1", 4, 5, storage);
    const remaining = readPendingNodeConfigurations(storage);
    expect(remaining).toEqual([{ ...newer[0], baseRevision: 5 }]);
    expect(nodeConfigurationRecoveryConflicts(remaining, 5)).toBe(false);
    expect(applyConfigurations([videoNode("first")], "canvas-1", remaining, 5)[0]?.data.model).toBe("second");
  });

  it("restores per-model parameter selections during an immediate refresh before the server save completes", () => {
    const storage = new MemoryStorage();
    const selected = videoNode("gpt-image-2");
    selected.data.nodeType = "image-generation";
    selected.data.modelParameterSelections = [{ connectionId: "jijiu-key", model: "gpt-image-2-2K/4K", provider: "openai",
      qualityMode: "custom", parameters: { size: "4K", quality: "high" } }];
    journalNodeConfiguration("canvas-1", selected, storage);
    const restored = applyPendingNodeConfigurations([videoNode("old")], "canvas-1", readPendingNodeConfigurations(storage));
    expect(restored[0]?.data.modelParameterSelections).toEqual(selected.data.modelParameterSelections);
  });
  it("restores a model and its derived parameters over the stale server graph", () => {
    const storage = new MemoryStorage();
    const selected = videoNode("seedance-2.0-fast");
    selected.data.qualityMode = "highest";
    const entries = journalNodeConfiguration("canvas-1", selected, storage);

    const restored = applyPendingNodeConfigurations(
      [videoNode("minimax-h3-2k")],
      "canvas-1",
      entries,
    );

    expect(restored[0]?.data).toMatchObject({
      provider: "rest",
      connectionId: "connection-1",
      model: "seedance-2.0-fast",
      qualityMode: "highest",
      parameters: { duration: 15, aspect_ratio: "16:9" },
    });
  });

  it("keeps a newer selection when an older save finishes later", () => {
    const storage = new MemoryStorage();
    const older = journalNodeConfiguration(
      "canvas-1",
      videoNode("happyhouse-1.1"),
      storage,
    );
    journalNodeConfiguration(
      "canvas-1",
      videoNode("seedance-2.0-fast"),
      storage,
    );

    clearPersistedNodeConfigurations(older, storage);

    expect(readPendingNodeConfigurations(storage)).toHaveLength(1);
    expect(readPendingNodeConfigurations(storage)[0]?.data.model).toBe(
      "seedance-2.0-fast",
    );
  });

  it("clears only the discarded canvas configurations", () => {
    const storage = new MemoryStorage();
    const discarded = journalNodeConfiguration(
      "canvas-discarded",
      videoNode("seedance-2.0-fast"),
      storage,
    );
    journalNodeConfiguration(
      "canvas-kept",
      { ...videoNode("minimax-h3-2k"), id: "video-2" },
      storage,
    );

    clearPersistedNodeConfigurations(
      readPendingNodeConfigurations(storage).filter(
        (entry) => entry.canvasId === "canvas-discarded",
      ),
      storage,
    );

    expect(discarded).toHaveLength(1);
    expect(readPendingNodeConfigurations(storage)).toEqual([
      expect.objectContaining({ canvasId: "canvas-kept" }),
    ]);
  });

  it("persists an undo after a failed configuration save without restoring the old journal on reload", () => {
    const storage = new MemoryStorage();
    const original = videoNode("model-a");
    const failed = journalNodeConfiguration("canvas-1", videoNode("model-b"), storage);

    const undone = synchronizePendingNodeConfigurations("canvas-1", [original], storage);
    expect(undone[0]?.token).not.toBe(failed[0]?.token);
    expect(applyPendingNodeConfigurations([videoNode("model-b")], "canvas-1", readPendingNodeConfigurations(storage))[0]?.data.model).toBe("model-a");

    // A full manual/autosave request captures the same token even though it
    // was not initiated by a connection/model selector.
    const retry = synchronizePendingNodeConfigurations("canvas-1", [original], storage);
    expect(retry[0]?.token).toBe(undone[0]?.token);
    clearPersistedNodeConfigurations(retry, storage);
    expect(readPendingNodeConfigurations(storage)).toEqual([]);
    expect(applyPendingNodeConfigurations([original], "canvas-1", readPendingNodeConfigurations(storage))[0]?.data.model).toBe("model-a");
  });

  it("retains a redo and a newer model choice while older snapshots finish saving", () => {
    const storage = new MemoryStorage();
    const selected = journalNodeConfiguration("canvas-1", videoNode("model-b"), storage);
    const undone = synchronizePendingNodeConfigurations("canvas-1", [videoNode("model-a")], storage);
    const redone = synchronizePendingNodeConfigurations("canvas-1", [videoNode("model-b")], storage);

    clearPersistedNodeConfigurations(selected, storage);
    clearPersistedNodeConfigurations(undone, storage);
    expect(readPendingNodeConfigurations(storage)[0]?.token).toBe(redone[0]?.token);

    const latest = journalNodeConfiguration("canvas-1", videoNode("model-c"), storage);
    clearPersistedNodeConfigurations(redone, storage);
    expect(readPendingNodeConfigurations(storage)[0]?.token).toBe(latest[0]?.token);
  });

  it("cleans the journal when an ordinary full snapshot replaces a queued configuration save", async () => {
    const storage = new MemoryStorage();
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const processed: string[] = [];
    const queue = new LatestTaskQueue<{ name: string; entries: ReturnType<typeof synchronizePendingNodeConfigurations> }>(async (request) => {
      processed.push(request.name);
      if (request.name === "in-flight") await gate;
      clearPersistedNodeConfigurations(request.entries, storage);
    });
    const first = queue.enqueue({ name: "in-flight", entries: [] });
    const selected = journalNodeConfiguration("canvas-1", videoNode("model-b"), storage);
    const configSave = queue.enqueue({ name: "configuration", entries: selected });
    const fullSave = queue.enqueue({
      name: "ordinary-full-save",
      entries: synchronizePendingNodeConfigurations("canvas-1", [videoNode("model-b")], storage),
    });

    releaseFirst();
    await Promise.all([first, configSave, fullSave]);
    expect(processed).toEqual(["in-flight", "ordinary-full-save"]);
    expect(readPendingNodeConfigurations(storage)).toEqual([]);
  });

  it("restores cleared optional fields after the journal has been serialized", () => {
    const storage = new MemoryStorage();
    const previous = videoNode("model-b");
    previous.data.qualityMode = "highest";
    journalNodeConfiguration("canvas-1", previous, storage);
    const undone = videoNode("model-a");
    delete undone.data.connectionId;
    delete undone.data.parameters;
    synchronizePendingNodeConfigurations("canvas-1", [undone], storage);

    const restored = applyPendingNodeConfigurations([previous], "canvas-1", readPendingNodeConfigurations(storage));
    expect(restored[0]?.data).toMatchObject({ model: "model-a", connectionId: undefined, parameters: undefined, qualityMode: undefined });
  });

  it("discards removed nodes from the captured canvas and preserves another canvas", () => {
    const storage = new MemoryStorage();
    journalNodeConfiguration("canvas-1", videoNode("model-a"), storage);
    const other = journalNodeConfiguration("canvas-2", videoNode("model-b"), storage);

    expect(synchronizePendingNodeConfigurations("canvas-1", [], storage)).toEqual([]);
    expect(readPendingNodeConfigurations(storage)).toEqual(other);
  });
});
