import { documentedCatalogOffer } from "./catalog-documented-offer";
import { matchesSupplierTemplate } from "./supplier-template-source";
import { catalogModelInScope, catalogModelVisible, preserveExcludedModelRows } from "./model-product-scope";
import { preserveLegacyAudioRows } from "./model-legacy-audio-history";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  SupplierConflictError,
  referencesConnections,
  runUsesConnections,
  type SupplierSourceArchive,
  type SupplierState,
  type ProviderConnectionRecord,
  type SupplierRecord,
} from "@super-canvas/db";
import {
  discoverSupplierCatalog,
  normalizeSupplierUrl,
  normalizeSupplierSiteBase,
  supplierDirectoryBase,
  PROVIDER_SUPPLIER_PROFILES,
  encryptSecret,
  decryptSecret,
  SupplierLoginError,
  readSupplierAccountKeys,
  isTk1688CatalogSource,
  isJiasuApiUrl,
  normalizeTk1688CnyModel,
  type SupplierAccountKeys,
} from "@super-canvas/providers";
import { z } from "zod";
import { repository } from "./server";
import { supplierKeyForConnection } from "./supplier-identity";
import { requireServerMasterKey } from "./master-key";
import { planSupplierAccountImport } from "./supplier-account-import";
import { isScannedSupplierGroup } from "./supplier-group-source";
import { canReadPublicCatalogAfterLoginFailure, openSupplierSiteSession } from "./supplier-site-session";
import { supplierBillingForDisplay } from "./supplier-billing-display";
import { isPublicSupplierGroupPlaceholder, preserveKnownAccountGroupNames, reconcileSupplierGroupNames } from "./supplier-group-reconciliation";
import { resetConnectionInventory } from "./connection-inventory-state";
import { legacySupplierId, oldBrandedSupplierId, supplierOwnsStoredConnection } from "./supplier-stored-identity";
export { legacySupplierId, supplierOwnsStoredConnection } from "./supplier-stored-identity";

const url = z
  .string()
  .trim()
  .max(2048)
  .transform((value, context) => {
    try {
      return normalizeSupplierUrl(value);
    } catch {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "请填写不含凭据、查询参数的 HTTP(S) 地址",
      });
      return z.NEVER;
    }
  });
export const SupplierModelSchema = z
  .object({
    id: z.string().trim().min(1).max(256),
    name: z.string().trim().max(256).optional(),
    capability: z.enum(["image", "video"]),
    protocol: z
      .enum([
        "openai-images",
        "openai-videos",
        "chat-completions",
        "responses",
        "gemini",
        "rest",
        "unknown",
      ])
      .optional(),
    priceLabel: z.string().trim().max(256).optional(),
    inputKinds: z.array(z.enum(["text", "image", "image[]", "video", "video[]", "audio", "audio[]"])).max(7).optional(),
    outputKinds: z.array(z.enum(["text", "image", "image[]", "video", "video[]", "audio", "audio[]"])).max(7).optional(),
    limits: z.object({
      maxPromptCharacters: z.number().int().nonnegative().optional(),
      maxInputImages: z.number().int().nonnegative().optional(),
      maxInputVideos: z.number().int().nonnegative().optional(),
      maxInputAudios: z.number().int().nonnegative().optional(),
      maxInputAssets: z.number().int().nonnegative().optional(),
      maxOutputImages: z.number().int().nonnegative().optional(),
      maxInputVideoDurationSeconds: z.number().finite().nonnegative().optional(),
      maxTotalInputVideoDurationSeconds: z.number().finite().nonnegative().optional(),
      maxInputAudioDurationSeconds: z.number().finite().nonnegative().optional(),
      requiresInputImage: z.boolean().optional(),
      requiresInputVideo: z.boolean().optional(),
      supportedMimeTypes: z.array(z.string().max(128)).max(100).optional(),
    }).strict().optional(),
    metadata: z.object({
      modelFactsSource: z.enum(["model-api", "supplier-catalog"]).optional(),
      inputKindsSource: z.enum(["declared", "inferred"]).optional(),
      outputKindsSource: z.enum(["declared", "inferred"]).optional(),
      modelOutputEvidence: z.object({ version: z.literal(1), field: z.string().max(512),
        basis: z.enum(["raw-field", "normalized-field", "local-inference"]),
        values: z.array(z.string().max(128)).max(64), complete: z.boolean() }).strict().optional(),
      modelOutputNormalizedDeclared: z.boolean().optional(),
      modelScopeOperations: z.array(z.string().min(1).max(128)).max(32).optional(),
      operationsSource: z.enum(["declared", "inferred"]).optional(),
      inputLimitSources: z.object({
        maxInputImages: z.enum(["declared", "documentation"]).optional(),
        maxInputVideos: z.enum(["declared", "documentation"]).optional(),
        maxInputAudios: z.enum(["declared", "documentation"]).optional(),
        maxInputAssets: z.enum(["declared", "documentation"]).optional(),
      }).strict().optional(),
      modelKind: z.string().max(256).optional(),
      protocol: z.string().max(256).optional(),
      catalogCapability: z.enum(["image", "video"]).optional(),
      endpointTypes: z.array(z.string().trim().min(1).max(256)).max(100).optional(),
      catalogGenerationDeclarationSource: z.literal("official-category-tag").optional(),
    }).strict().optional(),
  })
  .strict();
const SupplierGroupSchema = z
  .object({
    id: z.string().trim().min(1).max(256),
    label: z.string().trim().min(1).max(256),
    supplierGroupId: z.string().regex(/^\d+$/u).max(20).optional(),
    source: z.enum(["manual", "catalog"]).optional(),
    models: z.array(SupplierModelSchema).max(3000),
    status: z.enum(["available", "missing"]).optional(),
    details: z.object({
      source: z.enum(["model-plaza", "key-groups"]),
      accountGroupName: z.object({ id: z.string().trim().min(1).max(256), label: z.string().trim().min(1).max(256) }).strict().optional(),
      description: z.string().max(8000).optional(),
      referencePrice: z.string().max(256).optional(),
      supportedResolutions: z.array(z.enum(["1K", "2K", "4K"])).max(3).optional(),
      unsupportedResolutions: z.array(z.enum(["1K", "2K", "4K"])).max(3).optional(),
      exclusiveResolutions: z.boolean().optional(),
      imagePrices: z.array(z.object({ resolution: z.enum(["1K", "2K", "4K"]), amount: z.number().finite().nonnegative() }).strict()).max(3).optional(),
      ledgerPrices: z.array(z.object({
        amount: z.number().finite().nonnegative(), currency: z.string().max(20), unit: z.enum(["image", "request"]),
        checkedAt: z.string().max(64), observedAt: z.string().max(64), sourceUrl: url,
        supplierGroupId: z.string().regex(/^\d+$/u).max(20), modelId: z.string().min(1).max(256),
        resolution: z.string().max(32), parameters: z.object({ n: z.number().int().positive(), resolution: z.string().max(32) }).strict(),
        sample: z.literal(true), billingMode: z.string().max(32), notificationAt: z.string().max(64).optional(), notificationSourceUrl: url.optional(),
      }).strict()).max(100).optional(),
      rateMultiplier: z.number().finite().nonnegative().optional(),
      imageRateMultiplier: z.number().finite().nonnegative().optional(),
      concurrencyLimit: z.number().int().positive().optional(),
      rpmLimit: z.number().int().positive().optional(),
      stale: z.boolean().optional(),
    }).strict().optional(),
  })
  .strict();
export const SupplierInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    siteUrl: url.optional(),
    apiUrl: url.optional(),
    kind: z.enum(["auto", "newapi", "sub2api", "langframe", "openai-compatible"]).optional(),
    supplierKey: z.string().trim().min(1).max(128).optional(),
    catalog: z
      .object({ groups: z.array(SupplierGroupSchema).max(500) })
      .strict()
      .optional(),
  })
  .strict();
const normalizeSiteAccessToken = (value: string) => value.trim().replace(/^Bearer(?:\s+|$)/iu, "");
const validSiteAccessToken = (value: string) => Boolean(value) && value.length <= 8192 && !/[\s\u0000-\u001f\u007f]/u.test(value);
const validSiteUserId = (value: string) => /^[1-9]\d{0,18}$/u.test(value) && BigInt(value) <= 9223372036854775807n;
export const SupplierPatchSchema = SupplierInputSchema.partial().extend({
  expectedRevision: z.number().int().nonnegative().optional(),
  visibility: z.enum(["visible", "hidden"]).optional(),
  generationTransport: z.enum(["local", "cloudflare"]).optional(),
  siteLogin: z.union([
    z.object({
      authMode: z.literal("password").optional(),
      username: z.string().trim().min(1).max(256),
      password: z.string().min(1).max(4096),
    }).strict(),
    z.object({
      authMode: z.literal("access-token"),
      accessToken: z.string().transform(normalizeSiteAccessToken).refine(validSiteAccessToken, "请填写有效的后台访问令牌").optional(),
      userId: z.string().trim().refine(validSiteUserId, "用户 ID 必须是后台账号对应的正整数").nullable().optional(),
    }).strict(),
  ])
    .nullable()
    .optional(),
});
export const SupplierScanSchema = z
  .object({
    token: z.string().trim().min(1).max(32768).optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
    verifyCapabilities: z.boolean().optional(),
    catalogOnly: z.boolean().optional(),
  })
  .strict();

export class SupplierServiceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function supplierCatalogScope(supplier: Pick<SupplierRecord, "id" | "state" | "siteUrl" | "apiUrl"> | undefined,
  group: SupplierRecord["catalog"]["groups"][number], modelId: string) {
  return { supplierId: supplier?.id, sourceId: supplier?.state?.sourceId,
    sourceUrl: supplier?.apiUrl ?? supplier?.siteUrl, groupId: String(group.supplierGroupId ?? group.id), modelId };
}

/** Strip server-only credentials from every supplier response. */
export function publicSupplierRecord(supplier: SupplierRecord) {
  const { siteLogin, ...state } = supplier.state ?? {} as Partial<SupplierState>;
  const tk1688 = isTk1688CatalogSource(supplier.siteUrl, supplier.apiUrl);
  if (state.billing) state.billing = supplierBillingForDisplay(supplier, state.billing);
  return {
    ...supplier,
    catalog: { ...supplier.catalog, groups: supplier.catalog.groups.map(group => ({ ...group,
      models: group.models.filter(model => catalogModelVisible(model, supplierCatalogScope(supplier, group, model.id), { audioVisible: false }))
        .map(model => tk1688 ? normalizeTk1688CnyModel(model) : model) })).filter((group, index) => group.models.length > 0 || supplier.catalog.groups[index]!.models.length === 0) },
    ...(supplier.state ? { state } : {}),
    ...(siteLogin
      ? { siteLogin: siteLogin.authMode === "access-token"
          ? { authMode: "access-token" as const, configured: Boolean(siteLogin.encryptedAccessToken), ...(siteLogin.userId ? { userId: siteLogin.userId } : {}) }
          : { authMode: "password" as const, username: siteLogin.username, configured: Boolean(siteLogin.encryptedPassword) } }
      : {}),
  };
}
const builtins = new Map(
  PROVIDER_SUPPLIER_PROFILES.map((profile) => [profile.key, profile]),
);
const string = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";
const safeUrl = (value: unknown) => {
  try {
    return normalizeSupplierUrl(string(value));
  } catch {
    return "";
  }
};
function legacySupplier(connection: ProviderConnectionRecord): SupplierRecord {
  const supplierKey = supplierKeyForConnection(connection);
  const profile = builtins.get(supplierKey);
  const apiUrl = safeUrl(connection.config.baseUrl);
  return {
    id: string(connection.config.supplierId) || legacySupplierId(connection),
    supplierKey,
    name: profile?.label ?? supplierKey,
    apiUrl,
    siteUrl:
      safeUrl(connection.config.supplierWebsiteUrl) ||
      (matchesSupplierTemplate(connection)
        ? safeUrl(profile?.websiteUrl)
        : "") ||
      normalizeSupplierSiteBase(apiUrl),
    kind: "auto",
    catalog: { groups: [] },
    scanStatus: "unscanned",
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  };
}

/** Read-only projection; legacy migration belongs to an explicit write transaction. */
export async function listSupplierRecords(): Promise<SupplierRecord[]> {
  const [stored, connections] = await Promise.all([
    repository.listSuppliers(),
    repository.listConnections(),
  ]);
  const byId = new Map(stored.map((supplier) => [supplier.id, supplier]));
  for (const connection of connections) {
    // Local CLI accounts have their own settings; they are not HTTP suppliers.
    if (connection.provider === "cli") continue;
    const supplier = legacySupplier(connection);
    const oldBranded = byId.get(oldBrandedSupplierId(connection));
    if (!connection.config.supplierId && oldBranded && supplierOwnsStoredConnection(oldBranded, connection))
      continue;
    if (!byId.has(supplier.id)) byId.set(supplier.id, supplier);
  }
  return [...byId.values()];
}
export async function getSupplierRecord(
  id: string,
): Promise<SupplierRecord | null> {
  // Most lookups already have a persisted identity. Avoid loading every
  // account and connection for each model, billing or generation request.
  const stored = await repository.getSupplier(id);
  if (stored) return stored;
  return (
    (await listSupplierRecords()).find((supplier) => supplier.id === id) ?? null
  );
}

export function mergeSupplierCatalog(
  current: SupplierRecord["catalog"],
  incoming: SupplierRecord["catalog"],
  scanning = false,
  complete = true,
  supplier?: Pick<SupplierRecord, "id" | "state" | "siteUrl" | "apiUrl">,
): SupplierRecord["catalog"] {
  const currentScopeCatalog = (catalog: SupplierRecord["catalog"]): SupplierRecord["catalog"] => ({ ...catalog, groups: catalog.groups
    .map(group => ({ ...group, models: group.models.filter(model => catalogModelInScope(model, supplierCatalogScope(supplier, group, model.id), { audioVisible: false })) }))
    .filter((group, index) => group.models.length > 0 || catalog.groups[index]!.models.length === 0) });
  // Historical rows are not view data. Never run the old catalog through a
  // visibility filter, a price refresh or a stale-marker rewrite.
  incoming = currentScopeCatalog(incoming);
  if (scanning) incoming = { ...incoming, groups: preserveKnownAccountGroupNames(current.groups, incoming.groups) };
  const groups = new Map<string, SupplierRecord["catalog"]["groups"][number]>();
  const retainModels = (group: SupplierRecord["catalog"]["groups"][number], models = group.models) => models.map(model =>
    !catalogModelInScope(model, supplierCatalogScope(supplier, group, model.id), { audioVisible: false }) ? model : ({
    ...model, metadata: { ...model.metadata, supplierCatalogModelStale: true,
      ...(model.metadata?.priceSource !== "generated-result" && model.metadata?.priceSource !== "manual" &&
        (model.priceLabel || model.metadata?.priceLabel || model.metadata?.chuangxiangCatalogPricing || model.metadata?.officialCatalogPricing)
        ? { priceStatus: "partial" } : {}) },
  }));
  const excludedGroup = (group: SupplierRecord["catalog"]["groups"][number]) => group.models.length > 0 &&
    group.models.every(model => !catalogModelInScope(model, supplierCatalogScope(supplier, group, model.id), { audioVisible: false }));
  for (const group of current.groups)
    groups.set(
      group.id,
      scanning && complete && group.source !== "manual" && !excludedGroup(group)
        ? { ...group, status: "missing" }
        : scanning && !complete && group.source !== "manual" && !excludedGroup(group)
          ? { ...group, models: retainModels(group), details: { source: "model-plaza", ...group.details, stale: true } }
        : group,
    );
  for (const group of incoming.groups) {
    // Returned public entries are display data; PATCH cannot rewrite them as trusted scans.
    if (!scanning && group.source === "catalog") continue;
    const freshRows = scanning && group.supplierGroupId !== undefined ? incoming.groups.filter(item =>
      item.supplierGroupId === group.supplierGroupId && item.details?.stale !== true && item.source !== "manual" && item.status !== "missing" &&
      !isPublicSupplierGroupPlaceholder(item)) : [];
    const uniqueFresh = freshRows.length === 1;
    const freshAlias = uniqueFresh && freshRows[0]!.id !== group.id;
    // A preserved old-name placeholder is history, never a second current group.
    if (group.details?.stale === true && freshAlias) continue;
    const named = groups.get(group.id);
    const identified = group.supplierGroupId ? current.groups.filter(item => item.supplierGroupId === group.supplierGroupId && item.status !== "missing") : [];
    const freshIdentified = identified.filter(item => item.details?.stale !== true);
    const previous = named && !(group.supplierGroupId && named.supplierGroupId && group.supplierGroupId !== named.supplierGroupId)
      ? named : freshIdentified.length === 1 ? freshIdentified[0] : identified.length === 1 ? identified[0] : undefined;
    if (previous && excludedGroup(previous) && group.models.length === 0) continue;
    const previousLedger = previous?.details?.ledgerPrices;
    const retainLedger = scanning && previousLedger?.length && !group.details?.ledgerPrices?.length &&
      group.supplierGroupId !== undefined && group.supplierGroupId === previous?.supplierGroupId;
    const retainedModels = scanning && (!complete || group.details?.stale === true) && previous
      ? retainModels(previous, previous.models.filter(model => !group.models.some(incoming => incoming.id === model.id))) : [];
    if (uniqueFresh && group.supplierGroupId !== undefined && group.details?.stale !== true && !isPublicSupplierGroupPlaceholder(group))
      for (const [name, old] of groups) if (name !== group.id && old.source !== "manual" && old.supplierGroupId === group.supplierGroupId && !excludedGroup(old))
        groups.set(name, { ...old, status: "missing", models: retainModels(old),
          details: { source: "model-plaza", ...old.details, stale: true } });
    groups.set(group.id, {
      ...group,
      models: preserveExcludedModelRows(previous?.models ?? [], preserveLegacyAudioRows(previous?.models ?? [],
        [...(scanning ? group.models.map(model => documentedCatalogOffer(supplier, group, model)) : group.models), ...retainedModels],
        supplierCatalogScope(supplier, group, "")), supplierCatalogScope(supplier, group, "")),
      ...(scanning && (!complete || group.details?.stale === true) && ((!group.details && previous?.details) || retainedModels.length)
        ? { details: { source: "model-plaza", ...previous?.details, ...group.details, stale: true } } : {}),
      ...(retainLedger ? { details: { source: "model-plaza", ...(group.details ?? previous?.details), ledgerPrices: previousLedger,
        ...(retainedModels.length || group.details?.stale === true || !group.details ? { stale: true } : {}) } } : {}),
      source: scanning ? "catalog" : "manual",
      status: "available",
    });
  }
  return { groups: [...groups.values()] };
}

const addresses = (s: Pick<SupplierRecord, "siteUrl" | "apiUrl">) => ({
  siteUrl: supplierDirectoryBase(s.siteUrl || s.apiUrl),
  apiUrl:
    /\/(?:dashboard|channel-plaza|model-plaza|model-market|marketplace|pricing|models)\/?$/iu.test(
      s.apiUrl || s.siteUrl,
    )
      ? supplierDirectoryBase(s.apiUrl || s.siteUrl)
      : normalizeSupplierUrl(s.apiUrl || supplierDirectoryBase(s.siteUrl)),
});
const fingerprint = (s: Pick<SupplierRecord, "siteUrl" | "apiUrl">) => {
  const a = addresses(s);
  return createHash("sha256")
    .update(`${a.siteUrl}|${normalizeSupplierSiteBase(a.apiUrl)}`)
    .digest("hex");
};
const currentConnections = (
  s: SupplierRecord,
  cs: ProviderConnectionRecord[],
) =>
  cs.filter(
    (c) =>
      c.config.supplierArchived !== true &&
      c.config.supplierSourceId === s.state?.sourceId,
  );
function connectionSummary(c: ProviderConnectionRecord) {
  const scanned = Array.isArray(c.config.scannedModelIds)
    ? c.config.scannedModelIds.filter(
        (id): id is string => typeof id === "string",
      )
    : [];
  const manual = Array.isArray(c.config.manualModels)
    ? c.config.manualModels.flatMap((m) =>
        m && typeof m === "object" && "id" in m && typeof m.id === "string"
          ? [m.id]
          : [],
      )
    : [];
  return {
    id: c.id,
    name: c.name,
    group: String(c.config.modelGroup || "默认群组"),
    modelIds: [...new Set([...scanned, ...manual])],
    usage: String(c.config.usage || "canvas"),
    keyConfigured: Boolean(c.encryptedSecret),
  };
}
function archive(
  s: SupplierRecord,
  cs: ProviderConnectionRecord[],
  reason: SupplierSourceArchive["reason"] = "address-change",
): SupplierSourceArchive {
  return {
    id: s.state!.sourceId,
    siteUrl: s.siteUrl,
    apiUrl: s.apiUrl,
    kind: s.kind,
    catalog: s.catalog,
    connectionIds: currentConnections(s, cs).map((c) => c.id),
    connections: currentConnections(s, cs).map(connectionSummary),
    archivedAt: new Date().toISOString(),
    reason,
  };
}
function initialize(
  s: SupplierRecord,
  cs: ProviderConnectionRecord[],
): { supplier: SupplierRecord; connections: ProviderConnectionRecord[] } {
  if (s.state) return { supplier: s, connections: cs };
  const sourceId = randomUUID();
  const normalized = addresses(s);
  const state: SupplierState = {
    version: 1,
    revision: 0,
    visibility: "visible",
    sourceId,
    fingerprint: fingerprint(s),
    history: [],
  };
  if (s.catalog.groups.length)
    state.history.push({
      id: randomUUID(),
      ...normalized,
      kind: s.kind,
      catalog: s.catalog,
      connectionIds: [],
      archivedAt: new Date().toISOString(),
      reason: "legacy-unverified",
    });
  const historic = new Map<string, SupplierSourceArchive>();
  const connections = cs.map((c) => {
    const apiUrl = safeUrl(c.config.baseUrl);
    if (
      normalizeSupplierSiteBase(apiUrl) ===
      normalizeSupplierSiteBase(normalized.apiUrl)
    )
      return {
        ...c,
        config: { ...c.config, supplierId: s.id, supplierSourceId: sourceId },
      };
    let h = historic.get(apiUrl);
    if (!h) {
      h = {
        id: randomUUID(),
        siteUrl: supplierDirectoryBase(apiUrl),
        apiUrl,
        kind: s.kind,
        catalog: { groups: [] },
        connectionIds: [],
        archivedAt: new Date().toISOString(),
        reason: "legacy-unverified",
      };
      historic.set(apiUrl, h);
    }
    h.connectionIds.push(c.id);
    h.connections = [...(h.connections ?? []), connectionSummary(c)];
    return {
      ...c,
      config: {
        ...c.config,
        supplierId: s.id,
        supplierSourceId: h.id,
        supplierArchived: true,
      },
    };
  });
  state.history.push(...historic.values());
  return {
    supplier: {
      ...s,
      ...normalized,
      state,
      catalog: { groups: [] },
      scanStatus: "unscanned",
      scanError: undefined,
      scannedAt: undefined,
      scanLastSuccessAt: undefined,
      scanErrorCode: undefined,
      scanRetryable: undefined,
    },
    connections,
  };
}
async function context(id: string, expectedRevision?: number) {
  const original = await getSupplierRecord(id);
  if (!original || original.state?.visibility === "deleted")
    throw new SupplierServiceError("供应商不存在或已删除", 404);
  if (
    expectedRevision !== undefined &&
    expectedRevision !== (original.state?.revision ?? 0)
  )
    throw new SupplierConflictError();
  const expectedConnections = (await repository.listConnections()).filter((c) =>
    supplierOwnsStoredConnection(original, c),
  );
  return {
    ...initialize(original, expectedConnections),
    expectedConnections,
    expectedRevision: original.state?.revision ?? 0,
  };
}
async function commit(
  ctx: Awaited<ReturnType<typeof context>>,
  supplier: SupplierRecord,
  connections = ctx.connections,
  deleteConnectionIds?: string[],
) {
  return repository.commitSupplier({
    supplier: {
      ...supplier,
      state: { ...supplier.state!, revision: ctx.expectedRevision + 1 },
    },
    expectedRevision: ctx.expectedRevision,
    expectedConnections: ctx.expectedConnections,
    connections,
    deleteConnectionIds,
  });
}
export async function createSupplierRecord(
  input: z.infer<typeof SupplierInputSchema>,
): Promise<SupplierRecord> {
  const id = randomUUID();
  const a = addresses({
    siteUrl: input.siteUrl ?? "",
    apiUrl: input.apiUrl ?? "",
  });
  return repository.commitSupplier({
    expectedRevision: 0,
    expectedConnections: [],
    connections: [],
    supplier: {
      id,
      name: input.name,
      supplierKey: input.supplierKey || `custom-${id}`,
      ...a,
      kind: input.kind ?? "auto",
      catalog: mergeSupplierCatalog(
        { groups: [] },
        input.catalog ?? { groups: [] },
      ),
      scanStatus: "unscanned",
      state: {
        version: 1,
        revision: 1,
        visibility: "visible",
        sourceId: randomUUID(),
        fingerprint: fingerprint(a),
        history: [],
      },
    },
  });
}
export async function patchSupplierRecord(
  id: string,
  input: z.infer<typeof SupplierPatchSchema>,
): Promise<SupplierRecord> {
  const { catalog, expectedRevision, visibility, siteLogin, generationTransport, ...patch } = input;
  const ctx = await context(id, expectedRevision);
  const s = ctx.supplier;
  if (input.supplierKey && input.supplierKey !== s.supplierKey)
    throw new SupplierServiceError(
      "供应商命名空间不能修改，请新增独立供应商",
      409,
    );
  const next = {
    ...s,
    ...patch,
    ...addresses({
      siteUrl: input.siteUrl ?? s.siteUrl,
      apiUrl: input.apiUrl ?? s.apiUrl,
    }),
    state: {
      ...s.state!,
      visibility: visibility ?? s.state!.visibility,
      generationTransport: generationTransport ?? s.state!.generationTransport ?? "local",
      scanId: undefined,
    },
  };
  const changed = fingerprint(next) !== s.state!.fingerprint;
  let connections = ctx.connections;
  if (changed) {
    delete next.state.siteLogin;
    next.state.history = [...s.state!.history, archive(s, connections)];
    connections = connections.map((c) => ({
      ...c,
      config: { ...c.config, supplierArchived: true },
    }));
    next.state.sourceId = randomUUID();
    next.state.fingerprint = fingerprint(next);
    next.catalog = { groups: [] };
  } else if (input.kind && input.kind !== s.kind) {
    next.catalog = {
      groups: s.catalog.groups.filter((g) => g.source === "manual"),
    };
    connections = connections.map((c) =>
      c.config.supplierArchived === true
        ? c
        : { ...c, config: resetConnectionInventory(c.config) },
    );
  }
  if (siteLogin === null) delete next.state.siteLogin;
  else if (siteLogin) {
    if (!next.siteUrl)
      throw new SupplierServiceError("保存登录信息前请填写站点地址");
    const siteUrl = supplierDirectoryBase(next.siteUrl);
    if (siteLogin.authMode === "access-token") {
      const accessToken = siteLogin.accessToken === undefined ? undefined : normalizeSiteAccessToken(siteLogin.accessToken);
      if (accessToken !== undefined && !validSiteAccessToken(accessToken))
        throw new SupplierServiceError("请填写有效的后台访问令牌");
      if (siteLogin.userId != null && !validSiteUserId(siteLogin.userId.trim()))
        throw new SupplierServiceError("用户 ID 必须是后台账号对应的正整数");
      const previous = !changed && s.state?.siteLogin?.authMode === "access-token" && s.state.siteLogin.siteUrl === siteUrl
        ? s.state.siteLogin : undefined;
      if (siteLogin.accessToken === undefined && !previous?.encryptedAccessToken)
        throw new SupplierServiceError("请填写站点访问令牌后再保存");
      const userId = siteLogin.userId === undefined ? previous?.userId : siteLogin.userId?.trim() ?? undefined;
      next.state.siteLogin = {
        authMode: "access-token",
        encryptedAccessToken: siteLogin.accessToken === undefined
          ? previous!.encryptedAccessToken
          : encryptSecret(accessToken!, requireServerMasterKey()),
        siteUrl,
        ...(userId ? { userId } : {}),
      };
    } else next.state.siteLogin = {
      authMode: "password", username: siteLogin.username,
      encryptedPassword: encryptSecret(siteLogin.password, requireServerMasterKey()), siteUrl,
    };
  }
  if (
    changed ||
    siteLogin !== undefined ||
    (input.kind && input.kind !== s.kind)
  ) {
    delete next.state.keySync;
    delete next.state.billing;
    next.scanStatus = "unscanned";
    next.scanComplete = false;
    next.scannedAt = undefined;
    next.scanError = undefined;
    next.scanLastSuccessAt = undefined;
    next.scanErrorCode = undefined;
    next.scanRetryable = undefined;
  }
  if (catalog) next.catalog = mergeSupplierCatalog(next.catalog, catalog, false, true, next);
  return commit(ctx, next, connections);
}

/** Called before any credentials leave the server, including legacy records. */
export async function assertCurrentSupplierConnection(
  connection: ProviderConnectionRecord,
): Promise<void> {
  if (connection.config.supplierArchived === true)
    throw new SupplierServiceError(
      "此连接已归档，请恢复历史配置或重新选择当前供应商连接",
      409,
    );
  if (!connection.config.supplierId) return;
  const s = await getSupplierRecord(String(connection.config.supplierId));
  if (!s || s.state?.visibility === "deleted")
    throw new SupplierServiceError("供应商已删除，请重新选择连接", 409);
  if (
    (s.state && connection.config.supplierSourceId !== s.state.sourceId) ||
    normalizeSupplierSiteBase(safeUrl(connection.config.baseUrl)) !==
      normalizeSupplierSiteBase(addresses(s).apiUrl)
  )
    throw new SupplierServiceError(
      "连接属于旧地址，请在历史配置中恢复或重新选择连接",
      409,
    );
}
export async function prepareSupplierConnection(input: {
  provider: string;
  config: Record<string, unknown>;
  existingConnection?: ProviderConnectionRecord;
}): Promise<{ config: Record<string, unknown>; existingConnection?: ProviderConnectionRecord }> {
  let existingConnection = input.existingConnection;
  if (!input.config.supplierId) return { config: input.config, existingConnection };
  const ctx = await context(string(input.config.supplierId));
  let s = ctx.supplier;
  if (s.supplierKey !== supplierKeyForConnection(input))
    throw new SupplierServiceError("分组不能关联到其他供应商的命名空间", 409);
  if (
    (input.config.supplierSourceId &&
      input.config.supplierSourceId !== s.state!.sourceId) ||
    input.config.supplierArchived === true
  )
    throw new SupplierServiceError("此分组已归档，请重新选择当前分组", 409);
  if (
    input.config.baseUrl &&
    normalizeSupplierSiteBase(safeUrl(input.config.baseUrl)) !==
      normalizeSupplierSiteBase(s.apiUrl)
  )
    throw new SupplierServiceError(
      "请先在供应商连接地址中修改 API 地址，旧配置将自动归档",
      409,
    );
  const stored = await repository.getSupplier(s.id);
  if (!stored?.state) {
    // Migrate only the exact snapshot the caller validated. A concurrent edit
    // must not become a new baseline for overwriting the connection.
    if (existingConnection && !isDeepStrictEqual(existingConnection,
      ctx.expectedConnections.find(connection => connection.id === existingConnection!.id)))
      throw new SupplierConflictError();
    s = await commit(ctx, s);
    if (existingConnection) {
      const migrated = ctx.connections.find(connection => connection.id === existingConnection!.id)!;
      const current = await repository.getConnection(existingConnection.id);
      if (!current || !isDeepStrictEqual(current, { ...migrated, updatedAt: current.updatedAt }))
        throw new SupplierConflictError();
      existingConnection = current;
    }
  }
  return { existingConnection, config: {
    ...input.config,
    baseUrl: s.apiUrl,
    supplierId: s.id,
    supplierName: s.name,
    supplierSourceId: s.state!.sourceId,
  } };
}

export async function scanSupplierRecord(
  id: string,
  token?: string,
  expectedRevision?: number,
  options: { verifyCapabilities?: boolean; catalogOnly?: boolean } = {},
): Promise<SupplierRecord> {
  const ctx = await context(id, expectedRevision);
  if (token && !ctx.supplier.siteUrl)
    throw new SupplierServiceError("使用临时站点令牌时请明确填写站点地址");
  const scanId = randomUUID();
  let supplier = await commit(ctx, {
    ...ctx.supplier,
    state: { ...ctx.supplier.state!, scanId },
  // A first explicit scan must migrate the legacy supplier and its connection
  // identities atomically, even when only its catalog is being refreshed.
  }, options.catalogOnly && ctx.expectedRevision > 0 ? [] : undefined);
  let initialConnections = currentConnections(
    supplier,
    (await repository.listConnections()).filter((c) => supplierOwnsStoredConnection(supplier, c)),
  );
  // Keep the original consumer choices across account synchronization. A user
  // edit/deletion during catalog reads must not become the new import baseline.
  const mediaInitialConnections = [...initialConnections];
  let result: Awaited<ReturnType<typeof discoverSupplierCatalog>>;
  let accountKeys: SupplierAccountKeys | undefined;
  let scanFailure: Pick<SupplierRecord, "scanErrorCode" | "scanRetryable"> = {};
  let publicLoginFailure: SupplierLoginError | undefined;
  try {
    let session: Awaited<ReturnType<typeof openSupplierSiteSession>>;
    try { session = await openSupplierSiteSession(supplier); }
    catch (error) {
      if (!canReadPublicCatalogAfterLoginFailure(error, supplier.siteUrl, supplier.apiUrl)) throw error;
      publicLoginFailure = error;
      scanFailure = { scanErrorCode: error.code, scanRetryable: error.retryable };
    }
    result = await discoverSupplierCatalog(
      {
        siteUrl: supplier.siteUrl,
        apiUrl: supplier.apiUrl,
        kind: session?.kind ?? supplier.kind,
        ...(isJiasuApiUrl(supplier.apiUrl) && isJiasuApiUrl(supplier.siteUrl) ? { refreshId: scanId } : {}),
        ...(session || publicLoginFailure ? {} : { token }),
      },
      session?.fetch,
    );
    if (publicLoginFailure) {
      if (publicLoginFailure.code === "network" && ["failed", "unauthorized"].includes(result.status)) throw publicLoginFailure;
      // Keep the public read's failure separate from account authentication.
      // In particular an oversized/unreachable public feed is not HTTP401.
      if (result.status === "failed") scanFailure = { scanErrorCode: "network", scanRetryable: true };
      // Public membership cannot prove account-only groups or Keys disappeared.
      // Keep its useful current rows, but never report an authenticated sync.
      result = { ...result, complete: false,
        error: `${publicLoginFailure.message}；${["failed", "unauthorized"].includes(result.status)
          ? "公开目录本次读取失败" : "已读取公开目录"}，账户专属分组与已有 API 密钥尚未同步${result.error ? `；${result.error}` : ""}` };
      accountKeys = { keys: [], skipped: 0, complete: false, checkedAt: result.checkedAt,
        error: "站点登录失败，仅更新公开目录；已有 API 密钥和账户专属分组已保留。" };
    }
    // A list of selectable groups does not prove their model lists are complete.
    // Both full and catalog-only scans must protect the prior directory before
    // account import or any synthetic Key-owned group is merged into it.
    const emptyDirectory = result.status === "empty" &&
      supplier.catalog.groups.some(group => group.source !== "manual" && group.status !== "missing" && group.models.length);
    if (result.modelListsComplete === false || emptyDirectory) result = { ...result, complete: false,
      error: result.error ?? (emptyDirectory ? "本次官网目录为空，保留上次型号，请稍后刷新"
        : "部分分组的型号列表未完整读取，保留历史目录，请稍后刷新") };
    const missingLegacyGroup = options.catalogOnly && session?.kind === "sub2api" &&
      !["failed", "unauthorized"].includes(result.status) && initialConnections.some(connection =>
        connection.encryptedSecret && connection.config.usage !== "disabled" &&
        /^\d+$/u.test(String(connection.config.accountKeyId ?? "")) && !connection.config.accountKeyGroupId &&
        !result.groups.some(group => group.details?.stale !== true &&
          group.id === (connection.config.accountKeyGroup ?? connection.config.modelGroup)));
    // Recover only the identity of already saved Keys after a group rename.
    // The preserve-only import below cannot fill/create credentials or submit verification.
    if (session && (!options.catalogOnly || missingLegacyGroup)) {
      try {
        accountKeys = await readSupplierAccountKeys(
          { siteUrl: supplier.siteUrl, kind: session.kind }, session.fetch,
        );
      } catch {
        accountKeys = { keys: [], skipped: 0, complete: false, checkedAt: result.checkedAt,
          error: "已有 API 密钥暂不可读取；原有配置已保留。" };
      }
      // Public directories do not necessarily include account-owned groups.
      // An incomplete account read cannot prove those groups disappeared.
      if (!accountKeys.complete) result = { ...result, complete: false,
        error: result.error ?? "目录已读取；已有 API 密钥未完整同步，保留历史分组，请稍后重试" };
    }
  } catch (error) {
    const failure = publicLoginFailure?.code === "network" ? publicLoginFailure : error;
    scanFailure = failure instanceof SupplierLoginError
      ? { scanErrorCode: failure.code, scanRetryable: failure.retryable }
      : { scanErrorCode: "network", scanRetryable: true };
    result = {
      groups: [],
      kind: supplier.kind,
      checkedAt: new Date().toISOString(),
      status:
        failure instanceof SupplierLoginError &&
          ["invalid_credentials", "invalid_token", "permission_denied", "user_id_required", "verification_required"].includes(failure.code)
          ? "unauthorized"
          : "failed",
      error:
        failure instanceof SupplierLoginError
          ? failure.message
          : "站点目录或密钥读取失败，请检查网络并稍后重试；原有配置已保留",
    };
    if (!options.catalogOnly && supplier.state?.siteLogin) accountKeys = {
      keys: [], skipped: 0, complete: false, checkedAt: result.checkedAt,
      error: "登录未完成，无法同步已有 API 密钥；原有配置已保留。",
    };
  }
  result.groups = preserveKnownAccountGroupNames(supplier.catalog.groups, result.groups);
  const publicOnlyFromRejectedCredentials = publicLoginFailure?.code === "invalid_credentials" || publicLoginFailure?.code === "invalid_token";
  const isCurrent = async () => {
    const now = await getSupplierRecord(id);
    return (
      now?.state?.scanId === scanId &&
      now.state.sourceId === supplier.state!.sourceId &&
      now.state.revision === supplier.state!.revision
    );
  };
  if (!(await isCurrent())) return (await getSupplierRecord(id))!;
  if (options.catalogOnly && !["failed", "unauthorized"].includes(result.status)) {
    // A public directory does not prove that an existing account Key's group
    // disappeared. Preserve that exact current-source group as historical
    // evidence without reading/importing Keys or granting new model access.
    const known = new Set(result.groups.map(group => group.id));
    for (const connection of initialConnections) {
      if (!connection.encryptedSecret || connection.config.usage === "disabled") continue;
      const groupId = connection.config.accountKeyGroup ?? connection.config.modelGroup;
      if (typeof groupId !== "string" || !groupId || known.has(groupId)) continue;
      if (connection.config.accountKeyGroupId !== undefined && result.groups.some(group => group.details?.stale !== true && !isPublicSupplierGroupPlaceholder(group) &&
          group.supplierGroupId === String(connection.config.accountKeyGroupId))) continue;
      const previous = supplier.catalog.groups.find(group => group.id === groupId);
      if (previous?.source === "manual") continue;
      result.groups.push({ id: groupId, label: previous?.label ?? groupId, source: "catalog",
        ...(previous?.supplierGroupId !== undefined ? { supplierGroupId: previous.supplierGroupId } : {}),
        models: (previous?.models ?? []).map(model => ({ ...model, protocol: model.protocol === "rest" ? "unknown" : model.protocol, metadata: { ...model.metadata,
          supplierCatalogModelStale: true, supplierCatalogPriceCheckedAt: model.metadata?.supplierCatalogPriceCheckedAt ?? supplier.scanLastSuccessAt ?? supplier.scannedAt ?? "" } })),
        details: { ...previous?.details, source: "key-groups", stale: true } });
      known.add(groupId);
    }
  }
  if (accountKeys) {
    const current = await context(id, supplier.state!.revision);
    const failed = result.status === "failed" || result.status === "unauthorized";
    const catalog = failed ? current.supplier.catalog : mergeSupplierCatalog(
      current.supplier.catalog, { groups: result.groups }, true, result.complete !== false, current.supplier,
    );
    const plan = planSupplierAccountImport(
      { ...current.supplier, catalog }, current.connections, accountKeys,
      secret => encryptSecret(secret, requireServerMasterKey()), initialConnections, {
        ...options, preserveOnly: options.catalogOnly, previousCatalog: current.supplier.catalog,
        matchesKey: (connection, apiKey) => {
          try { return Boolean(connection.encryptedSecret) && decryptSecret(connection.encryptedSecret!, requireServerMasterKey()) === apiKey; }
          catch { return false; }
        },
      },
    );
    // Account-owned groups may not be published in the public model plaza.
    const known = new Set(result.groups.map(group => group.id));
    for (const group of plan.catalog.groups) {
      if (!known.has(group.id) && result.kind === "langframe" && group.id.startsWith("langframe-key:") && group.status !== "missing") {
        result.groups.push({ ...group, source: "catalog", models: group.models.map(model => ({ ...model,
          protocol: model.protocol === "rest" ? "unknown" : model.protocol })) });
        continue;
      }
      if (!known.has(group.id) && accountKeys.keys.some(key => key.group === group.id))
        result.groups.push({ ...group, source: "catalog", models: [],
          details: { source: "key-groups", ...group.details, stale: true } });
    }
    try {
      supplier = await commit(current, {
        ...current.supplier, catalog: plan.catalog,
        state: { ...current.supplier.state!, keySync: plan.summary },
      }, publicOnlyFromRejectedCredentials ? [] : plan.connections);
    } catch (error) {
      if (error instanceof SupplierConflictError) return (await getSupplierRecord(id))!;
      throw error;
    }
    initialConnections = currentConnections(supplier,
      (await repository.listConnections()).filter(connection => supplierOwnsStoredConnection(supplier, connection)));
    // Preserve newly imported group identities during the same refresh.
    mediaInitialConnections.push(...initialConnections.filter(connection =>
      !current.connections.some(existing => existing.id === connection.id)));
  }
  let connectionFailure = false;
  if (!publicOnlyFromRejectedCredentials && !["failed", "unauthorized"].includes(result.status)) {
    const current = await context(id, supplier.state!.revision);
    const reconciled = reconcileSupplierGroupNames(current.supplier, current.connections, result.groups, mediaInitialConnections);
    const renamed = reconciled.filter((connection, index) => connection !== current.connections[index]);
    if (renamed.length) {
      try { supplier = await commit(current, current.supplier, renamed); }
      catch (error) {
        if (error instanceof SupplierConflictError) return (await getSupplierRecord(id))!;
        throw error;
      }
      initialConnections = currentConnections(supplier, (await repository.listConnections()).filter(connection => supplierOwnsStoredConnection(supplier, connection)));
    }
  }
  for (const connection of options.catalogOnly ? [] : initialConnections) {
    if (
      !connection.encryptedSecret ||
      !(await isCurrent()) ||
      JSON.stringify(await repository.getConnection(connection.id)) !==
        JSON.stringify(connection)
    )
      continue;
    try {
      const { readProviderModelInventory } = await import("./provider-model-inventory");
      const response = await readProviderModelInventory(
        new Request(
          `http://localhost/api/providers/${encodeURIComponent(connection.id)}/models?refresh=1`,
        ),
        { params: Promise.resolve({ id: connection.id }), supplierRefreshId: scanId,
          ...(isJiasuApiUrl(supplier.apiUrl) && isJiasuApiUrl(supplier.siteUrl) ? { jiasuApiExampleContext: {
            supplierId: supplier.id, sourceId: supplier.state!.sourceId, refreshId: scanId, catalog: result,
          } } : {}) },
      );
      if (
        !response.ok || response.headers.get("X-Model-Scan-Complete") === "false" ||
        ["stale", "failed", "unauthorized"].includes(response.headers.get("X-Model-Scan-Status") ?? "")
      )
        connectionFailure = true;
    } catch {
      connectionFailure = true;
    }
  }
  if (!(await isCurrent())) return (await getSupplierRecord(id))!;
  const latest = await context(id, supplier.state!.revision);
  const failed = result.status === "failed" || result.status === "unauthorized";
  const next: SupplierRecord = {
    ...latest.supplier,
    catalog: failed
      ? latest.supplier.catalog
      : mergeSupplierCatalog(
          latest.supplier.catalog,
          { groups: result.groups },
          true,
          result.complete !== false,
          latest.supplier,
        ),
    scanStatus: result.status,
    scanComplete: !failed && result.complete !== false,
    scannedAt: result.checkedAt,
    scanLastSuccessAt: failed || result.complete === false
      ? latest.supplier.scanLastSuccessAt ??
        (latest.supplier.scanComplete !== false && ["live", "empty"].includes(latest.supplier.scanStatus) ? latest.supplier.scannedAt : undefined)
      : result.checkedAt,
    scanErrorCode: failed || publicLoginFailure
      ? scanFailure.scanErrorCode ?? (result.status === "unauthorized" ? "invalid_credentials" : "directory_unavailable")
      : undefined,
    scanRetryable: failed || publicLoginFailure ? scanFailure.scanRetryable ?? result.status !== "unauthorized" : undefined,
    scanError: failed
      ? `${latest.supplier.catalog.groups.length ? "历史缓存，本次刷新失败：" : "当前地址扫描失败："}${result.error ?? "目录不可用"}`
      : result.error || (connectionFailure
        ? "目录已更新；部分分组 Key 刷新失败，请查看分组状态"
        : undefined),
  };
  // Missing entries stay solely in the collapsed history, never the current count.
  try {
    return await commit(latest, next, []);
  } catch (error) {
    if (error instanceof SupplierConflictError)
      return (await getSupplierRecord(id))!;
    throw error;
  }
}

export async function supplierImpact(id: string) {
  const ctx = await context(id);
  const ids = new Set(ctx.connections.map((c) => c.id));
  const [canvases, runs] = await Promise.all([
    repository.listCanvases(),
    repository.listRuns(),
  ]);
  const groups = new Set(
    ctx.connections.map(
      (c) =>
        `${c.config.supplierSourceId}:${c.config.modelGroup || "默认群组"}`,
    ),
  );
  for (const g of ctx.supplier.catalog.groups)
    groups.add(`${ctx.supplier.state!.sourceId}:${g.id}`);
  for (const h of ctx.supplier.state!.history)
    for (const g of h.catalog.groups) groups.add(`${h.id}:${g.id}`);
  return {
    revision: ctx.expectedRevision,
    groups: groups.size,
    keys: ctx.connections.filter((c) => c.encryptedSecret).length,
    canvasReferences: canvases.reduce(
      (n, c) =>
        n +
        (Array.isArray(c.graph.nodes)
          ? c.graph.nodes.filter((node) => referencesConnections(node, ids))
              .length
          : 0),
      0,
    ),
    unfinishedRuns: runs.filter(
      (r) =>
        ["queued", "running", "needs_attention"].includes(r.status) &&
        runUsesConnections(r, ids),
    ).length,
  };
}
export async function deleteSupplierRecord(
  id: string,
  expectedRevision: number,
) {
  const ctx = await context(id, expectedRevision);
  const s = ctx.supplier;
  return commit(
    ctx,
    {
      ...s,
      name: "已删除供应商",
      siteUrl: "",
      apiUrl: "",
      catalog: { groups: [] },
      scanStatus: "unscanned",
      scanComplete: false,
      scannedAt: undefined,
      scanError: undefined,
      scanLastSuccessAt: undefined,
      scanErrorCode: undefined,
      scanRetryable: undefined,
      state: {
        ...s.state!,
        visibility: "deleted",
        sourceId: randomUUID(),
        fingerprint: "",
        history: [],
        scanId: undefined,
        siteLogin: undefined,
        keySync: undefined,
      },
    },
    [],
    ctx.connections.map((c) => c.id),
  );
}
export async function deleteManualSupplierGroup(
  id: string,
  groupId: string,
  expectedRevision: number,
) {
  const ctx = await context(id, expectedRevision);
  const supplier = ctx.supplier;
  const group = supplier.catalog.groups.find((item) => item.id === groupId);
  const members = currentConnections(supplier, ctx.connections).filter(
    (connection) =>
      String(connection.config.modelGroup || "默认群组") === groupId,
  );
  const manual =
    !isScannedSupplierGroup(group) && Boolean(group || members.length);
  if (!manual) throw new SupplierServiceError("只能删除手动添加的分组", 400);
  const deleted = new Set(members.map((connection) => connection.id));
  return commit(
    ctx,
    {
      ...supplier,
      catalog: {
        groups: supplier.catalog.groups.filter((item) => item.id !== groupId),
      },
      state: { ...supplier.state!, scanId: undefined },
    },
    ctx.connections.filter((connection) => !deleted.has(connection.id)),
    [...deleted],
  );
}
export async function restoreSupplierHistory(
  id: string,
  sourceId: string,
  expectedRevision: number,
) {
  const ctx = await context(id, expectedRevision);
  const s = ctx.supplier;
  const h = s.state!.history.find((h) => h.id === sourceId);
  if (!h) throw new SupplierServiceError("历史配置不存在", 404);
  const next = {
    ...s,
    siteUrl: h.siteUrl,
    apiUrl: h.apiUrl,
    kind: h.kind,
    catalog: h.catalog,
    scanStatus: "unscanned" as const,
    scanComplete: false,
    scannedAt: undefined,
    scanError: undefined,
    scanLastSuccessAt: undefined,
    scanErrorCode: undefined,
    scanRetryable: undefined,
    state: {
      ...s.state!,
      sourceId: h.id,
      siteLogin: undefined,
      keySync: undefined,
      fingerprint: fingerprint(h),
      scanId: undefined,
      history: [
        ...s.state!.history.filter((h) => h.id !== sourceId),
        archive(s, ctx.connections, "restored"),
      ],
    },
  };
  const connections = ctx.connections.map((c) => ({
    ...c,
    config: {
      ...c.config,
      supplierArchived: !h.connectionIds.includes(c.id),
      ...(h.connectionIds.includes(c.id) ? { supplierSourceId: h.id } : {}),
    },
  }));
  return commit(ctx, next, connections);
}
