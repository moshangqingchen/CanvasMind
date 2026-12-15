import { describe, expect, it } from "vitest";
import { inventoryCount, inventoryReadSummary, inventoryResponseCounts } from "./model-inventory-counts";

describe("inventory scope counts", () => {
  it("keeps absent counts unknown and rejects invalid counts", () => {
    for (const value of [undefined, null, "", -1, 0.5, "unknown", Infinity]) expect(inventoryCount(value)).toBeUndefined();
    expect(inventoryCount("0")).toBe(0);
    expect(inventoryResponseCounts(new Headers({ "X-Model-Inventory-Raw-Count": "12", "X-Model-Inventory-Visible-Count": "0" })))
      .toEqual({ rawModelCount: 12, visibleModelCount: 0 });
  });
  it("distinguishes a raw empty read from a nonempty directory filtered out of scope", () => {
    expect(inventoryReadSummary("empty", 0, 0)).toContain("原始返回 0");
    expect(inventoryReadSummary("live", 0, 12)).toContain("原始返回 12");
    expect(inventoryReadSummary("live", 0)).toContain("当前范围没有");
    expect(inventoryReadSummary("live", 0)).not.toContain("返回 0");
    expect(inventoryReadSummary("live", 2, 12)).toContain("当前范围显示 2");
  });
});
