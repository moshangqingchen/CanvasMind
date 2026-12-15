import { describe, expect, it } from "vitest";
import { curvePoint, curveVisible, sampleLiuguangCurve } from "./liuguang-geometry";

describe("liuguang xyflow path projection", () => {
  it("retains reversed cubic controls and synchronizes viewport pan/zoom", () => {
    const curve = sampleLiuguangCurve("M0,0 C100,0 -220,180 -120,180")!;
    expect(curvePoint(curve, 0)).toEqual([0, 0]); expect(curvePoint(curve, 1)).toEqual([-120, 180]);
    expect(curve.bounds).toEqual({ left: -220, right: 100, top: 0, bottom: 180 });
    expect(curveVisible(curve, 400, 100, [0, 0, 1], 800, 600)).toBe(true);
    expect(curveVisible(curve, 400, 100, [2000, 0, 1], 800, 600)).toBe(false);
    expect(curveVisible(curve, 400, 100, [-400, -100, 2], 800, 600)).toBe(true);
  });
  it("rejects unknown path shapes rather than inventing an edge route", () => {
    expect(sampleLiuguangCurve("M0,0 L100,100")).toBeNull();
    expect(sampleLiuguangCurve("")).toBeNull();
  });
});
