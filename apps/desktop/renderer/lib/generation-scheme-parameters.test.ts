import { it } from "vitest";
import assert from "node:assert/strict";
import { mergeGenerationSchemeParameters, isGenerationSchemeContextParameter } from "./generation-scheme-parameters";

it("replaces generation choices exactly while retaining this node's prompt and mask", () => {
  const current = { size: "1K", quality: "low", duration: 3, seed: 4, mode: "old", prompt: "own prompt", negative_prompt: "own negative", maskAssetId: "mask-a", maskSourceAssetId: "source-a", mask: "https://assets.invalid/mask.png" };
  const next = { size: "4K", quality: "max" };
  assert.deepEqual(mergeGenerationSchemeParameters(next, current), { ...next, prompt: "own prompt", negative_prompt: "own negative", maskAssetId: "mask-a", maskSourceAssetId: "source-a", mask: "https://assets.invalid/mask.png" });
  assert.equal(current.size, "1K"); assert.equal(current.mode, "old"); assert.deepEqual(next, { size: "4K", quality: "max" });
});
it("retains nested media order/roles without aliasing the source node", () => {
  const current = { reference_images: [{ url: "https://assets.invalid/first.png", role: "first_frame" }, { url: "https://assets.invalid/second.png", role: "reference" }], reference_voice_ids: "voice-1,voice-2", input_video: "https://assets.invalid/source.mp4", materials: [{ type: "audio", url: "https://assets.invalid/original.wav" }], image_guidance: [{ url: "https://assets.invalid/alpha.png", strength: "MID" }] };
  const before = structuredClone(current), result = mergeGenerationSchemeParameters({ duration: 8 }, current);
  assert.deepEqual(result, { duration: 8, ...before });
  assert.notEqual(result.reference_images, current.reference_images);
  (result.reference_images as Array<{ url: string }>)[0]!.url = "changed-copy";
  assert.deepEqual(current, before);
});
it("retains explicit cleared/empty context without inventing or dropping bindings", () => {
  assert.deepEqual(mergeGenerationSchemeParameters({}, { prompt: "", negative_prompt: "", reference_images: [], mask: null, image: false, reference_videos: undefined }), { prompt: "", negative_prompt: "", reference_images: [], mask: null, image: false });
});
it("never inherits old credentials or arbitrary old generation/context-like names", () => {
  const result = mergeGenerationSchemeParameters({ quality: "high", max_tokens: 500 }, { apiKey: "opaque", access_token: "opaque", Authorization: "opaque", credentialEpoch: "opaque", password: "opaque", size: "1K", mask_strength: .1, otherAssetId: "unknown-id" });
  assert.deepEqual(result, { quality: "high", max_tokens: 500 });
});
it("refuses prompt/material injection from a bypassed scheme", () => {
  for (const key of ["prompt", "negative_prompt", "maskAssetId", "input_video", "reference_image_urls", "reference_voice_ids", "materials"]) assert.throws(() => mergeGenerationSchemeParameters({ [key]: "injected" }, {}), /当前节点未改变/u);
});
it("refuses credential fields from the scheme without echoing their values", () => {
  for (const key of ["apiKey", "myApiKey", "access_token", "auth_token", "password", "secret", "Authorization", "Cookie", "credentialEpoch"]) {
    assert.throws(() => mergeGenerationSchemeParameters({ [key]: "never-print-me" }, {}), error => error instanceof Error && !error.message.includes("never-print-me"));
  }
});
it("refuses credentials inside retained media objects rather than silently stripping them", () => {
  const current = { reference_images: [{ url: "https://assets.invalid/original.png", headers: { Authorization: "never-print-me" } }] };
  assert.throws(() => mergeGenerationSchemeParameters({ size: "4K" }, current), /当前节点未改变/u);
  assert.equal(current.reference_images[0]!.headers.Authorization, "never-print-me");
});
it("refuses prototype keys, cycles and non-json values", () => {
  const poisoned = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => mergeGenerationSchemeParameters(poisoned, {}));
  assert.throws(() => mergeGenerationSchemeParameters({}, { materials: [poisoned] }));
  const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
  assert.throws(() => mergeGenerationSchemeParameters({}, { content: cyclic }));
  assert.throws(() => mergeGenerationSchemeParameters({ quality: NaN }, {}));
  assert.throws(() => mergeGenerationSchemeParameters({}, { input_reference: new Uint8Array([1, 2]) }));
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});
it("matches explicit known context aliases, never generic generation preferences", () => {
  for (const key of ["negative_prompt", "maskBase64", "input_video", "reference_image_urls", "reference_voice_ids", "start_frame", "image_guidance", "materials"]) assert.equal(isGenerationSchemeContextParameter(key), true);
  for (const key of ["size", "quality", "duration", "mode", "seed", "has_reference_video", "mask_strength", "someAssetId"]) assert.equal(isGenerationSchemeContextParameter(key), false);
});
