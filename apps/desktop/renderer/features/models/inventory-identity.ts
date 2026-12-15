/** Identity only: no secret, React, storage or adapter dependencies. */
export interface ModelInventoryConnection {
  id: string;
  provider: string;
  config: Record<string, unknown>;
  apiKeySet: boolean;
  apiKeyUsable?: boolean;
  /** Response-only hash of randomized encrypted credentials, never a Key. */
  credentialEpoch?: string;
  /** Browser-only inferred display ownership is not part of the stored scope. */
  supplierIdentityProjected?: true;
}

export const MODEL_INVENTORY_IDENTITY_HEADER = "X-Model-Inventory-Identity";

/** Old or partial server records are readable, but cannot prove a Key scope. */
export function hasModelInventoryIdentity(connection: ModelInventoryConnection): boolean {
  return typeof connection.id === "string" && Boolean(connection.id) &&
    typeof connection.provider === "string" && Boolean(connection.provider) &&
    connection.config != null && typeof connection.config === "object" && !Array.isArray(connection.config);
}

/** Shared by the browser request and server record guard, never persisted. */
export function modelInventoryIdentity(connection: ModelInventoryConnection): string {
  if (!hasModelInventoryIdentity(connection))
    return JSON.stringify(["identity-unknown", connection.id ?? null, connection.provider ?? null]);
  return JSON.stringify([connection.id, connection.provider, connection.credentialEpoch,
    ...["supplierId", "supplierSourceId", "baseUrl", "accountKeyId", "accountKeyGroupId",
      "accountKeyGroup", "modelGroup", "protocol", "directorProtocol", "usage", "preset", "customGroup"]
      .map(key => key === "supplierId" && connection.supplierIdentityProjected ? undefined : connection.config[key])]);
}
