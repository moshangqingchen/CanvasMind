import type { ModelDescriptor } from "@super-canvas/providers";
import { modelSupportsGenerationMedia } from "@super-canvas/providers/model-media";
import { withCurrentImageRequestParameters } from "../../lib/image-request-parameters";
import { manualProviderModelDescriptorsForDisplay } from "../../lib/manual-provider-models";
import type { ModelInventoryConnection } from "./model-projection";

/**
 * The All view preserves saved catalog/manual facts when executable inventories
 * intentionally return no rows after an empty or unauthorized read. No authority
 * is changed: projectModelPicker still applies the same connection denial and
 * operation/protocol guards. Current descriptors win exact-ID collisions.
 */
export function modelPickerDisplayInventory(connection: ModelInventoryConnection,
  current: readonly ModelDescriptor[], nodeType: string): ModelDescriptor[] {
  const saved: ModelDescriptor[] = Array.isArray(connection.config.modelCatalogModels)
    ? connection.config.modelCatalogModels.filter((value): value is ModelDescriptor => Boolean(value && typeof value === "object" &&
      typeof value.id === "string" && typeof value.name === "string" && Array.isArray(value.operations))) : [];
  const kind = nodeType === "image-generation" ? "image" : nodeType === "music-generation" ? "music" : "video";
  // A retained trigger may supply an ID-only placeholder when executable rows
  // are empty. It must not shadow the saved descriptor in the All directory.
  const byId = new Map(current.filter(model => model.metadata?.selectionPlaceholder !== true &&
    modelSupportsGenerationMedia(model, kind)).map(model => [model.id, model]));
  for (const model of [...saved, ...manualProviderModelDescriptorsForDisplay(connection)])
    if (!byId.has(model.id)) byId.set(model.id, model);
  // The shared contract helper only reads identity/config. Supply its view-only
  // display fields without credentials; this object is never persisted or sent.
  return withCurrentImageRequestParameters({ ...connection, name: "", apiKey: "" }, [...byId.values()])
    .filter(model => modelSupportsGenerationMedia(model, kind));
}
