import type { ModelDescriptor } from "@super-canvas/providers";
import type { JsonObject } from "@super-canvas/db";
import { currentModelCatalog } from "@super-canvas/providers/model-product-scope";
import { classifyModelProductScope, connectionModelScopeIdentity, type ModelProductScopeFacts } from "./model-product-scope";

type Connection = { id?: string; provider?: string; config: Readonly<Record<string, unknown>> };
const historyFacts = (value: unknown): ModelProductScopeFacts[] => Array.isArray(value) ? value.filter((row): row is ModelProductScopeFacts =>
  row !== null && typeof row === "object" && !Array.isArray(row) && typeof row.id === "string" &&
  (row.operations === undefined || Array.isArray(row.operations) && row.operations.every((value: unknown) => typeof value === "string")) &&
  (row.outputKinds === undefined || Array.isArray(row.outputKinds) && row.outputKinds.every((value: unknown) => typeof value === "string")) &&
  (row.metadata === undefined || row.metadata !== null && typeof row.metadata === "object" && !Array.isArray(row.metadata))) : [];
const textOnly = (connection: Connection, model: ModelProductScopeFacts) =>
  classifyModelProductScope(model, connectionModelScopeIdentity(connection, model.id)).kind === "text-only";

/** Small server-owned current-fact overlay only for IDs whose historical text
 * descriptor is immutable. It is not another full catalog or a membership source. */
export function modelScopeCurrentModels(connection: Connection, current: readonly ModelDescriptor[], memberIds: readonly string[]): ModelDescriptor[] {
  const historicalText = new Set(historyFacts(connection.config.modelCatalogModels).filter(model => textOnly(connection, model)).map(model => model.id));
  const members = new Set(memberIds);
  return current.filter(model => {
    const scope = classifyModelProductScope(model, connectionModelScopeIdentity(connection, model.id));
    return historicalText.has(model.id) && members.has(model.id) && ["media", "unknown", "conflict"].includes(scope.kind);
  });
}

/** No new empty column for unaffected legacy records. A previously stored
 * overlay is explicitly cleared when a complete current scan no longer needs it. */
export function modelScopeCurrentFields(connection: Connection, current: readonly ModelDescriptor[], memberIds: readonly string[]): {
  modelScopeCurrentModels?: JsonObject[string];
} {
  const rows = modelScopeCurrentModels(connection, current, memberIds);
  return rows.length || Object.hasOwn(connection.config, "modelScopeCurrentModels")
    ? { modelScopeCurrentModels: rows as unknown as JsonObject[string] } : {};
}

/** Current facts may shadow history for reading, never overwrite its bytes.
 * Resetting the account/Key/group clears this field; membership is also checked
 * here so an obsolete row cannot authorize itself after an empty/denied scan. */
export function currentInventoryModels(connection: Connection): ModelDescriptor[] {
  return currentModelCatalog(connection.config);
}
