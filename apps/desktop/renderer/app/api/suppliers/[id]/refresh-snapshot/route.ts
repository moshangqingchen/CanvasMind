import { isDeepStrictEqual } from "node:util";
import { parseRouteIdentifier } from "../../../../../lib/api-validation";
import { repository, maskConnection } from "../../../../../lib/server";
import { listSupplierRecords, publicSupplierRecord, supplierOwnsStoredConnection } from "../../../../../lib/supplier-service";

/** Local saved state only: no session/login, scan, repair or write transaction. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const id = parseRouteIdentifier((await context.params).id, "供应商 ID");
  if (!id.success) return id.response;
  try {
    const stored = await repository.getSupplier(id.data);
    const supplier = stored ?? (await listSupplierRecords()).find(item => item.id === id.data);
    if (!supplier || supplier.state?.visibility === "deleted") return Response.json({ supplier: null, connections: [] });
    const rows = (await repository.listConnections()).filter(connection => connection.config.supplierArchived !== true && supplierOwnsStoredConnection(supplier, connection) &&
      (!connection.config.supplierSourceId || connection.config.supplierSourceId === supplier.state?.sourceId));
    if (stored && !isDeepStrictEqual(stored, await repository.getSupplier(id.data)))
      return Response.json({ error: "供应商配置已变化，请重新读取。" }, { status: 409 });
    return Response.json({ supplier: publicSupplierRecord(supplier), connections: rows.map(connection => maskConnection({ ...connection,
      config: { ...connection.config, supplierId: supplier.id } })) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "无法读取此供应商的已保存快照。" }, { status: 500 }); }
}
