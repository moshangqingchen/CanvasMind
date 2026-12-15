import { describe, expect, it } from "vitest";
import type { ModelDescriptor } from "@super-canvas/providers";
import { evaluateImageParameters } from "@super-canvas/providers/image-parameter-contract";
import { imageCapabilityRequestError } from "./image-capability-request";

const model = (resolution: string, specific = false): ModelDescriptor => ({
  id:"test-image", name:"test", operations:["image.generate"],
  metadata:{ imageCapabilityEvidence:[{resolution,status:"unsupported"}],
    ...(specific ? {imageSizeContract:"weai-adobe-20261028"} : {}) },
});

describe("one image contract for tariff and preflight", () => {
  it("classifies 2304 × 1296 using the exact Adobe contract, not pixel area", () => {
    const parameters = {size:"2304x1296"};
    expect(evaluateImageParameters(model("4K",true), parameters).pricingParameters.resolution).toBe("4K");
    expect(imageCapabilityRequestError(model("2K",true),parameters)).toBeNull();
    expect(imageCapabilityRequestError(model("4K",true),parameters)).toContain("4K");
    expect(parameters).toEqual({size:"2304x1296"});
  });
  it("does not invent a tier for unlabelled pixels and honours explicit tiers", () => {
    expect(imageCapabilityRequestError(model("2K"),{size:"2304x1296"})).toBeNull();
    for (const key of ["size_tier","resolution","imageSize","image_size","size"])
      expect(imageCapabilityRequestError(model("4K"),{[key]:"4k"})).toContain("4K");
  });
});
