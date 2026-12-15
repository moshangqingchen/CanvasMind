import { afterEach, describe, expect, it, vi } from "vitest";
import type { CreativeThread, CreativeTurn } from "./creative-thread";
import { readThreadChanges } from "./creative-thread-client";
import { readSubmissions } from "./submission-journal";

vi.mock("./client-api", () => ({}));
vi.mock("./creative-workflow", () => ({}));

const turn = (id: string, status = "succeeded") => ({
  snapshot: { run: { id, status, clientRequestId: "request-" + id } },
} as unknown as CreativeTurn);
const initial: CreativeThread = {
  id: "sample", title: "old", revision: 3, before: "a", hasEarlierAttention: true,
  turns: [turn("a"), turn("b", "running"), turn("c")],
};
function setup(turns: CreativeTurn[]) {
  let journal = JSON.stringify(["b", "old"].map(key => ({requestId:"request-"+key, nodes:[]})));
  vi.stubGlobal("localStorage", {getItem:()=>journal, setItem:(_:string, value:string)=>{journal=value;}});
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({ id:"sample", title:"next", revision:4, turns }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());

describe("conversation status deltas", () => {
  it("watches a recovered task through progress and download, even when the thread revision stays the same", async () => {
    const active = turn("b", "running");
    active.snapshot.run.progress = 99;
    active.snapshot.nodes = [{ id: "node", nodeId: "source", status: "running", outputAssetIds: [], progress: 99 }];
    const fetch = setup([active]);
    const generating = await readThreadChanges({ ...initial, revision: 4 });
    expect(generating.turns[1]?.snapshot.nodes[0]?.progress).toBe(99);
    const downloading = turn("b", "running");
    downloading.snapshot.nodes = [{ id: "node", nodeId: "source", status: "archiving", outputAssetIds: [] }];
    fetch.mockResolvedValueOnce(Response.json({ id: "sample", title: "next", revision: 4, turns: [downloading] }));
    const updated = await readThreadChanges(generating);
    expect(updated.turns[1]?.snapshot).toEqual(downloading.snapshot);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetch.mock.calls) {
      expect(new URL(url, "http://localhost").searchParams.get("watch")).toBe("b");
      expect(init?.method ?? "GET").toBe("GET");
      expect(init?.cache).toBe("no-store");
    }
  });
  it("updates a running turn in place, appends new rows once and retains the earlier cursor", async () => {
    const fetch = setup([turn("b"),turn("d")]);
    const next = await readThreadChanges(initial);
    const url = new URL(fetch.mock.calls[0]![0], "http://localhost");
    expect(Object.fromEntries(url.searchParams)).toEqual({id:"sample", after:"c",watch:"b"});
    expect(next).toMatchObject({before:"a",hasEarlierAttention:true,title:"next",revision:4});
    expect(next.turns.map(t=>t.snapshot.run.id)).toEqual(["a","b","c","d"]);
    expect(next.turns[0]).toBe(initial.turns[0]);
    expect(next.turns[1]?.snapshot.run.status).toBe("succeeded");
    expect(readSubmissions("sample").map(r=>r.requestId)).toEqual(["request-old"]);
  });
  it("does not drop an active turn if a refresh is incomplete", async () => {
    setup([turn("d")]);
    await expect(readThreadChanges(initial)).rejects.toThrow(/暂未同步/);
    expect(initial.turns[1]?.snapshot.run.status).toBe("running");
  });
});
