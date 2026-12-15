/** Only node-owned prompt/material bindings survive applying a generation scheme.
 * Keep this exact list shared by scheme capture, schema rejection and application.
 * Connection credentials and arbitrary old generation fields are never merged.
 */
export const GENERATION_SCHEME_CONTEXT_PARAMETER_KEYS = [
  "prompt", "negative_prompt", "maskAssetId", "maskSourceAssetId", "mask", "maskBase64",
  "image", "images", "image[]", "image_url", "image_urls", "image_guidance",
  "reference_images", "reference_image_urls", "reference_videos", "reference_audios", "reference_voice_ids",
  "first_frame", "last_frame", "start_frame", "end_frame", "first_image_url", "last_image_url",
  "input_reference", "input_video", "reference_video", "video_url", "video_urls", "audio_url",
  "audio_reference", "video_reference", "videos", "audios", "materials", "media", "content",
  "style_references", "element_references", "file_path",
] as const;
const contextKeys = new Set<string>(GENERATION_SCHEME_CONTEXT_PARAMETER_KEYS);
export const isGenerationSchemeContextParameter = (key: string): boolean => contextKeys.has(key);
const credentialKey = /api[-_]?key|(?:^|[-_])(?:access|auth|refresh|bearer)[-_]?token|password|secret|credential|authorization|cookie|private[-_]?key|^(?:token|key)$/iu;
const unsafeKey = (key: string) => ["__proto__", "constructor", "prototype"].includes(key) || credentialKey.test(key);
const fail = (): never => { throw new Error("方案或节点上下文含不可共用的凭据或非 JSON 字段，当前节点未改变。"); };
function copyContext(value: unknown, stack = new Set<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return value;
  if (!value || typeof value !== "object" || stack.has(value)) return fail();
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return fail();
  stack.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.keys(value).some(key => !/^(?:0|[1-9]\d*)$/u.test(key))) return fail();
      return value.map(item => copyContext(item, stack));
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      if (unsafeKey(key)) return fail();
      return [key, copyContext(item, stack)];
    }));
  } finally { stack.delete(value); }
}

/** Selection values come only from the validated scheme; context only from this node.
 * Never coerces values, inserts defaults, removes bindings or consults another node.
 */
export function mergeGenerationSchemeParameters(
  schemeParameters: Readonly<Record<string, unknown>>,
  currentParameters: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schemeParameters)) {
    if (isGenerationSchemeContextParameter(key) || unsafeKey(key) ||
        !["string", "number", "boolean"].includes(typeof value) || typeof value === "number" && !Number.isFinite(value)) return fail();
    result[key] = value;
  }
  for (const key of GENERATION_SCHEME_CONTEXT_PARAMETER_KEYS) {
    if (Object.hasOwn(currentParameters, key) && currentParameters[key] !== undefined)
      result[key] = copyContext(currentParameters[key]);
  }
  return result;
}
