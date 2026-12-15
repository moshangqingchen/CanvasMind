import { classifyModelProductScope, type ModelProductScopeFacts, type ModelProductScopeIdentity } from "./model-product-scope";

/** These consumers previously did not save newly discovered audio. Keep that
 * policy, while preserving any pre-existing audio row byte-for-byte. This is
 * history protection, separate from text scope and from current Key membership. */
export function preserveLegacyAudioRows<T extends ModelProductScopeFacts>(previous: readonly T[], current: readonly T[],
  identity: Omit<ModelProductScopeIdentity, "modelId"> = {}): T[] {
  const audio = (model: T) => classifyModelProductScope(model, { ...identity, modelId: model.id }).kind === "audio-music";
  const historical = previous.flatMap((model, index) => audio(model) ? [{ model, index }] : []);
  const historicalIds = new Set(historical.map(row => row.model.id));
  const result = current.filter(model => !audio(model) && !historicalIds.has(model.id));
  for (const { model, index } of historical) result.splice(Math.min(index, result.length), 0, model);
  return result;
}
