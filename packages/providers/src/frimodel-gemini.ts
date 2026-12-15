export const FRIMODEL_GEMINI_IMAGE_DOC = "https://ai-doc.apifox.cn/9285585m0.md";

/** Namespaced IDs in FriModel's gemini_nano plaza, preserved on the wire. */
export const isFriModelGeminiAlias = (id: string): boolean =>
  ["google/gemini-3-pro-image", "google/gemini-3.1-flash-image", "google/gemini-nano-banana-2.1"].includes(id);

export const FRIMODEL_NANO_BANANA_3 = "gemini-nano-banana-3";
export function friModelGeminiGroup(id: string, group: string): boolean {
  return id === FRIMODEL_NANO_BANANA_3 ? ["gemini_pro", "gemini_image"].includes(group) : group === "gemini_nano" && isFriModelGeminiAlias(id);
}
