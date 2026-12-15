import "server-only";
import { isDeepStrictEqual } from "node:util";
import type { ProviderConnectionRecord, SupplierBillingSnapshot, SupplierRecord } from "@super-canvas/db";
import { fetchProviderJson, providerFetch } from "@super-canvas/providers";
import { catalogPipelineReaders } from "./catalog-pipeline-readers";
import { repository } from "./server";

const origin = "https://vapi.chuangxiangai.asia";
const profileUrl = origin + "/api/v1/user/profile";
const walletUrl = origin + "/v1/usage";

// Editing the login or source clears billing and keySync. An old connection
// alone is never enough to identify the current website account.
function account(supplier: SupplierRecord) {
  const state = supplier.state;
  const login = state?.siteLogin;
  const billing = state?.billing;
  if (supplier.siteUrl !== origin || supplier.apiUrl !== origin ||
      (supplier.kind !== "auto" && supplier.kind !== "sub2api") ||
      state?.visibility !== "visible" || !state.sourceId ||
      !login || login.authMode === "access-token" || login.siteUrl !== origin ||
      !login.username || !login.encryptedPassword ||
      !billing?.lastSuccessAt || billing.sourceId !== state.sourceId || billing.sourceUrl !== profileUrl ||
      !state.keySync?.checkedAt) return;
  const verifiedAt = Date.parse(billing.lastSuccessAt);
  if (!Number.isFinite(verifiedAt)) return;
  return { sourceId: state.sourceId, verifiedAt, login, namespace: supplier.supplierKey, kind: supplier.kind };
}

type Account = NonNullable<ReturnType<typeof account>>;
function binding(row: ProviderConnectionRecord, supplierId: string, owner: Account) {
  const c = row.config;
  // Manually replaced keys lose their accountKeyId and import timestamp.
  if (!row.encryptedSecret || row.provider !== "openai" ||
      c.supplierId !== supplierId || c.supplierSourceId !== owner.sourceId ||
      c.supplierKey !== owner.namespace || c.baseUrl !== origin ||
      c.usage !== "canvas" || c.supplierArchived === true || c.modelScanStatus !== "live" ||
      typeof c.accountKeyId !== "string" || !/^[1-9]\d*$/u.test(c.accountKeyId) ||
      !c.accountKeyGroup || c.accountKeyGroup !== c.modelGroup || !c.accountKeyGroupId ||
      typeof c.accountKeyImportedAt !== "string" || !(Date.parse(c.accountKeyImportedAt) <= owner.verifiedAt)) return;
  return [row.id, row.encryptedSecret, c.accountKeyId, c.accountKeyGroupId, c.accountKeyGroup, c.accountKeyImportedAt];
}

// Official UsageApiDocsView, section 1. Only unrestricted.balance is the
// account wallet. The legacy USD label is not a currency declaration.
// https://vapi.chuangxiangai.asia/ui-price-20260922/assets/UsageApiDocsView-CXbRtO9s.js
function walletBalance(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const data = payload as Record<string, unknown>;
  if (data.mode !== "unrestricted" || data.subscription != null || data.quota != null ||
      data.error || data.success === false || data.ok === false ||
      (data.code != null && data.code !== 0 && data.code !== 200) ||
      typeof data.balance !== "number" || !Number.isFinite(data.balance) ||
      (data.remaining != null && data.remaining !== data.balance)) return;
  return data.balance;
}

/** Read one bound wallet without modifying credentials, catalog or billing. */
export async function readSupplierWallet(supplier: SupplierRecord): Promise<SupplierBillingSnapshot | undefined> {
  const owner = account(supplier);
  if (!owner) return;
  const current = async () => {
    const latest = await repository.getSupplier(supplier.id);
    return !!latest && latest.id === supplier.id && isDeepStrictEqual(owner, account(latest));
  };
  try {
    const row = (await repository.listConnections()).find(c => binding(c, supplier.id, owner));
    if (!row || !(await current())) return;
    const identity = binding(row, supplier.id, owner);
    const { apiKey } = await catalogPipelineReaders(row, supplier);
    if (!apiKey) return;
    const response = await fetchProviderJson<unknown>(providerFetch, walletUrl, {
      method: "GET", redirect: "error", cache: "no-store", headers: { authorization: "Bearer " + apiKey },
    }, { phase: "connect", timeoutMs: 12000, maxResponseBytes: 1024 * 1024 });
    const balance = walletBalance(response);
    if (balance === undefined) return;
    const latest = await repository.getConnection(row.id);
    if (!latest || !isDeepStrictEqual(identity, binding(latest, supplier.id, owner)) || !(await current())) return;
    const checkedAt = new Date().toISOString();
    return {
      sourceId: owner.sourceId, sourceUrl: walletUrl, checkedAt, lastSuccessAt: checkedAt,
      status: "partial", balance, unit: "credits", unitBasis: "unspecified", todayStatus: "missing",
      unitNote: "创想ai 账户钱包按站内额度显示。用量接口中的消耗仅限当前 Key，未计入账户总额。",
    };
  } catch {
    // Never relay an upstream body or a credential-bearing transport error.
    return;
  }
}
