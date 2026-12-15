import "server-only";
import { createHash } from "node:crypto";
import { SupplierConflictError, type SupplierBillingSnapshot, type SupplierRecord } from "@super-canvas/db";
import { ProviderHttpError, SupplierLoginError, supplierDirectoryBase } from "@super-canvas/providers";
import { billingFailureReason } from "./supplier-billing";
import { readSupplierBalance, type BalanceSettings } from "./supplier-billing-read";
import { supplierBillingForDisplay } from "./supplier-billing-display";
import { getSupplierRecord, SupplierServiceError } from "./supplier-service";
import { currentSupplierSiteLogin, openSupplierSiteSession, supplierSiteLoginCacheIdentity } from "./supplier-site-session";
import { readSupplierWallet } from "./supplier-wallet";

type Session = NonNullable<Awaited<ReturnType<typeof openSupplierSiteSession>>>;
type Result = SupplierBillingSnapshot & { retryAfterMs?: number; needsLogin?: boolean };
type Slot = {
  identity: string;
  session?: Session;
  settings: BalanceSettings;
  pending?: Promise<Result>;
  last?: Result;
  nextRead?: number;
  expiry?: ReturnType<typeof setTimeout>;
};
const slots = new Map<string, Slot>();
const sessionLifetime = 10 * 60_000;
const limitedDelay = 5 * 60_000;

// No credentials in responses or disk caches. A changed account gets a new
// server-side session even if supplier name and group labels are identical.
function identity(s: SupplierRecord) {
  return createHash("sha256").update(JSON.stringify([s.state?.sourceId, s.siteUrl, s.apiUrl, s.kind,
    supplierSiteLoginCacheIdentity(currentSupplierSiteLogin(s))])).digest("hex");
}
function clearSlot(id: string, slot: Slot) {
  clearTimeout(slot.expiry);
  slot.session = undefined;
  if (slots.get(id) === slot) slots.delete(id);
}
function previousBilling(s: SupplierRecord) {
  return s.state?.billing?.sourceId === s.state?.sourceId ? s.state?.billing : undefined;
}
function sessionSite(s: SupplierRecord): SupplierRecord {
  const last = previousBilling(s);
  if (s.kind !== "auto" || !last?.lastSuccessAt) return s;
  const base = supplierDirectoryBase(s.siteUrl);
  if (last.sourceUrl === base + "/api/user/self") return { ...s, kind: "newapi" };
  if (last.sourceUrl === base + "/api/v1/user/profile") return { ...s, kind: "sub2api" };
  return s;
}

async function read(s: SupplierRecord, slot: Slot, manual: boolean): Promise<Result> {
  const sourceId = s.state!.sourceId;
  const unavailable = (error: string, status: "failed" | "unconfigured" = "failed"): Result =>
    ({ sourceId, status, error, checkedAt: new Date().toISOString(), sourceUrl: s.siteUrl, unit: "credits", needsLogin: true });
  if (!currentSupplierSiteLogin(s)) return unavailable("请在连接配置中保存站点登录", "unconfigured");
  const previous = previousBilling(s);
  try {
    if (!slot.session && previous?.status === "failed" &&
      /站点登录已失效|站点访问令牌无效|站点要求登录验证|用户 ID 与访问令牌/.test(previous.error ?? "")) {
      const wallet = await readSupplierWallet(s);
      if (wallet) return { ...wallet, status: "live" };
      if (!manual) return unavailable("请在连接配置中更新站点登录");
    }
    const session = slot.session ?? await openSupplierSiteSession(sessionSite(s));
    if (!session) return unavailable("请先配置站点账号", "unconfigured");
    const result = await readSupplierBalance({ sourceId, siteUrl: s.siteUrl, kind: session.kind }, session.fetch, slot.settings);
    // A temporarily incomplete currency declaration cannot replace
    // a confirmed monetary balance with number-only credits.
    if (result.unit === "credits" && session.kind === "newapi" &&
        (slot.last?.unitBasis === "site-conversion" || previous?.unitBasis === "site-conversion") &&
        (slot.last?.unitBasis === "site-conversion" ? slot.last.unit : previous?.unit) !== "credits") {
      slot.settings.current = undefined;
      throw Error("账户币种待确认");
    }
    if (slots.get(s.id) === slot) slot.session = session;
    return supplierBillingForDisplay(s, result)!;
  } catch (error) {
    const status = error instanceof ProviderHttpError ? error.details.status : error instanceof SupplierLoginError ? error.status : undefined;
    const limited = status === 429 || (error instanceof SupplierLoginError && error.code === "rate_limited");
    const needsLogin = error instanceof SupplierLoginError && !error.retryable;
    if (!limited) slot.session = undefined;
    return { ...unavailable(billingFailureReason(error)), needsLogin,
      retryAfterMs: limited ? limitedDelay : 60_000 };
  }
}

/** No repository writes, generation requests or model scans in the live path. */
export async function liveSupplierBalance(id: string, manual = false): Promise<Result> {
  const supplier = await getSupplierRecord(id);
  let slot = slots.get(id);
  if (!supplier?.state || supplier.state.visibility !== "visible") {
    if (slot) clearSlot(id, slot);
    throw new SupplierServiceError("供应商不存在", 404);
  }
  const key = identity(supplier);
  if (!slot || slot.identity !== key) {
    if (slot) clearSlot(id, slot);
    const fresh: Slot = { identity: key, settings: {} };
    slots.set(id, fresh);
    fresh.expiry = setTimeout(() => clearSlot(id, fresh), sessionLifetime);
    fresh.expiry.unref?.();
    slot = fresh;
  }
  if (slot.pending) return slot.pending;
  if (slot.last && Date.now() < (slot.nextRead ?? 0) && (!manual || slot.last.retryAfterMs === limitedDelay)) return slot.last;
  const current = slot;
  current.pending = read(supplier, current, manual).then(async result => {
    const latest = await getSupplierRecord(id);
    if (!latest?.state || latest.state.visibility !== "visible" || identity(latest) !== key || slots.get(id) !== current) {
      clearSlot(id, current);
      throw new SupplierConflictError();
    }
    current.last = result;
    current.nextRead = Date.now() + (result.needsLogin ? sessionLifetime : result.retryAfterMs ?? 3_000);
    return result;
  }).finally(() => { current.pending = undefined; });
  return current.pending;
}
