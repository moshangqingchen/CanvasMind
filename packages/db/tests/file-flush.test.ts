import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileRepository } from "../src/file.js";

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
async function fixturePath() {
  const directory = await mkdtemp(join(tmpdir(), "super-canvas-flush-"));
  directories.push(directory);
  return join(directory, "state.json");
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

describe("FileRepository durability barrier", () => {
  it("creates a new store once, then keeps clean and reopened stores unchanged", async () => {
    const path = await fixturePath();
    let replacements = 0;
    const replace = async (from: string, to: string) => { replacements++; return rename(from, to); };
    const repository = new FileRepository(path, replace);
    await repository.flush();
    const bytes = await readFile(path);
    expect(replacements).toBe(1);
    await Promise.all([repository.flush(), repository.flush()]);
    await new FileRepository(path, replace).flush();
    expect(replacements).toBe(1);
    expect(await readFile(path)).toEqual(bytes);
  });

  it("waits for all in-flight generations without requesting an extra snapshot", async () => {
    const path = await fixturePath(), entered = deferred(), resume = deferred();
    let hold = false, replacements = 0;
    const repository = new FileRepository(path, async (from, to) => {
      replacements++;
      if (hold && replacements === 2) { entered.resolve(); await resume.promise; }
      return rename(from, to);
    });
    await repository.saveCanvas({ id: "canvas", graph: { revision: 0 } });
    hold = true;
    const first = repository.saveCanvas({ id: "canvas", graph: { revision: 1 } });
    await entered.promise;
    const second = repository.saveCanvas({ id: "canvas", graph: { revision: 2 } });
    let flushed = false;
    const flush = repository.flush().then(() => { flushed = true; });
    await Promise.resolve();
    expect(flushed).toBe(false);
    resume.resolve();
    await Promise.all([first, second, flush]);
    expect(replacements).toBe(3);
    expect((await new FileRepository(path).getCanvas("canvas"))?.graph).toEqual({ revision: 2 });
    await repository.flush();
    expect(replacements).toBe(3);
  });

  it("retains and retries a failed dirty snapshot before a later clean barrier", async () => {
    const path = await fixturePath();
    let fail = false, replacements = 0;
    const repository = new FileRepository(path, async (from, to) => {
      replacements++;
      if (fail) throw new Error("fixture disk unavailable");
      return rename(from, to);
    });
    await repository.saveCanvas({ id: "canvas", graph: { value: "before" } });
    fail = true;
    await expect(repository.saveCanvas({ id: "canvas", graph: { value: "after" } })).rejects.toThrow("fixture disk unavailable");
    await expect(repository.flush()).rejects.toThrow("fixture disk unavailable");
    expect((await new FileRepository(path).getCanvas("canvas"))?.graph).toEqual({ value: "before" });
    fail = false;
    await repository.flush();
    expect((await new FileRepository(path).getCanvas("canvas"))?.graph).toEqual({ value: "after" });
    const count = replacements;
    await repository.flush();
    expect(replacements).toBe(count);
  });

  it("still persists legacy snapshot migration once", async () => {
    const path = await fixturePath();
    const original = new FileRepository(path);
    await original.saveCanvas({ id: "legacy", graph: { nodes: [] } });
    const legacy = JSON.parse(await readFile(path, "utf8"));
    legacy.version = 1;
    await writeFile(path, JSON.stringify(legacy));
    let replacements = 0;
    const repository = new FileRepository(path, async (from, to) => { replacements++; return rename(from, to); });
    await repository.flush();
    expect(JSON.parse(await readFile(path, "utf8")).version).toBe(2);
    await repository.flush();
    expect(replacements).toBe(1);
  });
});
