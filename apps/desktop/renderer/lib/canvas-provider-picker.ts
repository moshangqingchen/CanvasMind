import type { ProviderConnectionView } from "./client-api";
import { providerConnectionUsage } from "./provider-connection-options";

/** Retired text connections never appear as generation channels. */
export function canvasPickerConnections<T extends ProviderConnectionView>(
  connections: readonly T[],
  _selectedId: string | undefined,
  _available: (connection: T) => boolean,
): T[] {
  void _selectedId;
  void _available;
  return connections.filter(connection => providerConnectionUsage(connection) === "canvas");
}
