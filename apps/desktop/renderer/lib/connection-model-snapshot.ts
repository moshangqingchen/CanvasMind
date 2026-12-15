import type { ModelDescriptor } from "@super-canvas/providers";
import { modelDescriptorListsEqual } from "./model-parameters";
import type { ModelInventoryStatus } from "../features/models/model-projection";

export interface ConnectionModelSnapshot extends ModelInventoryStatus {
  connectionId: string;
  items: ModelDescriptor[];
  authoritative?: boolean;
  loading?: boolean;
  failed?: boolean;
  displayItems?: ModelDescriptor[];
  scanStatus?: string;
  complete?: boolean;
}

/** Inventory provenance must update React even when the model rows are identical. */
export function settledConnectionModelScan(
  current: ConnectionModelSnapshot,
  connectionId: string,
  items: readonly ModelDescriptor[],
  authoritative: boolean,
  status: ModelInventoryStatus = {},
): ConnectionModelSnapshot {
  // A provenance-only change must update the snapshot, but need not replace
  // the equal model rows consumed by every node on this connection.
  const sameItems = current.connectionId === connectionId &&
    (current.items === items || modelDescriptorListsEqual(current.items, items));
  if (current.connectionId === connectionId &&
      Boolean(current.authoritative) === authoritative &&
      current.loading === false && !current.failed &&
      current.scanStatus === status.scanStatus && current.complete === status.complete &&
      current.identity === status.identity && current.source === status.source &&
      current.checkedAt === status.checkedAt && current.lastSuccessAt === status.lastSuccessAt &&
      sameItems) return current;
  return { connectionId, items: sameItems && current.connectionId === connectionId ? current.items : [...items], authoritative, loading: false,
    ...status };
}

/** A cached model list and a successful complete Key inventory are separate facts. */
export function connectionModelInventoryConfirmed(snapshot: ConnectionModelSnapshot): boolean {
  return Boolean(snapshot.authoritative && !snapshot.loading && !snapshot.failed &&
    ["live", "empty"].includes(snapshot.scanStatus ?? "") && snapshot.complete !== false);
}

/** A pending scan may keep its UI schema without making stale models runnable. */
export function pendingConnectionModelScan(
  current: ConnectionModelSnapshot,
  connectionId: string,
  savedDisplayItems: ModelDescriptor[] = [],
): ConnectionModelSnapshot {
  return {
    connectionId,
    items: [],
    authoritative: true,
    loading: true,
    displayItems:
      current.connectionId === connectionId
        ? connectionModelItemsForDisplay(current)
        : savedDisplayItems,
  };
}

/** Only the model/parameter editor uses the previous schema while refreshing. */
export function connectionModelItemsForDisplay(
  snapshot: ConnectionModelSnapshot,
): ModelDescriptor[] {
  return snapshot.loading
    ? snapshot.displayItems ?? snapshot.items
    : snapshot.items;
}
