import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";

type Group = SupplierRecord["catalog"]["groups"][number];
type NamedGroup = Pick<Group, "id" | "label" | "supplierGroupId" | "source" | "status" | "details">;

/** This reserved ID represents public membership, never an account group name. */
export function isPublicSupplierGroupPlaceholder(group: Pick<Group, "id" | "supplierGroupId">): boolean {
  return group.supplierGroupId !== undefined && group.id === `public-group:${group.supplierGroupId}`;
}

/** A price-channel group can contain a category title instead of its account
 * name. Keep the last unambiguous account name for that exact stable ID when
 * the current account-group read was unavailable; retain fresh models/prices. */
export function preserveKnownAccountGroupNames<T extends NamedGroup>(current: readonly NamedGroup[], incoming: readonly T[]): T[] {
  return incoming.map(group => {
    if (group.supplierGroupId === undefined || group.source === "manual" || group.details?.source !== "model-plaza" ||
        isPublicSupplierGroupPlaceholder(group)) return group;
    const known = current.filter(old => old.supplierGroupId === group.supplierGroupId && old.source !== "manual" &&
      (old.details?.source === "key-groups" || old.details?.accountGroupName) && !isPublicSupplierGroupPlaceholder(old));
    const active = known.filter(old => old.status !== "missing" && old.details?.stale !== true);
    const names = new Map((active.length ? active : known).map(old => {
      const name = old.details?.source === "key-groups" ? { id: old.id, label: old.label } : old.details!.accountGroupName!;
      return [name.id, name];
    }));
    if (names.size !== 1) return group;
    const account = [...names.values()][0]!;
    return { ...group, id: account.id, label: account.label, details: { ...group.details, accountGroupName: account } };
  });
}

/** A fresh official stable ID can rename an existing group without reading or
 * replacing its Key. Names, ambiguous rows and historical records cannot. */
export function reconcileSupplierGroupNames(supplier: SupplierRecord, connections: ProviderConnectionRecord[],
  incoming: readonly Group[], initialConnections: readonly ProviderConnectionRecord[] = connections): ProviderConnectionRecord[] {
  const fresh = incoming.filter(group => group.supplierGroupId !== undefined && group.source !== "manual" &&
    group.status !== "missing" && group.details?.stale !== true && group.details?.source !== "model-plaza" && !isPublicSupplierGroupPlaceholder(group));
  return connections.map(connection => {
    const config = connection.config;
    if (!connection.encryptedSecret || config.usage === "disabled" || config.supplierArchived === true ||
        config.supplierId !== supplier.id || config.supplierSourceId !== supplier.state?.sourceId ||
        config.accountKeyGroupId === undefined) return connection;
    const initial = initialConnections.find(item => item.id === connection.id);
    if (!initial || initial.encryptedSecret !== connection.encryptedSecret || initial.provider !== connection.provider ||
        ["supplierId", "supplierSourceId", "accountKeyId", "accountKeyGroupId", "accountKeyGroup", "modelGroup", "usage"].some(key =>
          initial.config[key] !== config[key])) return connection;
    const candidates = fresh.filter(group => group.supplierGroupId === String(config.accountKeyGroupId));
    if (candidates.length !== 1 || config.accountKeyGroup !== undefined && config.modelGroup !== undefined &&
        config.accountKeyGroup !== config.modelGroup) return connection;
    const name = candidates[0]!.id;
    if (config.accountKeyGroup === name && config.modelGroup === name) return connection;
    return { ...connection, config: { ...config, accountKeyGroup: name, modelGroup: name } };
  });
}
