import { SupplierConflictError } from "@super-canvas/db";
import { parseRouteIdentifier } from "../../../../../lib/api-validation";
import { jsonError } from "../../../../../lib/server";
import { liveSupplierBalance } from "../../../../../lib/supplier-balance";
import { SupplierServiceError } from "../../../../../lib/supplier-service";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = parseRouteIdentifier((await context.params).id, "供应商 ID");
  if (!id.success) return id.response;
  try {
    const manual = new URL(request.url).searchParams.get("refresh") === "1";
    return Response.json(await liveSupplierBalance(id.data, manual), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof SupplierConflictError) return jsonError("供应商配置已变化", 409);
    return jsonError("余额读取失败", error instanceof SupplierServiceError ? error.status : 500);
  }
}
