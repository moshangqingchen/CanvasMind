import { expect } from "vitest";
import type { ProviderConnectionRecord } from "@super-canvas/db";
import type { ModelDescriptor } from "@super-canvas/providers";
import { catalogModelVisible, classifyModelProductScope, connectionModelScopeIdentity } from "../model-product-scope";

const scope = (connection: ProviderConnectionRecord, model: ModelDescriptor) =>
  classifyModelProductScope(model, connectionModelScopeIdentity(connection, model.id));
const ids = (rows: readonly ModelDescriptor[]) => rows.map(row => row.id).sort();

/** These integrations test identity preservation through the API, not the
 * classifier itself. Unknown history stays stored; without an image/video
 * signal it is absent from the canvas response, as is already-hidden audio. */
export function expectSavedInventoryProjection(connection: ProviderConnectionRecord, source: readonly ModelDescriptor[], actual: readonly ModelDescriptor[]) {
  const expected = connection.config.usage === "agent" ? [] : source.filter(model =>
    catalogModelVisible(model, connectionModelScopeIdentity(connection, model.id), { audioVisible: false }));
  expect(ids(actual), `${connection.id}: exact visible identities`).toEqual(ids(expected));
  expect(new Set(actual.map(row => row.id)).size, `${connection.id}: no duplicated identities`).toBe(actual.length);
  for (const model of actual) {
    if (!model.operations.length && scope(connection, model).needsReview)
      expect(model.metadata?.canvasRunnable, `${connection.id}/${model.id}: review is not execution permission`).toBe(false);
  }
}

/** Byte order is significant for protected historical rows. Do not canonicalize
 * the values, discard unknown fields, or substitute the smaller API array. */
export function expectSavedInventoryHistory(connection: ProviderConnectionRecord, after: ProviderConnectionRecord) {
  const beforeRows = (connection.config.modelCatalogModels ?? []) as unknown as ModelDescriptor[];
  const afterRows = (after.config.modelCatalogModels ?? []) as unknown as ModelDescriptor[];
  expect(ids(afterRows), `${connection.id}: every stored identity survives a local read`).toEqual(ids(beforeRows));
  expect(after.config.scannedModelIds, `${connection.id}: current Key membership is not display projection`).toEqual(connection.config.scannedModelIds);
  for (const model of beforeRows) {
    const decision = scope(connection, model);
    if (decision.kind !== "text-only" && decision.kind !== "audio-music") continue;
    const retained = afterRows.find(row => row.id === model.id);
    expect(retained, `${connection.id}/${model.id}: protected history remains`).toBeDefined();
    expect(Buffer.from(JSON.stringify(retained)), `${connection.id}/${model.id}: exact historical serialization`)
      .toEqual(Buffer.from(JSON.stringify(model)));
  }
}
