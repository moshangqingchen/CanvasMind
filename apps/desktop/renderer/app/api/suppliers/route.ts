import { parseJsonRequest } from "../../../lib/api-validation";
import { supplierBillingForDisplay } from "../../../lib/supplier-billing-display";
import { currentSupplierSiteLogin } from "../../../lib/supplier-site-session";
import { jsonError, repository } from "../../../lib/server";
import {
  createSupplierRecord,
  listSupplierRecords,
  publicSupplierRecord,
  SupplierInputSchema,
  SupplierServiceError,
} from "../../../lib/supplier-service";

export async function GET(request?: Request) {
  if (request && new URL(request.url).searchParams.get("view") === "balances") {
    // Avoid projecting catalogs, historical models, account names or connections for balance labels.
    const suppliers = await repository.listSuppliers();
    const accounts = suppliers.flatMap(s => {
      if (s.state?.visibility !== "visible") return [];
      const { sourceId, visibility, revision, billing } = s.state;
      return [{ id: s.id, name: s.name, supplierKey: s.supplierKey, siteLogin: { configured: Boolean(currentSupplierSiteLogin(s)) },
        state: { sourceId, visibility, revision, billing: billing?.sourceId === sourceId ? supplierBillingForDisplay(s, billing) : undefined } }];
    });
    return Response.json(accounts, { headers: { "Cache-Control": "no-store" } });
  }
  return Response.json(
    (await listSupplierRecords()).map(publicSupplierRecord),
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function POST(request: Request) {
  const parsed = await parseJsonRequest(request, SupplierInputSchema);
  if (!parsed.success) return parsed.response;
  try {
    return Response.json(
      publicSupplierRecord(await createSupplierRecord(parsed.data)),
      { status: 201 },
    );
  } catch (error) {
    return jsonError(
      error instanceof SupplierServiceError ? error.message : "供应商保存失败",
      error instanceof SupplierServiceError ? error.status : 500,
    );
  }
}
