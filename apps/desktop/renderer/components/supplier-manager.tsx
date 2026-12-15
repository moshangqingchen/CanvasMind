"use client";
import { cleanModelDisplayName } from "../lib/model-display";

import { modelPickerInventoryFact, modelPickerPriceData } from "../lib/model-picker-data";
import { SupplierVerificationPanel } from "./supplier-verification-panel";
import { useSupplierVerificationRevision } from "../lib/use-supplier-verification-revision";
import { useSettingsDraft, useSettingsLeaveGuard } from "./settings-draft-guard";
import { focusSettingsTab } from "./settings-tabs";
import { descriptorKinds, groupNameMatches, manualCatalogViews, matchesModelText, retainedKeyModels, supplierGroupMatchesQuery, supplierGroupRows, supplierModelDisplayKinds, type ModelKind, type SupplierGroupRow } from "../lib/supplier-model-browser";
import { modelInventoryLastSuccessAt, modelInventoryScanStatus } from "../lib/model-inventory-status";
import { inventoryReadSummary } from "../lib/model-inventory-counts";
import { modelInventoryStatusLabel } from "../lib/model-inventory-status-label";
import { SupplierBillingSummary } from "./supplier-billing-summary";
import { SupplierReadOnlyCheckPanel } from "./supplier-readonly-check-panel";
import { DeferredPanelContent } from "./deferred-panel-content";
import { VirtualList } from "./virtual-list";
import { refreshAllSupplierAccounts, seedSupplierBilling } from "../lib/client-supplier-billing";
import { SupplierBalance } from "./supplier-balance";
import { groupTk1688Models, tk1688ModelFamily, tk1688RouteLabel, tk1688RouteSummary, type Tk1688DisplayModel } from "../lib/tk1688-model-display";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { supplierIdentityPresentation } from "../lib/supplier-identity-presentation";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe2,
  MoreHorizontal,
  Layers3,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { PROVIDER_SUPPLIER_PROFILES } from "@super-canvas/providers/suppliers";
import { supplierGroupResolutionLabel } from "@super-canvas/providers/supplier-group-details";
import type { ModelDescriptor } from "@super-canvas/providers";
import { currentModelCatalog } from "@super-canvas/providers/model-product-scope";
import { classifyModelProductScope, catalogModelVisible, connectionModelScopeIdentity, type ModelProductScopeFacts } from "../lib/model-product-scope";
import { normalizeTk1688CnyModel } from "@super-canvas/providers/tk1688-catalog";
import {
  fetchConnections,
  invalidateConnections,
  invalidateModelCache,
  saveConnection,
  saveReferenceImageHosting,
  testConnectionDetails,
  type ProviderConnectionView,
} from "../lib/client-api";
import {
  providerConnectionGroup,
  providerConnectionSupplierKey,
  providerConnectionUsage,
  type ProviderConnectionUsage,
} from "../lib/provider-connection-options";
import {
  cleanSupplierAddress,
  createSupplier,
  deleteSupplier,
  deleteManualSupplierGroup,
  fetchSupplierImpact,
  restoreSupplierSource,
  fetchSuppliers,
  manualModelCapabilities,
  manualModelProtocols,
  readSupplierModels,
  scanSupplier,
  supplierOwnsConnection,
  updateSupplier,
  type ManualSupplierModel,
  type SupplierCatalogGroup,
  type SupplierCatalogModel,
  type SupplierKind,
  type SupplierInput,
  type SupplierModelProtocol,
  type SupplierRecord,
  type SupplierSiteAuthMode,
  type SupplierSiteLoginInput,
} from "../lib/client-suppliers";
import { supplierConnectionDraft } from "../lib/supplier-connection-draft";
import { newSupplierAccountDraft, supplierAccountLabel, supplierAccountMatches, supplierAccountRows, type SupplierAccountFilter } from "../lib/supplier-account-browser";
import "./supplier-manager.css";
import { inventoryModels } from "../lib/model-availability";
import { buildSupplierRefreshResult, recordSupplierRefreshResult, refreshAllSuppliers, refreshSupplier, supplierRefreshStatus, subscribeSupplierRefresh, type SupplierRefreshProgress, type SupplierRefreshResult } from "../lib/refresh-suppliers";
import { SupplierRefreshDetails, SupplierRefreshIndicator } from "./supplier-refresh-details";
import { supplierModelChangeCounts } from "../lib/supplier-refresh-report";
import { supplierCatalogDisplayPrice, supplierModelDirectoryDiff } from "../lib/supplier-model-directory-diff";
import { settingsSupplierTarget } from "../lib/settings-target";
import { CatalogCheckSettings } from "./catalog-check-settings";
import { ModelPriceEvidence } from "./model-price-evidence";
import { ModelPriceTable } from "./model-price-table";
import { ModelPriceCompact } from "./model-price-compact";
import { DirectoryComparisonStats, InformationGrid, type InformationItem } from "./information-layout";
import { catalogPriceDescriptor } from "../lib/supplier-catalog-price-merge";


const DEFAULT_API_URLS: Record<string, string> = {
  cangyuan: "https://ai.cangyuansuanli.cn",
  cyberafei: "https://api.3365api.cn",
  frimodel: "https://api.frimodel.com/v1",
  chentu: "https://tu.988236.xyz/v1",
  miaowu: "https://api.miaowuai.store",
  mikoto: "https://api.mikoto.vip",
  weai: "https://asian-acc.we-token.cc/v1",
  openai: "https://api.openai.com/v1",
};
const KIND_LABELS: Record<SupplierKind, string> = {
  auto: "自动识别",
  newapi: "NewAPI / OneAPI",
  sub2api: "Sub2API",
  langframe: "狼帧",
  "openai-compatible": "OpenAI 兼容",
};
const PROTOCOL_LABELS: Record<SupplierModelProtocol, string> = {
  "openai-images": "OpenAI Images",
  "openai-videos": "OpenAI Videos",
  "chat-completions": "Chat Completions",
  responses: "Responses",
  gemini: "Gemini 原生",
  rest: "已有 REST 连接器协议",
  "google-generate-content": "Gemini GenerateContent",
  "xai-responses": "xAI Responses",
  "generic-openai-compatible": "OpenAI 兼容协议",
  unknown: "未识别",
};
const CAPABILITY_LABELS = {
  image: "图片",
  video: "视频",
  music: "音乐",
  chat: "对话",
  other: "其他",
};

interface SupplierEntry {
  id: string;
  supplierKey: string;
  name: string;
  siteUrl: string;
  apiUrl: string;
  builtIn: boolean;
  record?: SupplierRecord;
}

const isLangframeKeyUsage = (group: Pick<SupplierCatalogGroup, "id">) => group.id.startsWith("langframe-key:");
const langframeKeyUsageName = (group: Pick<SupplierCatalogGroup, "id" | "label">) => group.label.trim() && group.label !== group.id
  ? group.label : "Key · 图片与视频";

/** The site's categories and the app's Key scopes are separate counts. */
export function supplierDirectoryOverview(kind: SupplierKind | undefined, groups: readonly SupplierCatalogGroup[], catalogGroups?: readonly SupplierCatalogGroup[]) {
  const current = groups.filter(group => group.status !== "missing");
  const visibleCatalog = catalogGroups?.filter(group => group.status !== "missing" && group.details?.stale !== true)
    .map(group => ({ ...group, models: group.models.filter(model => !model.metadata?.supplierCatalogModelStale) }));
  if (kind !== "langframe") return { groupCount: current.length,
    modelCount: visibleCatalog?.reduce((total, group) => total + group.models.length, 0),
    groupLabel: "当前分组", groupNote: "保留站点目录与手动分组", modelLabel: "目录型号", modelNote: "按已保存的分组记录统计",
    listDescription: "平台实际扫描返回的分组。", keyUsageCount: 0 };
  const official = (visibleCatalog ?? []).filter(group => group.source === "catalog" && !isLangframeKeyUsage(group));
  const keyUsageCount = groups.filter(group => group.status !== "missing" && isLangframeKeyUsage(group)).length;
  const manualCount = groups.filter(group => group.status !== "missing" && group.source === "manual" && !isLangframeKeyUsage(group)).length;
  const historyCount = groups.filter(group => group.status === "missing").length;
  const parts = [`${official.length} 个官网分组`, `${keyUsageCount} 个应用 Key 用途`, ...(manualCount ? [`${manualCount} 个手动分组`] : [])];
  return { groupCount: official.length, modelCount: catalogGroups === undefined ? undefined : new Set(official.flatMap(group => group.models.map(model => model.id))).size,
    groupLabel: "官网分组", groupNote: "仅统计官网当前目录分组", modelLabel: "不同调用型号", modelNote: "按官网完整调用名称去重，Key 用途不重复计数",
    listDescription: `${parts.join(" + ")}${historyCount ? `；另保留 ${historyCount} 个历史分组` : ""}。应用 Key 用途展示图片与视频的可用范围。`, keyUsageCount };
}

/** Keep internal scope IDs in state, while the user's Key label names the row. */
export function SupplierGroupName({ group, langframe = false, active, onSelect }: {
  group: Pick<SupplierCatalogGroup, "id" | "label">; langframe?: boolean; active: boolean; onSelect: () => void;
}) {
  const keyUsage = langframe && isLangframeKeyUsage(group), displayName = keyUsage ? langframeKeyUsageName(group) : group.id;
  return <><h4 aria-label={displayName}><button aria-label={displayName} title={displayName} type="button" className="sm-group-select" aria-expanded={active} onClick={onSelect}>
    {active ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}<span>{displayName}</span>
  </button></h4>{!keyUsage && group.label !== group.id && <span title={group.label}>{group.label}</span>}</>;
}

function SupplierIdentity({ name, large = false }: { name: string; large?: boolean }) {
  const identity = supplierIdentityPresentation(name);
  return <span className={`sm-supplier-avatar${large ? " sm-supplier-avatar-large" : ""}`} aria-hidden="true"
    style={{ "--sm-identity-from": identity.from, "--sm-identity-to": identity.to, "--sm-identity-ink": identity.ink } as CSSProperties}>
    {identity.initial}
  </span>;
}

function supplierAddress(value: string) {
  if (!/^https?:\/\//iu.test(value)) return "";
  try { return cleanSupplierAddress(value); } catch { return ""; }
}

function SupplierAddresses({ entry }: { entry: SupplierEntry }) {
  const site = supplierAddress(entry.siteUrl), api = supplierAddress(entry.apiUrl);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2200);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function copyApi() {
    try { await navigator.clipboard.writeText(api); setFeedback("已复制"); }
    catch { setFeedback("请选中地址复制"); }
  }
  if (!site && !api) return null;
  return <div className="sm-addresses" role="group" aria-label="供应商地址">
    <div><Globe2 size={14} aria-hidden="true" /><span>官网</span>
      {site ? <a href={site} target="_blank" rel="noopener noreferrer" title={site} aria-label={`打开 ${entry.name} 官网`}>
        <span>{site}</span><ExternalLink size={12} aria-hidden="true" /></a> : "—"}
    </div>
    <div><Server size={14} aria-hidden="true" /><span>API</span>
      <code title={api}>{api || "—"}</code>
      {api && <button type="button" aria-label="复制 API 地址" title="复制 API 地址" onClick={() => void copyApi()}>
        {feedback ? <span aria-live="polite">{feedback}</span> : <Copy size={13} aria-hidden="true" />}
      </button>}
    </div>
  </div>;
}

function SupplierChanges({ result, onView }: { result?: SupplierRefreshResult; onView: () => void }) {
  const { catalog, keys } = supplierModelChangeCounts(result);
  const label = (counts: typeof catalog) => [
    counts.added && `新增 ${counts.added}`, counts.missing && `未再返回 ${counts.missing}`, counts.first && `首次发现 ${counts.first}`,
  ].filter(Boolean).join(" · ");
  const site = label(catalog), key = label(keys);
  if (!site && !key) return null;
  return <button type="button" className="sm-change-summary" aria-haspopup="dialog" onClick={onView}>
    {site && <span><b>官网</b>{site}</span>}{key && <span><b>Key</b>{key}</span>}
    <span>查看型号变化<ChevronRight size={13} aria-hidden="true" /></span>
  </button>;
}

function catalogStatus(record?: SupplierRecord): string {
  if (!record || record.scanStatus === "unscanned") return "等待扫描";
  if (record.scanStatus === "live") return "目录已更新";
  if (record.scanStatus === "empty") return "未发现公开目录";
  if (record.scanErrorCode === "rate_limited") return "站点限流，稍后重试";
  if (record.scanErrorCode === "verification_required") return "站点需要验证";
  if (record.scanErrorCode === "unsupported_platform") return "平台类型：—";
  if (record.scanStatus === "unauthorized") return "站点认证失败";
  return "扫描未完成";
}

function supplierScanHint(record: SupplierRecord): string {
  switch (record.scanErrorCode) {
    case "rate_limited": return "站点正在限流，请稍后重试，无需重新填写账号。";
    case "verification_required": return "请前往站点完成验证，再回来扫描。";
    case "unsupported_platform": return "请在连接配置中确认平台类型与地址。";
    case "invalid_token": return "访问令牌无效、已过期或已撤销，请在站点获取新令牌，再到连接配置中更新。";
    case "permission_denied": return "访问令牌权限不足，请在站点检查后台账号信息的读取权限后重试。";
    case "user_id_required": return "该站点需要用户 ID，请在连接配置中填写后台账号对应的用户 ID；已保存令牌可留空保留。";
    case "invalid_credentials": return record.siteLogin?.authMode === "access-token"
      ? "请检查站点访问令牌与用户 ID；分组 API Key 单独配置。"
      : "请检查站点账号与密码；分组 API Key 单独配置。";
    default: return "已保留上次配置，可在连接配置中查看并重试。";
  }
}

function errorMessage(error: unknown, secret?: string): string {
  const message =
    error instanceof Error ? error.message : "操作未完成，请稍后重试。";
  return secret?.trim() ? message.split(secret.trim()).join("[Key]") : message;
}

function savedModels(connection?: ProviderConnectionView): ModelDescriptor[] {
  const value = connection?.config.modelCatalogModels ? currentModelCatalog(connection.config) : undefined;
  if (Array.isArray(value))
    return value.filter((item): item is ModelDescriptor =>
      Boolean(
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        Array.isArray(item.operations),
      ),
    ).map(normalizeTk1688CnyModel);
  const ids = connection?.config.scannedModelIds;
  return Array.isArray(ids)
    ? ids
        .filter((id): id is string => typeof id === "string")
        .map((id) => ({ id, name: id, operations: [] }))
    : [];
}

function inventoryFactValue(value: unknown): string {
  return typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value) ? String(value) : "—";
}

type SupplierBrowserRow = ReturnType<typeof supplierAccountRows<SupplierEntry>>[number];

// Filtering is local to the list. Reuse the row elements while typing so
// neither credential state nor the open model editors need to render.
function SupplierBrowser({
  entries, connections, supplierListRef, selected, adding, canAdd, showHidden, hiddenCount,
  menuEntryId, onSelect, onAdd, onToggleHidden, openMenu, renderRow,
}: {
  entries: SupplierEntry[];
  connections: ProviderConnectionView[];
  supplierListRef: RefObject<HTMLDivElement | null>;
  selected?: SupplierEntry;
  adding: boolean;
  canAdd: boolean;
  showHidden: boolean;
  hiddenCount: number;
  menuEntryId?: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onToggleHidden: () => void;
  openMenu: (entry: SupplierEntry, x: number, y: number) => void;
  renderRow: (row: SupplierBrowserRow) => ReactNode;
}) {
  const { requestLeave } = useSettingsLeaveGuard();
  const [query, setQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState<SupplierAccountFilter>("all");
  const accountRows = useMemo(() => supplierAccountRows(entries, connections), [entries, connections]);
  const rows = useMemo(() => accountRows.map(row => ({ ...row, view: renderRow(row) })), [accountRows, renderRow]);
  const visibleRows = rows.filter(row => supplierAccountMatches(row, query, accountFilter));
  const accountCounts = useMemo(() => ({
    all: accountRows.length,
    saved: accountRows.filter(row => row.saved).length,
    unconfigured: accountRows.filter(row => row.unconfigured).length,
    attention: accountRows.filter(row => row.needsAttention).length,
  }), [accountRows]);
  return <>
    <button
      type="button"
      className="sm-button sm-primary sm-add-supplier"
      onClick={() => {
        if (canAdd) requestLeave(() => { onAdd(); setQuery(""); });
      }}
    >
      <Plus size={16} /> 添加供应商
    </button>
    <label className="sm-search">
      <Search size={15} />
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape" && query && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }
        }}
        placeholder="名称、账号、地址或连接"
        aria-label="搜索供应商"
      />
      {query && <button type="button" className="sm-search-clear" aria-label="清除供应商搜索" onClick={() => setQuery("")}><X size={13} /></button>}
    </label>
    <div className="sm-supplier-filter">
      <select aria-label="筛选供应商账号" value={accountFilter} onChange={event => setAccountFilter(event.target.value as SupplierAccountFilter)}>
        <option value="all">全部（{accountCounts.all}）</option>
        <option value="saved">已保存（{accountCounts.saved}）</option>
        <option value="unconfigured">待配置 Key（{accountCounts.unconfigured}）</option>
        <option value="attention">需处理（{accountCounts.attention}）</option>
      </select>
      <span aria-live="polite">{visibleRows.length} / {entries.length}</span>
    </div>
    <div className="sm-supplier-list" ref={supplierListRef}>
      {visibleRows.map(row => row.view)}
      {!visibleRows.length && (
        <div className="sm-muted sm-list-empty" role="status"><p>没有符合条件的供应商</p>
          {(query || accountFilter !== "all") && <button type="button" className="sm-button" onClick={() => { setQuery(""); setAccountFilter("all"); }}>清除筛选</button>}
        </div>
      )}
    </div>
    <div className="sm-mobile-supplier"><span>供应商</span>
      <select value={adding ? "" : selected?.id ?? ""} aria-label="当前供应商" onChange={event => onSelect(event.target.value)}>
        <option value="" disabled>选择供应商</option>
        {selected && !visibleRows.some(row => row.entry.id === selected.id) && <option value={selected.id}>{selected.name} · 当前账号（筛选外）</option>}
        {visibleRows.map(({ entry, accountLabel }) => <option key={entry.id} value={entry.id}>{entry.name} · {accountLabel}</option>)}
      </select>
      {selected && !adding && <button
        type="button"
        className="sm-icon"
        aria-label={`${selected.name} 的更多操作`}
        aria-haspopup="menu"
        aria-expanded={selected.id === menuEntryId}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          openMenu(selected, rect.left, rect.bottom);
        }}
      ><MoreHorizontal size={17} /></button>}
    </div>
    <button
      className="sm-button sm-hidden-toggle"
      onClick={() => {
        requestLeave(() => {
          onToggleHidden();
          setAccountFilter("all");
          setQuery("");
        });
      }}
    >
      {showHidden
        ? "返回当前供应商"
        : `已隐藏供应商（${hiddenCount}）`}
    </button>
  </>;
}

export function SupplierManager({
  initialCangyuanGroup,
  onConnectionsChanged,
  targetSupplierId,
  startAdding = false,
  catalogReview = false,
}: {
  initialCangyuanGroup?: string | null;
  onConnectionsChanged?: (connections: ProviderConnectionView[]) => void;
  targetSupplierId?: string | null;
  startAdding?: boolean;
  catalogReview?: boolean;
}) {
  const { requestLeave, confirmDiscard } = useSettingsLeaveGuard();
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingMessage, setBillingMessage] = useState("");
  const [connections, setConnections] = useState<ProviderConnectionView[]>([]);
  const [selectedId, setSelectedId] = useState(
    targetSupplierId ?? (initialCangyuanGroup ? "template:cangyuan" : ""),
  );
  const [newAccountDraft, setNewAccountDraft] = useState<SupplierInput | undefined>();
  const [detailSession, setDetailSession] = useState(0);
  const [adding, setAdding] = useState(startAdding);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState<SupplierRefreshProgress>({ running: false, runningIds: [], total: 0, completed: 0, current: "", results: [] });
  const [preparingRefreshId, setPreparingRefreshId] = useState<string | null>(null);
  const [refreshDetailsId, setRefreshDetailsId] = useState<string | null>(null);
  const loadVersion = useRef(0);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const selectedRef = useRef<string | undefined>(undefined);
  const onConnectionsRef = useRef(onConnectionsChanged);
  useEffect(() => {
    onConnectionsRef.current = onConnectionsChanged;
  }, [onConnectionsChanged]);

  const load = useCallback(async (options: { fresh?: boolean } = {}) => {
    const version = ++loadVersion.current;
    setLoading(true);
    const results = await Promise.allSettled([
      fetchSuppliers(options),
      fetchConnections(),
    ]);
    if (version !== loadVersion.current) return;
    const messages: string[] = [];
    if (results[0].status === "fulfilled") { setSuppliers(results[0].value); seedSupplierBilling(results[0].value); }
    else messages.push(errorMessage(results[0].reason));
    if (results[1].status === "fulfilled") {
      setConnections(results[1].value);
      onConnectionsRef.current?.(results[1].value);
    } else messages.push(errorMessage(results[1].reason));
    setError(messages.join("；"));
    setLoading(false);
  }, []);

  const scheduleLoad = useCallback(() => {
    clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => { reloadTimer.current = undefined; void load(); }, 100);
  }, [load]);
  useEffect(() => {
    let previous: SupplierRefreshProgress | undefined;
    const unsubscribe = subscribeSupplierRefresh(state => {
      setRefresh(state);
      if (previous && (state.completed > previous.completed || previous.running && !state.running)) scheduleLoad();
      previous = state;
    });
    return unsubscribe;
  }, [scheduleLoad]);

  useEffect(() => {
    window.addEventListener("supplier-billing-updated", scheduleLoad);
    return () => { window.removeEventListener("supplier-billing-updated", scheduleLoad); };
  }, [scheduleLoad]);
  useEffect(() => {
    const upgraded = () => { invalidateConnections(); void load({ fresh: true }); };
    window.addEventListener("supplier-catalog-upgraded", upgraded);
    return () => { window.removeEventListener("supplier-catalog-upgraded", upgraded); };
  }, [load]);
  useEffect(() => () => { clearTimeout(reloadTimer.current); loadVersion.current += 1; }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const [showHidden, setShowHidden] = useState(false);
  const [menu, setMenu] = useState<{
    entry: SupplierEntry;
    x: number;
    y: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = menuRef.current;
    const layer = element?.parentElement;
    if (!menu || !element || !layer) return;
    // Fixed descendants can be positioned relative to the dialog's backdrop filter.
    const place = () => {
      const rect = layer.getBoundingClientRect();
      element.style.left = Math.max(8, Math.min(menu.x - rect.left, rect.width - element.offsetWidth - 8)) + "px";
      element.style.top = Math.max(8, Math.min(menu.y - rect.top, rect.height - element.offsetHeight - 8)) + "px";
    };
    place();
    element.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(layer);
    return () => observer.disconnect();
  }, [menu]);
  function openMenu(entry: SupplierEntry, x: number, y: number) {
    menuOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ entry, x, y });
  }
  function closeMenu() {
    const trigger = menuOpener.current;
    // A resize may have replaced the row buttons with the compact selector.
    const controls = menuRef.current?.closest(".sm-manager")?.querySelectorAll<HTMLElement>(
      '.sm-mobile-supplier .sm-icon, .sm-supplier-item[aria-pressed="true"]',
    );
    const candidates = [trigger, ...Array.from(controls ?? []), supplierListRef.current?.parentElement?.querySelector<HTMLInputElement>('.sm-search input')];
    candidates.find(item => item !== document.body && item?.getClientRects().length)?.focus();
    setMenu(null);
  }
  async function menuAction(
    action: "rename" | "scan" | "site" | "hide" | "delete" | "add-account",
  ) {
    if (!menu) return;
    const entry = menu.entry;
    closeMenu();
    if (action === "add-account") {
      requestLeave(() => { setNewAccountDraft(newSupplierAccountDraft(entry)); setAdding(true); });
      return;
    }
    if (action === "site") {
      const site = supplierAddress(entry.siteUrl);
      if (site) window.open(site, "_blank", "noopener,noreferrer");
      return;
    }
    if (action === "scan") {
      requestSupplierRefresh(entry);
      return;
    }
    if (entry.id === selectedRef.current && !confirmDiscard()) return;
    try {
      const record =
        entry.record ??
        (await createSupplier({
          name: entry.name,
          supplierKey: entry.supplierKey,
          siteUrl: entry.siteUrl,
          apiUrl: entry.apiUrl,
        }));
      let result: SupplierRecord | undefined;
      if (action === "rename") {
        const name = window.prompt("重命名供应商", record.name)?.trim();
        if (name)
          result = await updateSupplier(record.id, {
            name,
            expectedRevision: record.state?.revision ?? 0,
          });
      } else if (action === "hide")
        result = await updateSupplier(record.id, {
          visibility:
            record.state?.visibility === "hidden" ? "visible" : "hidden",
          expectedRevision: record.state?.revision ?? 0,
        });
      else {
        const impact = await fetchSupplierImpact(record.id);
        if (impact.unfinishedRuns)
          throw new Error(
            `供应商仍有 ${impact.unfinishedRuns} 个未完成运行，请先完成或取消。隐藏不影响运行。`,
          );
        if (
          window.confirm(
            `彻底删除“${record.name}”？\n将删除当前及历史配置中的 ${impact.groups} 个分组、${impact.keys} 个 Key。\n${impact.canvasReferences} 个画布节点引用将需要重新选择连接。\n画布节点、素材和生成历史保留，此操作不可撤销。`,
          )
        )
          result = await deleteSupplier(record.id, impact.revision);
      }
      if (result) {
        updateRecord(result, entry.id);
        if (entry.id === selectedRef.current) setDetailSession(value => value + 1);
        connections.forEach((c) => invalidateModelCache(c.id));
      }
      await load();
    } catch (error) {
      setError(errorMessage(error));
      await load();
      setError(errorMessage(error));
    }
  }
  const entries = useMemo(() => {
    const savedKeys = new Set(
      suppliers.map((supplier) => supplier.supplierKey),
    );
    const builtIns = PROVIDER_SUPPLIER_PROFILES.filter(
      (profile) => profile.key in DEFAULT_API_URLS,
    );
    const items: SupplierEntry[] = suppliers
      .filter(
        (record) =>
          record.state?.visibility !== "deleted" &&
          (showHidden
            ? record.state?.visibility === "hidden"
            : record.state?.visibility !== "hidden"),
      )
      .map((record) => ({
        ...record,
        record,
        builtIn: builtIns.some((profile) => profile.key === record.supplierKey),
      }));
    for (const profile of builtIns) {
      if (showHidden || savedKeys.has(profile.key)) continue;
      const existing = connections.find(
        (connection) =>
          providerConnectionSupplierKey(connection) === profile.key,
      );
      items.push({
        id: `template:${profile.key}`,
        supplierKey: profile.key,
        name: profile.label,
        siteUrl: profile.websiteUrl ?? "",
        apiUrl:
          typeof existing?.config.baseUrl === "string"
            ? existing.config.baseUrl
            : DEFAULT_API_URLS[profile.key]!,
        builtIn: true,
      });
      savedKeys.add(profile.key);
    }
    for (const connection of connections) {
      if (
        connection.provider === "cli" ||
        showHidden ||
        connection.config.supplierArchived === true ||
        connection.config.supplierId
      )
        continue;
      const key = providerConnectionSupplierKey(connection);
      if (savedKeys.has(key)) continue;
      savedKeys.add(key);
      const profile = PROVIDER_SUPPLIER_PROFILES.find(
        (item) => item.key === key,
      );
      items.push({
        id: `template:${key}`,
        supplierKey: key,
        name: profile?.label ?? key,
        siteUrl:
          typeof connection.config.supplierWebsiteUrl === "string"
            ? connection.config.supplierWebsiteUrl
            : (profile?.websiteUrl ?? ""),
        apiUrl:
          typeof connection.config.baseUrl === "string"
            ? connection.config.baseUrl
            : "",
        builtIn: Boolean(profile),
      });
    }
    return items;
  }, [suppliers, connections, showHidden]);

  const selected = settingsSupplierTarget(entries, selectedId, initialCangyuanGroup);
  useLayoutEffect(() => { selectedRef.current = selected?.id; }, [selected?.id]);
  const selectedConnections = useMemo(() => selected ? connections.filter(connection => supplierOwnsConnection(selected, connection)) : [], [selected, connections]);
  const selectedCredentialIdentity = useMemo(() => JSON.stringify(selectedConnections.map(connection => ({
    id: connection.id, epoch: connection.credentialEpoch ?? "", sourceId: connection.config.supplierSourceId ?? "",
    provider: connection.provider,
    scope: ["baseUrl", "modelGroup", "accountKeyGroupId", "accountKeyGroup", "protocol", "usage"].map(field => connection.config[field] ?? null),
  })).sort((left, right) => left.id.localeCompare(right.id))), [selectedConnections]);
  const supplierListRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [selected?.id, adding, newAccountDraft]);
  useEffect(() => {
    if (!targetSupplierId || loading) return;
    const row = Array.from(supplierListRef.current?.querySelectorAll<HTMLElement>("[data-supplier-id]") ?? [])
      .find(element => element.dataset.supplierId === selected?.id);
    row?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [targetSupplierId, loading, selected?.id]);

  function selectSupplier(id: string) {
    requestLeave(() => {
      setDetailSession((current) => current + 1);
      setSelectedId(id);
      setAdding(false);
    });
  }

  function updateRecord(record: SupplierRecord, originId?: string) {
    setSuppliers((current) => {
      const previous = current.find((item) => item.id === record.id);
      if ((previous?.state?.revision ?? 0) > (record.state?.revision ?? 0))
        return current;
      return [...current.filter((item) => item.id !== record.id), record];
    });
    if (!originId || selectedRef.current === originId) {
      setSelectedId(record.id);
      setAdding(false);
    }
  }

  async function updateConnections() {
    connections.forEach((c) => invalidateModelCache(c.id));
    const current = await fetchConnections();
    setConnections(current);
    onConnectionsRef.current?.(current);
  }
  async function recordScanResult(before: SupplierRecord, after: SupplierRecord, priorConnections: readonly ProviderConnectionView[]) {
    const current = await fetchConnections().catch(() => [...priorConnections]);
    current.forEach(connection => invalidateModelCache(connection.id));
    setConnections(current);
    onConnectionsRef.current?.(current);
    recordSupplierRefreshResult(buildSupplierRefreshResult(before, after, priorConnections, current));
  }

  const refreshBusy = refresh.running || preparingRefreshId !== null;
  function refreshResult(entry: SupplierEntry): SupplierRefreshResult | undefined {
    const latest = refresh.results.find(result => result.id === entry.id);
    const record = entry.record;
    const matchesSource = !latest?.sourceId || !record?.state?.sourceId || latest.sourceId === record.state.sourceId;
    const credentialsChanged = record?.scanStatus === "unscanned" && (!latest?.checkedAt || Date.parse(record.updatedAt) > Date.parse(latest.checkedAt));
    const keyChanged = Boolean(latest?.connections && connections.some(connection => {
      if (!supplierOwnsConnection(entry, connection)) return false;
      const previous = latest.connections!.find(item => item.id === connection.id);
      return !previous || connection.apiKeySet !== (previous.status !== "unconfigured") ||
        (typeof connection.config.modelScanCheckedAt === "string" && previous.checkedAt &&
          Date.parse(connection.config.modelScanCheckedAt) > Date.parse(previous.checkedAt)) ||
        (previous.checkedAt === connection.config.modelScanCheckedAt && previous.complete !== connection.config.modelScanComplete) ||
        modelInventoryScanStatus(connection.config) === "unscanned" && ["updated", "empty", "failed"].includes(previous.status);
    }));
    const newerScan = Boolean(latest?.checkedAt && (record?.scannedAt && Date.parse(record.scannedAt) > Date.parse(latest.directory?.checkedAt ?? latest.checkedAt) ||
      connections.some(connection => supplierOwnsConnection(entry, connection) && typeof connection.config.modelScanCheckedAt === "string" && Date.parse(connection.config.modelScanCheckedAt) > Date.parse(latest.checkedAt!))));
    return latest && matchesSource && !newerScan && !credentialsChanged && !keyChanged ? latest : record ? supplierRefreshStatus(record, connections) : undefined;
  }
  async function startSupplierRefresh(entry: SupplierEntry) {
    if (refreshBusy) return;
    setPreparingRefreshId(entry.id);
    try {
      const record = entry.record ?? await createSupplier({
        name: entry.name, supplierKey: entry.supplierKey, siteUrl: entry.siteUrl, apiUrl: entry.apiUrl,
      });
      if (!entry.record) {
        updateRecord(record, entry.id);
        if (refreshDetailsId === entry.id) setRefreshDetailsId(record.id);
      }
      await refreshSupplier(record.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPreparingRefreshId(null);
    }
  }
  function requestSupplierRefresh(entry: SupplierEntry) {
    if (entry.id === selectedRef.current) requestLeave(() => void startSupplierRefresh(entry));
    else void startSupplierRefresh(entry);
  }
  const refreshDetailsEntry = entries.find(entry => entry.id === refreshDetailsId);
  const refreshDetailsResult = refreshDetailsEntry ? refreshResult(refreshDetailsEntry) : refresh.results.find(result => result.id === refreshDetailsId);
  const supplierRefreshResults = refresh.results.filter(result => !["empty", "batch"].includes(result.id));

  return (
    <div className="sm-manager" id="sm-suppliers-panel" role="tabpanel" aria-labelledby="sm-suppliers-tab">
      <aside className="sm-sidebar" aria-label="供应商列表">
        <div className="sm-sidebar-heading">
          <div>
            <span className="sm-kicker">已保存与内置连接</span>
            <h3>模型供应商</h3>
          </div>
          <button
            className="sm-icon"
            type="button"
            title="重新读取已保存配置"
            aria-label="重新读取已保存配置"
            onClick={() => requestLeave(() => void load())}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? "sm-spin" : ""} />
          </button>
        </div>
        <div className="sm-batch-actions" role="group" aria-label="批量刷新所有供应商">
          <button
            type="button"
            className="sm-button sm-refresh-all"
            aria-label={refresh.running ? `正在刷新 ${refresh.completed}/${refresh.total}` : "刷新全部供应商"}
            onClick={() => requestLeave(() => void refreshAllSuppliers())}
            disabled={refreshBusy || loading}
            title="读取并保存已配置供应商的最新分组和各 Key 模型目录"
          >
            <RefreshCw size={16} className={refresh.running ? "sm-spin" : ""} />
            {refresh.running ? `${refresh.completed}/${refresh.total}` : "全部目录"}
          </button>
          <button type="button" className="sm-button sm-refresh-all" title="刷新全部余额与消耗"
            aria-label={billingBusy ? "正在读取账务…" : "刷新全部余额与消耗"}
            disabled={billingBusy || (loading && suppliers.length === 0)}
            onClick={async () => {
              setBillingBusy(true); setBillingMessage("");
              try {
                const results = await refreshAllSupplierAccounts();
                const ok = results.filter(item => item.status === "live").length;
                setBillingMessage(`账务已读取 ${ok}/${results.length} 家；其他供应商请查看各自的读取状态`);
              } catch { setBillingMessage("账务刷新未完成，请重试"); }
              finally { setBillingBusy(false); }
            }}>
            <RefreshCw size={15} className={billingBusy ? "sm-spin" : ""} />
            {billingBusy ? "读取中" : "全部账务"}
          </button>
        </div>
        {billingMessage && <p className="sm-muted" role="status">{billingMessage}</p>}
        <SupplierBrowser
          entries={entries}
          connections={connections}
          supplierListRef={supplierListRef}
          selected={selected}
          adding={adding}
          canAdd={!adding || Boolean(newAccountDraft)}
          showHidden={showHidden}
          hiddenCount={suppliers.filter(s => s.state?.visibility === "hidden").length}
          menuEntryId={menu?.entry.id}
          onSelect={selectSupplier}
          onAdd={() => { setNewAccountDraft(undefined); setAdding(true); }}
          onToggleHidden={() => { setShowHidden(v => !v); setSelectedId(""); setAdding(false); }}
          openMenu={openMenu}
          renderRow={({ entry, connectionCount: count, accountLabel }) => {
            const result = refreshResult(entry);
            const refreshing = refresh.runningIds.includes(entry.id) || preparingRefreshId === entry.id;
            return (
              <div
                className={`sm-supplier-row${!adding && selected?.id === entry.id ? " is-selected" : ""}`}
                key={entry.id}
                data-supplier-id={entry.id}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openMenu(entry, event.clientX, event.clientY);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "ContextMenu" ||
                    (event.shiftKey && event.key === "F10")
                  ) {
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    openMenu(entry, rect.left + 25, rect.bottom);
                  }
                }}
              >
                <button
                  type="button"
                  className={`sm-supplier-item ${!adding && selected?.id === entry.id ? "is-selected" : ""}`}
                  title={`${entry.name} · ${accountLabel}\n${supplierAddress(entry.siteUrl)}`}
                  aria-pressed={!adding && selected?.id === entry.id}
                  key={entry.id}
                  onClick={() => {
                    if (selected?.id !== entry.id || adding) selectSupplier(entry.id);
                  }}
                >
                  <span className="sm-supplier-identity">
                    <SupplierIdentity name={entry.name} />
                    <span className="sm-supplier-state" aria-hidden="true" data-state={refreshing ? "running" : result?.status ??
                      (entry.record?.scanStatus === "live" ? "updated" : entry.record?.scanStatus === "failed" || entry.record?.scanStatus === "unauthorized" ? "failed" : "idle")} />
                  </span>
                  <span className="sm-supplier-label">
                    <strong>{entry.name}</strong>
                    <small className="sm-account-label" title={accountLabel}>{accountLabel}</small>
                    <small>
                      {count
                        ? <><span className="sm-connection-count">{count}</span> 个已配置连接</>
                        : entry.builtIn
                          ? "内置供应商 · 待配置"
                          : "等待添加分组"}
                    </small>
                    {entry.record && <small><SupplierBalance supplierId={entry.record.id} /></small>}
                  </span>
                </button>
                <button
                  className="sm-icon sm-supplier-more"
                  aria-label={`${entry.name} 的更多操作`}
                  title={`${entry.name} 的更多操作`}
                  aria-haspopup="menu"
                  aria-expanded={entry.id === menu?.entry.id}
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    openMenu(entry, rect.left, rect.bottom);
                  }}
                >
                  <MoreHorizontal size={17} />
                </button>
                <div className="sm-supplier-actions">
                  <button type="button" className="sm-row-refresh" aria-label={`刷新 ${entry.name}`}
                    disabled={refreshBusy} onClick={() => requestSupplierRefresh(entry)}>
                    <RefreshCw size={12} className={refreshing ? "sm-spin" : undefined} />{refreshing ? "刷新中" : "刷新"}
                  </button>
                  <button type="button" className="sm-row-status" aria-label={`查看 ${entry.name} 刷新状态`}
                    aria-haspopup="dialog" onClick={() => setRefreshDetailsId(entry.id)}>
                    <SupplierRefreshIndicator status={result?.status} running={refreshing} label={result ? undefined : "查看状态"} />
                    <ChevronRight size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          }}
        />
        <div className="sm-sidebar-foot">
          <ShieldCheck size={15} />
          <span>
            每个分组独立保存 Key
            <br />
            图片与视频共用已保存 Key
          </span>
        </div>
      </aside>
      <main className="sm-main" ref={mainRef}>
        <CatalogCheckSettings
          readOnlyCheck={!adding && selected?.record && <SupplierReadOnlyCheckPanel
            key={`${selected.id}:${selected.record.state?.sourceId ?? "legacy"}:${selected.record.state?.revision ?? selected.record.updatedAt}:${selectedCredentialIdentity}`}
            supplierId={selected.record.id} supplierName={selected.name}
          />}
          ready={!loading}
          review={catalogReview}
          selectedSupplierId={selected?.record?.id}
          selectedConnectionIds={selectedConnections.map(connection => connection.id)}
          refreshVersion={String(refresh.completed) + ":" + String(refresh.running)}
          onSelectConnection={id => {
            const connection = connections.find(item => item.id === id);
            const entry = entries.find(item => connection && supplierOwnsConnection(item, connection));
            if (entry) requestLeave(() => {
              setSelectedId(entry.id); setAdding(false); setDetailSession(value => value + 1);
              const row = Array.from(supplierListRef.current?.querySelectorAll<HTMLElement>("[data-supplier-id]") ?? []).find(item => item.dataset.supplierId === entry.id);
              row?.scrollIntoView({ block: "nearest", behavior: "instant" });
            });
          }}
        />
        <DeferredPanelContent>
        {(refresh.running || refresh.results.length > 0) && (
          <section className="sm-refresh-report" aria-label="供应商刷新结果">
            <h3>各家最近刷新结果</h3>
            <p role="status" aria-live="polite">
              {refresh.running ? `正在刷新：${refresh.current}（${refresh.completed}/${refresh.total}）` : `刷新完成：${refresh.completed || supplierRefreshResults.length} 家供应商`}
            </p>
            <div className="sm-refresh-overview" aria-label="刷新结果统计">
              {([["updated", "已更新"], ["partial", "已取得部分数据"], ["failed", "刷新失败"]] as const).map(([status, label]) => <div key={status} data-status={status}>
                <SupplierRefreshIndicator status={status} label={label} /><strong>{supplierRefreshResults.filter(result => result.status === status).length}</strong>
              </div>)}
            </div>
            {refresh.results.length > 0 && <details className="sm-refresh-disclosure" open={refresh.results.length <= 2 && !refresh.running}>
              <summary>查看各供应商结果（{supplierRefreshResults.length}）</summary>
              <ul className="sm-refresh-results">{refresh.results.map(result => <li key={result.id}>
              <div><strong>{result.name}</strong><SupplierRefreshIndicator status={result.status} running={refresh.runningIds.includes(result.id)} /><p>{result.message}</p></div>
              <button type="button" className="sm-button" aria-label={`查看 ${result.name} 刷新详情`}
                aria-haspopup="dialog" onClick={() => setRefreshDetailsId(result.id)}>查看详情<ChevronRight size={13} /></button>
            </li>)}</ul></details>}
          </section>
        )}
        {error && (
          <div className="sm-notice is-error" role="alert">
            {error}
            <button type="button" onClick={() => void load()}>
              重试
            </button>
          </div>
        )}
        {loading && !entries.length ? (
          <div className="sm-empty">
            <LoaderCircle className="sm-spin" size={28} />
            <h3>正在读取供应商</h3>
          </div>
        ) : adding ? (
          <NewSupplierForm
            key={newAccountDraft ? JSON.stringify(newAccountDraft) : "new-supplier"}
            initialDraft={newAccountDraft}
            onCreated={updateRecord}
            onCancel={() => requestLeave(() => setAdding(false))}
            onScanned={recordScanResult}
          />
        ) : selected ? (
          <SupplierDetail
            key={`${selected.id}:${selected.record?.state?.sourceId ?? "legacy"}:${detailSession}`}
            entry={selected}
            allConnections={connections}
            initialGroup={initialCangyuanGroup}
            onUpdated={(record) => updateRecord(record, selected.id)}
            onConnectionsChanged={updateConnections}
            onScanned={recordScanResult}
            onViewStatus={() => setRefreshDetailsId(selected.id)}
            onRefresh={() => requestSupplierRefresh(selected)}
            refreshBusy={refreshBusy}
            refreshRunning={refresh.runningIds.includes(selected.id) || preparingRefreshId === selected.id}
            refreshResult={refreshResult(selected)}
          />
        ) : (
          <div className="sm-empty">
            <Server size={32} />
            <h3>连接你的第一个模型供应商</h3>
            <p>填入站点地址，自动发现分组与模型。</p>
          </div>
        )}
        </DeferredPanelContent>
      </main>
      {refreshDetailsId !== null && <SupplierRefreshDetails
        supplierName={refreshDetailsEntry?.name ?? refreshDetailsResult?.name ?? "供应商"}
        result={refreshDetailsResult}
        running={refresh.runningIds.includes(refreshDetailsId) || preparingRefreshId === refreshDetailsId}
        canRefresh={Boolean(refreshDetailsEntry) && !refreshBusy}
        onRefresh={() => { if (refreshDetailsEntry) requestSupplierRefresh(refreshDetailsEntry); }}
        onClose={() => setRefreshDetailsId(null)}
      />}
      {menu && (
        <div className="sm-menu-backdrop" onPointerDown={event => { event.preventDefault(); closeMenu(); }}>
          <div
            className="sm-context-menu"
            ref={menuRef}
            role="menu"
            aria-label={`${menu.entry.name} 操作`}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape" || e.key === "Tab") {
                e.preventDefault();
                e.stopPropagation();
                closeMenu();
              }
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                const buttons = Array.from(
                  e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
                );
                const i = buttons.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                buttons[
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? buttons.length - 1
                      : (i +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          buttons.length) %
                        buttons.length
                ]?.focus();
              }
            }}
          >
            <button role="menuitem" onClick={() => void menuAction("rename")}>
              重命名
            </button>
            <button role="menuitem" onClick={() => void menuAction("add-account")}>
              添加同站点账号
            </button>
            <button role="menuitem" onClick={() => void menuAction("scan")}>
              扫描当前地址
            </button>
            <button role="menuitem" disabled={!supplierAddress(menu.entry.siteUrl)} onClick={() => void menuAction("site")}>
              打开站点
            </button>
            <button role="menuitem" onClick={() => void menuAction("hide")}>
              {showHidden ? "恢复显示" : "隐藏"}
            </button>
            <button
              role="menuitem"
              className="is-danger"
              onClick={() => void menuAction("delete")}
            >
              彻底删除
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function NewSupplierForm({
  initialDraft,
  onCreated,
  onCancel,
  onScanned,
}: {
  initialDraft?: SupplierInput;
  onCreated: (record: SupplierRecord) => void;
  onCancel: () => void;
  onScanned: (before: SupplierRecord, after: SupplierRecord, priorConnections: readonly ProviderConnectionView[]) => Promise<void>;
}) {
  const [templateKey, setTemplateKey] = useState(initialDraft?.supplierKey ?? "");
  const [name, setName] = useState(initialDraft?.name ?? "");
  const [siteUrl, setSiteUrl] = useState(initialDraft?.siteUrl ?? "");
  const [apiUrl, setApiUrl] = useState(initialDraft?.apiUrl ?? "");
  const [kind, setKind] = useState<SupplierKind>(initialDraft?.kind ?? "auto");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = templateKey !== (initialDraft?.supplierKey ?? "") || name !== (initialDraft?.name ?? "") ||
    siteUrl !== (initialDraft?.siteUrl ?? "") || apiUrl !== (initialDraft?.apiUrl ?? "") || kind !== (initialDraft?.kind ?? "auto");
  useSettingsDraft({ label: "新供应商", dirty, busy, onDiscard: () => {
    setTemplateKey(initialDraft?.supplierKey ?? ""); setName(initialDraft?.name ?? ""); setSiteUrl(initialDraft?.siteUrl ?? "");
    setApiUrl(initialDraft?.apiUrl ?? ""); setKind(initialDraft?.kind ?? "auto");
  } });
  async function create(scan: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const site = cleanSupplierAddress(siteUrl || apiUrl);
      const api = cleanSupplierAddress(apiUrl || siteUrl);
      if (!site) throw new Error("请先填写站点地址或 API 地址。");
      const created = await createSupplier({
        name: name.trim() || new URL(site).hostname,
        ...(templateKey ? { supplierKey: templateKey } : {}),
        siteUrl: site,
        apiUrl: api,
        kind,
      });
      // Saving succeeds independently of discovery. A failed scan must not lose the new supplier.
      if (scan) {
        let priorConnections: ProviderConnectionView[] = [];
        try {
          priorConnections = await fetchConnections();
          const scanned = await scanSupplier(created.id, undefined, created.state?.revision ?? 0, { verifyCapabilities: false });
          onCreated(scanned);
          await onScanned(created, scanned, priorConnections);
        } catch (error) {
          const failed: SupplierRecord = {
            ...created,
            scanStatus: "failed",
            scanError: errorMessage(error),
            scannedAt: new Date().toISOString(),
          };
          onCreated(failed);
          await onScanned(created, failed, priorConnections);
        }
      } else onCreated(created);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sm-new-supplier">
      {dirty && <p className="sm-draft-note">有未保存的配置</p>}
      <span className="sm-kicker">{initialDraft ? "添加同站点账号" : "添加供应商"}</span>
      <h2>{initialDraft ? "为这个站点添加独立账号" : "连接模型供应商"}</h2>
      <p className="sm-lead">
        {initialDraft ? "已填入站点与 API 地址。为账号设置便于区分的名称，保存后独立配置登录与 Key。" : "填写你的中转站地址，自动识别平台并读取公开的分组和模型。"}
      </p>
      <div className="sm-form-card">
        <label className="sm-field">
          <span>供应商模板</span>
          <select
            value={templateKey}
            disabled={busy}
            onChange={(e) => {
              const key = e.target.value;
              setTemplateKey(key);
              if (initialDraft?.supplierKey === key) {
                setName(initialDraft.name); setSiteUrl(initialDraft.siteUrl ?? "");
                setApiUrl(initialDraft.apiUrl ?? ""); setKind(initialDraft.kind ?? "auto");
                return;
              }
              const profile = PROVIDER_SUPPLIER_PROFILES.find(
                (p) => p.key === key,
              );
              setName(profile?.label ?? "");
              setSiteUrl(profile?.websiteUrl ?? "");
              setApiUrl(DEFAULT_API_URLS[key] ?? "");
              setKind("auto");
            }}
          >
            <option value="">自定义站点</option>
            {initialDraft?.supplierKey && !(initialDraft.supplierKey in DEFAULT_API_URLS) && <option value={initialDraft.supplierKey}>沿用当前站点类型</option>}
            {PROVIDER_SUPPLIER_PROFILES.filter(
              (p) => p.key in DEFAULT_API_URLS,
            ).map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="sm-field">
          <span>平台类型</span>
          <select value={kind} disabled={busy} onChange={event => setKind(event.target.value as SupplierKind)}>
            {Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="sm-field">
          <span>
            供应商名称 <small>选填</small>
          </span>
          <input
            autoFocus
            placeholder="例如：我的模型供应商"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="sm-field">
          <span>站点地址</span>
          <input
            type="text"
            inputMode="url"
            placeholder="https://ai.example.com"
            value={siteUrl}
            onChange={(event) => setSiteUrl(event.target.value)}
            disabled={busy}
          />
          <small>支持站点根地址，也可粘贴带 /v1 的地址。</small>
        </label>
        <label className="sm-field">
          <span>
            API 地址 <small>与站点不同时填写</small>
          </span>
          <input
            type="text"
            inputMode="url"
            placeholder="默认使用站点地址"
            value={apiUrl}
            onChange={(event) => setApiUrl(event.target.value)}
            disabled={busy}
          />
        </label>
        <div className="sm-actions">
          <button
            className="sm-button sm-primary"
            type="button"
            disabled={busy}
            onClick={() => void create(true)}
          >
            {busy ? (
              <LoaderCircle className="sm-spin" size={15} />
            ) : (
              <RefreshCw size={15} />
            )}
            添加并扫描
          </button>
          <button
            className="sm-button"
            type="button"
            disabled={busy}
            onClick={() => void create(false)}
          >
            仅添加
          </button>
          <button
            className="sm-button sm-quiet"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            取消
          </button>
        </div>
        {message && (
          <p className="sm-notice is-error" role="alert">
            {message}
          </p>
        )}
      </div>
      <div className="sm-guide">
        <span>01 输入地址</span>
        <ChevronRight size={13} />
        <span>02 扫描分组</span>
        <ChevronRight size={13} />
        <span>03 配置 Key</span>
      </div>
      <p className="sm-muted">
        支持 NewAPI、Sub2API 与 OpenAI
        兼容站点。优先读取模型广场，未识别到分组时自动尝试 API
        密钥页面的分组列表。
      </p>
    </section>
  );
}

// Only a submitted search should traverse model inventories or touch drafts.
function SupplierGroupSearch({ ref, appliedGroupQuery, onApply, onClear }: {
  ref: RefObject<{ clear: () => void } | null>;
  appliedGroupQuery: string;
  onApply: (query: string) => void;
  onClear: () => void;
}) {
  const [groupQuery, setGroupQuery] = useState(appliedGroupQuery);
  useImperativeHandle(ref, () => ({ clear: () => setGroupQuery("") }), []);
  return (
    <form
      className="sm-search sm-group-search"
      role="search"
      aria-label="分组与模型筛选"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(groupQuery);
      }}
    >
      <Search size={14} />
      <input
        type="search"
        name="supplier-group-filter"
        autoComplete="off"
        spellCheck={false}
        value={groupQuery}
        onChange={(event) => setGroupQuery(event.target.value)}
        placeholder="搜索分组、模型名称或完整 ID"
        aria-label="查找分组或模型"
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            !event.nativeEvent.isComposing && event.keyCode !== 229 &&
            (groupQuery || appliedGroupQuery)
          ) {
            event.preventDefault();
            event.stopPropagation();
            onClear();
          }
        }}
      />
      <button className="sm-button" type="submit">
        查找
      </button>
      {(groupQuery || appliedGroupQuery) && (
        <button
          className="sm-icon"
          type="button"
          aria-label="清除分组筛选"
          onClick={onClear}
        >
          <X size={14} />
        </button>
      )}
    </form>
  );
}

const groupScopes = [
  ["all", "全部分组"], ["key", "已配 Key"], ["catalog", "官网分组"], ["manual", "手动分组"], ["history", "历史分组"],
] as const;
type GroupScope = typeof groupScopes[number][0];
function inGroupScope(group: SupplierGroupRow, scope: GroupScope) {
  if (scope === "all") return true;
  if (scope === "history") return group.status === "missing";
  if (group.status === "missing") return false;
  if (scope === "key") return group.connections.some(item => item.apiKeySet);
  return group.source === scope && (scope !== "catalog" || !isLangframeKeyUsage(group));
}

function SupplierDetail({
  entry,
  allConnections,
  initialGroup,
  onUpdated,
  onConnectionsChanged,
  onScanned,
  onViewStatus,
  onRefresh,
  refreshBusy,
  refreshRunning,
  refreshResult,
}: {
  entry: SupplierEntry;
  allConnections: ProviderConnectionView[];
  initialGroup?: string | null;
  onUpdated: (record: SupplierRecord) => void;
  onConnectionsChanged: () => Promise<void>;
  onScanned: (before: SupplierRecord, after: SupplierRecord, priorConnections: readonly ProviderConnectionView[]) => Promise<void>;
  onViewStatus: () => void;
  onRefresh: () => void;
  refreshBusy: boolean;
  refreshRunning: boolean;
  refreshResult?: SupplierRefreshResult;
}) {
  const refreshStatus = refreshResult?.status;
  const { requestLeave, confirmDiscard } = useSettingsLeaveGuard();
  const [name, setName] = useState(entry.name);
  const [siteUrl, setSiteUrl] = useState(entry.siteUrl);
  const [apiUrl, setApiUrl] = useState(entry.apiUrl);
  const [kind, setKind] = useState<SupplierKind>(entry.record?.kind ?? "auto");
  const [authMode, setAuthMode] = useState<SupplierSiteAuthMode>(
    entry.record?.siteLogin?.authMode ?? "password",
  );
  const [username, setUsername] = useState(
    entry.record?.siteLogin?.username ?? "",
  );
  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [userId, setUserId] = useState(entry.record?.siteLogin?.userId ?? "");
  const [clearLogin, setClearLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [activeGroup, setActiveGroup] = useState<string | null>();
  const [groupScope, setGroupScope] = useState<GroupScope>("all");
  const [addGroup, setAddGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState(() => {
    const fallback = { supplier: false, manual: false, missing: false };
    try {
      const saved = JSON.parse(localStorage.getItem(`supplier-ui-sections:${entry.id}`) ?? "null");
      return saved && typeof saved === "object" ? { supplier: saved.supplier === true, manual: saved.manual === true, missing: saved.missing === true } : fallback;
    } catch { return fallback; }
  });
  useEffect(() => {
    try { localStorage.setItem(`supplier-ui-sections:${entry.id}`, JSON.stringify(collapsedGroups)); } catch { /* Preferences must never block settings. */ }
  }, [collapsedGroups, entry.id]);
  const [openedGroupIds, setOpenedGroupIds] = useState<ReadonlySet<string>>(new Set());
  const searchRef = useRef<{ clear: () => void }>(null);
  const [appliedGroupQuery, setAppliedGroupQuery] = useState("");
  function clearGroupFilter() {
    searchRef.current?.clear();
    setAppliedGroupQuery("");
    setGroupScope("all");
  }
  const record = entry.record;
  const catalogGroups = useMemo(() => record?.catalog.groups.map(group => ({ ...group, models: group.models.filter(model => catalogModelVisible(model, { modelId: model.id, supplierId: record.id, sourceId: record.state?.sourceId, sourceUrl: record.apiUrl || record.siteUrl, groupId: group.id }, { audioVisible: false })) })).filter((group, index) => group.models.length > 0 || record.catalog.groups[index].models.length === 0), [record]);
  const savedAuthMode = record?.siteLogin?.authMode ?? "password";
  const showUserId = kind === "auto" || kind === "newapi";
  const sameLoginSource = (() => {
    if (!record) return false;
    try {
      return cleanSupplierAddress(siteUrl || apiUrl) === cleanSupplierAddress(record.siteUrl || record.apiUrl) &&
        cleanSupplierAddress(apiUrl || siteUrl) === cleanSupplierAddress(record.apiUrl || record.siteUrl);
    } catch {
      return false;
    }
  })();
  const keepSavedLogin = Boolean(record?.siteLogin?.configured && authMode === savedAuthMode && sameLoginSource && !clearLogin);
  const [detailTab, setDetailTab] = useState<"models" | "connection" | "verification">(record?.catalog.groups.length ? "models" : "connection");
  const basicsDirty = name !== entry.name || siteUrl !== entry.siteUrl || apiUrl !== entry.apiUrl ||
    kind !== (record?.kind ?? "auto") || authMode !== savedAuthMode ||
    (authMode === "password" ? username !== (record?.siteLogin?.username ?? "") || Boolean(password) :
      Boolean(accessToken) || (showUserId && userId !== (record?.siteLogin?.userId ?? ""))) || Boolean(clearLogin || groupName);
  useSettingsDraft({ label: `${entry.name} 的地址与登录配置`, dirty: basicsDirty, busy, onDiscard: () => {
    setName(entry.name); setSiteUrl(entry.siteUrl); setApiUrl(entry.apiUrl); setKind(record?.kind ?? "auto");
    setAuthMode(savedAuthMode); setUsername(record?.siteLogin?.username ?? ""); setPassword("");
    setAccessToken(""); setUserId(record?.siteLogin?.userId ?? ""); setClearLogin(false); setGroupName("");
  } });

  function changeAuthMode(mode: SupplierSiteAuthMode) {
    setAuthMode(mode);
    setPassword("");
    setAccessToken("");
    setUsername(record?.siteLogin?.username ?? "");
    setUserId(record?.siteLogin?.userId ?? "");
    setClearLogin(false);
  }
  const connections = useMemo(() => allConnections.filter((connection) =>
    supplierOwnsConnection(entry, connection) && providerConnectionUsage(connection) === "canvas",
  ), [allConnections, entry]);
  const groups = useMemo(() => supplierGroupRows(catalogGroups ?? [], connections).sort((a, b) =>
        a.id === initialGroup
          ? -1
          : b.id === initialGroup
            ? 1
            : a.id.localeCompare(b.id, "zh-CN"),
      ), [catalogGroups, connections, initialGroup]);
  const langframeDirectory = record?.kind === "langframe";
  const directoryOverview = useMemo(() => supplierDirectoryOverview(record?.kind, groups, catalogGroups), [record?.kind, groups, catalogGroups]);
  const normalizedGroupQuery = appliedGroupQuery.trim().toLocaleLowerCase();
  const visibleGroups = useMemo(() => groups.filter(group => inGroupScope(group, groupScope) &&
    (!normalizedGroupQuery || supplierGroupMatchesQuery(group, group.connections, normalizedGroupQuery))),
    [groups, groupScope, normalizedGroupQuery]);
  function applyGroupFilter(query: string, scope: GroupScope) {
    const hiddenGroups = groups.filter(group => !inGroupScope(group, scope) ||
      query && !supplierGroupMatchesQuery(group, group.connections, query));
    requestLeave(() => {
      setAppliedGroupQuery(query);
      setGroupScope(scope);
      setCollapsedGroups({ supplier: false, manual: false, missing: false });
      setActiveGroup(undefined);
    }, { ids: hiddenGroups.map(group => `supplier-group:${entry.id}:${group.rowId}`) });
  }

  const activeGroupId = activeGroup === undefined
    ? visibleGroups.find(group => group.id === initialGroup && group.status !== "missing")?.rowId ??
      visibleGroups.find(group => inGroupScope(group, "key"))?.rowId ?? visibleGroups[0]?.rowId
    : activeGroup;
  // Search may choose a group without its header being clicked. Retain that
  // editor too, so clearing the search cannot discard a still-visible draft.
  if (activeGroupId && !openedGroupIds.has(activeGroupId)) setOpenedGroupIds(new Set([...openedGroupIds, activeGroupId]));
  const retainedGroupIds = openedGroupIds;

  async function saveBasics(): Promise<SupplierRecord> {
    const site = cleanSupplierAddress(siteUrl || apiUrl);
    const api = cleanSupplierAddress(apiUrl || siteUrl);
    if (!site) throw new Error("请填写站点地址或 API 地址。");
    const loginUpdate: { siteLogin?: SupplierSiteLoginInput | null } = {};
    if (clearLogin) loginUpdate.siteLogin = null;
    else if (authMode === "password") {
      if (password && !username.trim()) throw new Error("请填写站点账号。");
      if (!password && username.trim() !== (record?.siteLogin?.username ?? ""))
        throw new Error("填写或更换站点账号时，请同时填写密码。");
      if (!password && record?.siteLogin?.configured && !keepSavedLogin)
        throw new Error("更换登录方式或连接地址时，请重新填写站点账号与密码。");
      if (password) loginUpdate.siteLogin = { username: username.trim(), password };
    } else {
      const tokenInput = accessToken.trim();
      const token = tokenInput.replace(/^Bearer(?:\s+|$)/iu, "");
      const id = userId.trim();
      if (token.length > 8192) throw new Error("站点访问令牌不能超过 8192 个字符。");
      if (tokenInput && (!token || /[\s\u0000-\u001f\u007f]/u.test(token)))
        throw new Error("请填写有效的站点访问令牌，不含内部空白或控制字符。");
      if (showUserId && id && (!/^[1-9]\d{0,18}$/u.test(id) || BigInt(id) > 9223372036854775807n))
        throw new Error("站点用户 ID 必须是 1 至 9223372036854775807 的整数，或留空。");
      if (!token && !keepSavedLogin)
        throw new Error("首次保存或更换登录方式、连接地址时，请填写站点访问令牌。");
      const userIdChanged = showUserId && id !== (record?.siteLogin?.userId ?? "");
      if (token || userIdChanged) loginUpdate.siteLogin = {
        authMode: "access-token",
        ...(token ? { accessToken: token } : {}),
        ...(showUserId && (id || userIdChanged) ? { userId: id || null } : {}),
      };
    }
    const input = {
      name: name.trim() || new URL(site).hostname,
      siteUrl: site,
      apiUrl: api,
      kind,
      supplierKey: entry.supplierKey,
    };
    let saved = record
      ? await updateSupplier(record.id, {
          ...input,
          ...loginUpdate,
          expectedRevision: record.state?.revision ?? 0,
        })
      : await createSupplier(input);
    if (!record && loginUpdate.siteLogin) {
      saved = await updateSupplier(saved.id, {
        ...loginUpdate,
        expectedRevision: saved.state?.revision ?? 0,
      });
    }
    setPassword("");
    setAccessToken("");
    setName(saved.name);
    setSiteUrl(saved.siteUrl);
    setApiUrl(saved.apiUrl);
    setKind(saved.kind);
    setAuthMode(saved.siteLogin?.authMode ?? "password");
    setUsername(saved.siteLogin?.username ?? "");
    setUserId(saved.siteLogin?.userId ?? "");
    setClearLogin(false);
    onUpdated(saved);
    await onConnectionsChanged();
    return saved;
  }

  async function save(scan: boolean) {
    setBusy(true);
    setMessage("");
    setFailed(false);
    let beforeScan: SupplierRecord | undefined;
    let priorConnections: ProviderConnectionView[] = [];
    try {
      const saved = await saveBasics();
      if (scan) {
        beforeScan = saved;
        priorConnections = await fetchConnections();
        const scanned = await scanSupplier(
          saved.id,
          undefined,
          saved.state?.revision ?? 0,
          { verifyCapabilities: false },
        );
        clearGroupFilter();
        onUpdated(scanned);
        await onScanned(saved, scanned, priorConnections);
        setFailed(
          scanned.scanStatus === "failed" ||
            scanned.scanStatus === "unauthorized",
        );
        setMessage(
          scanned.scanError ||
            (scanned.scanStatus === "live"
              ? `已识别 ${scanned.catalog.groups.filter((group) => group.source !== "manual" && group.status !== "missing").length} 个分组。${scanned.state?.keySync ? "账号密钥同步结果见下方。" : "填写对应 Key，可继续读取实际可用模型。"}`
              : "模型广场与 API 密钥页面未返回分组。可以配置站点账号密码或访问令牌后重试，或手动添加分组后用 Key 读取模型。"),
        );
      } else setMessage("供应商信息已保存。");
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error, authMode === "access-token" ? accessToken : password));
      if (beforeScan) await onScanned(beforeScan, {
        ...beforeScan, scanStatus: "failed", scannedAt: new Date().toISOString(),
        scanError: errorMessage(error, authMode === "access-token" ? accessToken : password),
      }, priorConnections);
    } finally {
      setBusy(false);
    }
  }

  async function updateCatalog() {
    if (!record || busy || refreshBusy) return;
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      const updated = await scanSupplier(record.id, undefined, record.state?.revision ?? 0,
        { catalogOnly: true, verifyCapabilities: false });
      onUpdated(updated);
      const updatedConnectionIds = allConnections.filter(connection => supplierOwnsConnection(entry, connection)).map(connection => connection.id);
      updatedConnectionIds.forEach(id => invalidateModelCache(id));
      invalidateConnections();
      window.dispatchEvent(new CustomEvent("supplier-catalog-upgraded", { detail: { updatedConnectionIds } }));
      setFailed(updated.scanStatus === "failed" || updated.scanStatus === "unauthorized");
      setMessage(updated.scanError || (updated.scanStatus === "live" && updated.scanComplete !== false
        ? "官网目录已更新。" : "本次读取未取得完整官网目录。"));
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function createGroup() {
    if (!groupName.trim()) {
      setFailed(true);
      setMessage("请填写与供应商后台一致的分组名称。");
      return;
    }
    if (groups.some((group) => group.id === groupName.trim())) {
      setFailed(true);
      setMessage("此分组已存在，请在下方配置 Key。");
      return;
    }
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      const saved = await saveBasics();
      onUpdated(
        await updateSupplier(saved.id, {
          expectedRevision: saved.state?.revision ?? 0,
          catalog: {
            groups: [
              {
                id: groupName.trim(),
                label: groupName.trim(),
                source: "manual",
                models: [],
              },
            ],
          },
        }),
      );
      setGroupName("");
      setCollapsedGroups((value) => ({ ...value, manual: false }));
      clearGroupFilter();
      setAddGroup(false);
      setMessage("手动分组已添加，填写 Key 后自动读取可用模型。");
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function removeManualGroup(group: SupplierCatalogGroup) {
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      const saved = record ?? (await saveBasics());
      const updated = await deleteManualSupplierGroup(
        saved.id,
        group.id,
        saved.state?.revision ?? 0,
      );
      connections
        .filter(
          (connection) => providerConnectionGroup(connection) === group.id,
        )
        .forEach((connection) => invalidateModelCache(connection.id));
      onUpdated(updated);
      await onConnectionsChanged();
      setMessage(`已删除手动分组“${group.id}”及其保存的 Key。`);
    } catch (error) {
      setFailed(true);
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sm-detail" data-tab={detailTab} onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
      const editing = (event.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]");
      if ((!editing && event.key === "/") || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f")) {
        const input = event.currentTarget.querySelector<HTMLInputElement>('input[name="supplier-group-filter"]');
        if (input && input.getClientRects().length) { event.preventDefault(); event.stopPropagation(); input.focus(); input.select(); }
      }
    }}>
      <header className="sm-detail-heading">
        <div className="sm-detail-identity">
          <SupplierIdentity name={entry.name} large />
          <div>
            <h2>{entry.name}</h2>
            <p className="sm-detail-account" title={record?.id}>{supplierAccountLabel(record)}{record && <span>{KIND_LABELS[record.kind]}</span>}</p>
          </div>
        </div>
        <div className="sm-detail-status-actions">
          {record && <button type="button" className="sm-button" disabled={busy || refreshBusy}
            aria-label={`更新 ${entry.name} 的官网目录`} onClick={() => void updateCatalog()}>更新官网目录</button>}
          <button type="button" className="sm-button" disabled={refreshBusy || busy} onClick={onRefresh} aria-label={`刷新 ${entry.name}`}>
            <RefreshCw size={14} className={refreshRunning ? "sm-spin" : undefined} />{refreshRunning ? "正在刷新" : "刷新此供应商"}
          </button>
          <button type="button" className={`sm-badge sm-status-link ${record?.scanStatus === "live" ? "is-success" : ""}`}
            aria-label={`查看 ${entry.name} 刷新状态`} aria-haspopup="dialog" onClick={onViewStatus}>
            <SupplierRefreshIndicator status={refreshStatus ?? (record?.scanStatus === "live" ? "updated" : record?.scanStatus === "failed" || record?.scanStatus === "unauthorized" ? "failed" : "idle")}
              running={refreshRunning} label={refreshStatus ? undefined : catalogStatus(record)} />查看状态<ChevronRight size={12} />
          </button>
        </div>
      </header>
      <SupplierAddresses entry={entry} />
      {!refreshRunning && <SupplierChanges result={refreshResult} onView={onViewStatus} />}
      <section className="sm-supplier-overview" aria-label="供应商目录概览">
        <div data-supplier-stat="groups"><span>{directoryOverview.groupLabel} <span className="sm-micro-label" aria-hidden="true">GROUPS</span></span><strong>{directoryOverview.groupCount}</strong><small>{directoryOverview.groupNote}</small></div>
        <div data-supplier-stat="models"><span>{directoryOverview.modelLabel} <span className="sm-micro-label" aria-hidden="true">MODELS</span></span><strong>{directoryOverview.modelCount ?? "—"}</strong><small>{directoryOverview.modelNote}</small></div>
        <div data-supplier-stat="updated"><span>官网上次成功 <span className="sm-micro-label" aria-hidden="true">UPDATED</span></span>{record?.scanLastSuccessAt ?
          <time dateTime={record.scanLastSuccessAt} title={new Date(record.scanLastSuccessAt).toLocaleString("zh-CN")}>
            {new Date(record.scanLastSuccessAt).toLocaleDateString("zh-CN", { month: "short", day: "numeric" })}
            <small>{new Date(record.scanLastSuccessAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</small>
          </time> : <strong>—</strong>}</div>
      </section>
      <div className="sm-status-summary" aria-label="供应商配置概况">
        <span>已配置 Key <strong>{new Set(connections.filter(connection => connection.apiKeySet).map(connection =>
          connection.provider === "langframe" && connection.config.accountKeyId ? String(connection.config.accountKeyId) : connection.id)).size}</strong></span>
        <span>官网目录 <strong>{record?.scanStatus === "live" ? record.scanComplete === true ? "完整" : "部分读取" : catalogStatus(record)}</strong></span>
        <span>Key 目录完整 <strong>{connections.filter(connection => connection.apiKeySet && modelInventoryScanStatus(connection.config) === "live" && connection.config.modelScanComplete === true).length}</strong> / {connections.filter(connection => connection.apiKeySet).length}</span>
      </div>
      <nav className="sm-detail-tabs" role="tablist" aria-label="供应商管理页面" onKeyDown={focusSettingsTab}>
        {([["models", "模型与分组"], ["connection", "连接配置"], ["verification", "核验记录"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`sm-detail-${id}-tab`} aria-selected={detailTab === id}
            aria-controls={detailTab === id ? "sm-detail-panel" : undefined} tabIndex={detailTab === id ? 0 : -1}
            onClick={() => setDetailTab(id)}>{label}</button>
        ))}
      </nav>
      <div id="sm-detail-panel" role="tabpanel" aria-labelledby={`sm-detail-${detailTab}-tab`}>
      <details className="sm-account-details">
        <summary>账号账务与生成方式</summary>
        <SupplierBillingSummary supplierId={record?.id} />
      <div className="sm-notice" aria-label="供应商生成方式">
        <label><input type="checkbox" aria-label="使用 Cloudflare 云端生图" checked={record?.state?.generationTransport === "cloudflare"} disabled={busy}
          onChange={async event => {
            const generationTransport = event.target.checked ? "cloudflare" : "local";
            setBusy(true); setMessage(""); setFailed(false);
            try {
              const current = record ?? await saveBasics();
              const saved = await updateSupplier(current.id, { generationTransport, expectedRevision: current.state?.revision ?? 0 });
              onUpdated(saved); await onConnectionsChanged();
              setMessage(generationTransport === "cloudflare" ? "已选择云端生图；请在「云端生图」页配置并测试后台连接。" : "已切回本机生成，新任务从本机连接供应商。");
            } catch (error) { setFailed(true); setMessage(errorMessage(error)); }
            finally { setBusy(false); }
          }} /> 使用 Cloudflare 云端生图</label>
        <p className="sm-muted">{record?.state?.generationTransport === "cloudflare" ? "新生图与编辑任务由云端保存结果 24 小时，画布可恢复取回；到期删除云端图片，已下载的本地图片保留。" : "当前方式：本机连接供应商并接收结果。"} 切换不影响已经提交的任务。</p>
      </div>
      </details>
      {record?.scanError && detailTab !== "connection" && <div className="sm-notice is-error" role="status">
        <p>{record.scanError}</p>
        <p>{supplierScanHint(record)}</p>
        <button type="button" className="sm-button" aria-haspopup="dialog" onClick={onViewStatus}>查看状态</button>
        <button type="button" className="sm-button" onClick={() => setDetailTab("connection")}>查看连接配置</button>
        {record.scanErrorCode === "verification_required" && supplierAddress(entry.siteUrl) && <a href={supplierAddress(entry.siteUrl)} target="_blank" rel="noreferrer">前往站点验证</a>}
      </div>}
      <SupplierVerificationPanel supplierId={record?.id} active={detailTab === "verification"} />
      {record && (
        <details className="sm-history" hidden={detailTab !== "connection"}>
          <summary>
            历史配置（
            {(record.state?.history.length ?? 0) +
              record.catalog.groups.filter((g) => g.status === "missing")
                .length}
            ）
          </summary>
          <p className="sm-muted">
            历史分组与 Key
            不参与当前地址扫描，也不出现在可执行模型中。恢复会切换地址，并归档当前配置。
          </p>
          {(record.state?.history ?? []).map((h) => (
            <article key={h.id} className="sm-history-card">
              <strong>
                {h.reason === "legacy-unverified" ? "待复核历史" : "已归档配置"}
              </strong>
              <p>
                站点：{h.siteUrl || "未填写"}
                <br />
                API：{h.apiUrl || "未填写"}
              </p>
              <small>
                {new Date(h.archivedAt).toLocaleString()} ·{" "}
                {
                  new Set([
                    ...h.catalog.groups.map((g) => g.id),
                    ...(h.connections ?? []).map((c) => c.group),
                  ]).size
                }{" "}
                个分组 ·{" "}
                {
                  new Set([
                    ...h.catalog.groups.flatMap((g) =>
                      g.models.map((m) => m.id),
                    ),
                    ...(h.connections ?? []).flatMap((c) => c.modelIds),
                  ]).size
                }{" "}
                个模型 · {h.connectionIds.length} 个已保存连接
              </small>
              <details>
                <summary>查看分组与模型</summary>
                {h.catalog.groups.map((g) => (
                  <p key={g.id}>
                    {g.label}：
                    {g.models.map((m) => m.id).join("、") || "无目录模型"}
                  </p>
                ))}
                {h.connections?.map((c) => (
                  <p key={c.id}>
                    {c.name} · 画布 ·{" "}
                    {c.keyConfigured ? "原 Key 已保存" : "未配置 Key"}
                    <br />
                    {c.modelIds.join("、") || "尚未扫描模型"}
                  </p>
                ))}
              </details>
              <button
                className="sm-button"
                disabled={busy}
                onClick={async () => {
                  if (!confirmDiscard()) return;
                  if (
                    !window.confirm(
                      `恢复历史配置？\n当前 API：${record.apiUrl}\n将切换到：${h.apiUrl}\n恢复 ${h.connectionIds.length} 个原连接及原 Key，当前配置将归档。${h.reason === "legacy-unverified" ? "此历史来源待复核，请确认地址无误。" : ""}`,
                    )
                  )
                    return;
                  setBusy(true);
                  try {
                    const restored = await restoreSupplierSource(
                      record.id,
                      h.id,
                      record.state?.revision ?? 0,
                    );
                    onUpdated(restored);
                    await onConnectionsChanged();
                  } catch (e) {
                    setFailed(true);
                    setMessage(errorMessage(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                恢复此配置
              </button>
            </article>
          ))}
          {record.catalog.groups
            .filter((g) => g.status === "missing")
            .map((g) => (
              <p key={g.id}>
                {g.label} · {g.models.length} 个历史模型 · 本次目录未返回
              </p>
            ))}
          {!record.state?.history.length &&
            !record.catalog.groups.some((g) => g.status === "missing") && (
              <p>暂无历史配置</p>
            )}
        </details>
      )}
      <section className="sm-basics" hidden={detailTab !== "connection"}>
        {basicsDirty && <p className="sm-draft-note">有未保存的配置</p>}
        <div className="sm-section-title">
          <Globe2 size={17} />
          <h3>连接地址</h3>
          {entry.builtIn && <span className="sm-badge">内置供应商</span>}
        </div>
        <div className="sm-form-grid">
          <label className="sm-field">
            <span>供应商名称</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="sm-field">
            <span>平台类型</span>
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as SupplierKind)}
              disabled={busy}
            >
              {Object.entries(KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="sm-field">
            <span>站点地址</span>
            <input
              value={siteUrl}
              onChange={(event) => setSiteUrl(event.target.value)}
              placeholder="https://ai.example.com"
              disabled={busy}
            />
          </label>
          <label className="sm-field">
            <span>API 地址</span>
            <input
              value={apiUrl}
              onChange={(event) => setApiUrl(event.target.value)}
              placeholder="默认与站点相同"
              disabled={busy}
            />
          </label>
        </div>
        <p className="sm-muted">
          站点登录（选填）：保存并扫描时自动读取后台已有的分组 Key、模型和价格；密码、访问令牌与 Key 加密保存。
        </p>
        <p className="sm-muted">仅保存不读取目录。扫描只读取资料，付费核验需另行启动。</p>
        <label className="sm-field">
          <span>登录方式</span>
          <select aria-label="登录方式" value={authMode} onChange={(event) => changeAuthMode(event.target.value as SupplierSiteAuthMode)} disabled={busy}>
            <option value="password">站点账号密码</option>
            <option value="access-token">访问令牌</option>
          </select>
        </label>
        <div className="sm-form-grid">
          {authMode === "password" ? <>
          <label className="sm-field">
            <span>站点账号</span>
            <input
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setClearLogin(false);
              }}
              autoComplete="off"
              placeholder="用户名或邮箱"
              disabled={busy}
            />
          </label>
          <label className="sm-field">
            <span>站点密码</span>
            <input
              type="password"
              name={`supplier-site-password-${entry.id}`}
              autoComplete="new-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setClearLogin(false);
              }}
              placeholder={
                keepSavedLogin
                  ? "已保存，留空保持原密码"
                  : "请输入站点登录密码"
              }
              disabled={busy}
            />
          </label>
          </> : <>
            <label className="sm-field">
              <span>站点访问令牌</span>
              <input
                type="password"
                name={`supplier-site-access-token-${entry.id}`}
                autoComplete="new-password"
                maxLength={8192}
                value={accessToken}
                onChange={(event) => { setAccessToken(event.target.value); setClearLogin(false); }}
                placeholder={keepSavedLogin ? "已保存，留空保持原令牌" : "请输入站点访问令牌"}
                disabled={busy}
              />
            </label>
            {showUserId && <label className="sm-field">
              <span>站点用户 ID（选填）</span>
              <input
                aria-label="站点用户 ID（选填）"
                inputMode="numeric"
                autoComplete="off"
                maxLength={19}
                value={userId}
                onChange={(event) => { setUserId(event.target.value); setClearLogin(false); }}
                placeholder="例如 123"
                disabled={busy}
              />
              <small>部分 NewAPI / OneAPI 站点需要用户 ID；若站点提示缺少用户 ID，请填写账户资料中的正整数 ID。</small>
            </label>}
          </>}
        </div>
        {record?.siteLogin?.configured && (
          <button
            type="button"
            className="sm-button"
            disabled={busy || clearLogin}
            onClick={() => {
              setClearLogin(true);
              setUsername("");
              setPassword("");
              setAccessToken("");
              setUserId("");
            }}
          >
            {clearLogin ? "保存后清除登录信息" : "清除已保存登录"}
          </button>
        )}
        <div className="sm-basics-footer">
          <div className="sm-actions">
            <button
              type="button"
              className="sm-button sm-primary"
              onClick={() => void save(true)}
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle className="sm-spin" size={14} />
              ) : (
                <RefreshCw size={14} />
              )}
              保存并扫描
            </button>
            <button
              type="button"
              className="sm-button"
              onClick={() => void save(false)}
              disabled={busy}
            >
              仅保存
            </button>
          </div>
          {record?.scannedAt && (
            <span className="sm-muted">
              上次扫描{" "}
              {new Date(record.scannedAt).toLocaleString("zh-CN", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
        {(message || record?.scanError) && (
          <div
            className={`sm-notice ${failed || (!message && (record?.scanStatus === "failed" || record?.scanStatus === "unauthorized")) ? "is-error" : ""}`}
            role="status"
          >
            <span>{message || record?.scanError}</span>
            <button type="button" className="sm-button" aria-label="查看配置刷新状态" aria-haspopup="dialog" onClick={onViewStatus}>查看状态<ChevronRight size={13} /></button>
          </div>
        )}
        {record?.state?.keySync && (
          <div className={`sm-notice ${record.state.keySync.status === "failed" ? "is-error" : ""}`} role="status" aria-label="账号密钥同步结果">
            {langframeDirectory ? `已同步 ${record.state.keySync.imported} 项 Key 用途，保留 ${record.state.keySync.preserved} 项已有配置，跳过 ${record.state.keySync.skipped} 项。`
              : <>已自动填入 {record.state.keySync.imported} 个分组 Key，保留 {record.state.keySync.preserved} 个已有配置，跳过 {record.state.keySync.skipped} 项（停用、过期、受限或未绑定分组）。</>}
            {record.state.keySync.multipleGroups > 0 && " 同组存在多把 Key 时，优先保留已有配置；未配置时使用最新的有效 Key。"}
            {record.state.keySync.error && ` ${record.state.keySync.error}`}
          </div>
        )}
      </section>
      <section className="sm-groups" hidden={detailTab === "verification"}>
        <div className="sm-groups-heading">
          <div>
            <div className="sm-section-title">
              <Layers3 size={17} />
              <h3>{langframeDirectory ? "目录与 Key 用途" : "分组与模型"}</h3>
              <span className="sm-count">{groups.length}</span>
            </div>
          </div>
          <button
            className="sm-button"
            type="button"
            onClick={() => setAddGroup((value) => !value)}
            disabled={busy}
          >
            <Plus size={14} /> 手动添加分组
          </button>
        </div>
        {addGroup && (
          <div className="sm-add-group">
            <label className="sm-field">
              <span>分组名称</span>
              <input
                autoFocus
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
                placeholder="填写后台分组名，例如 default、vip"
                disabled={busy}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) void createGroup();
                }}
              />
            </label>
            <button
              className="sm-button sm-primary"
              type="button"
              onClick={() => void createGroup()}
              disabled={busy}
            >
              添加
            </button>
            <button
              className="sm-button sm-quiet"
              type="button"
              onClick={() => setAddGroup(false)}
              disabled={busy}
            >
              取消
            </button>
          </div>
        )}
        {groups.length > 0 && (
          <div className="sm-group-tools">
          <SupplierGroupSearch
            ref={searchRef}
            appliedGroupQuery={appliedGroupQuery}
            onClear={clearGroupFilter}
            onApply={query => applyGroupFilter(query, groupScope)}
          />
          <select aria-label="筛选分组范围" value={groupScope} onChange={event => applyGroupFilter(appliedGroupQuery, event.target.value as GroupScope)}>
            {groupScopes.map(([scope, label]) => <option key={scope} value={scope}>
              {label}（{groups.filter(group => inGroupScope(group, scope)).length}）
            </option>)}
          </select>
          </div>
        )}
        {(normalizedGroupQuery || groupScope !== "all") && groups.length > 0 && (
          <p className="sm-muted" role="status">
            显示 {visibleGroups.length} / {groups.length} {langframeDirectory ? "项" : "个分组"}
          </p>
        )}
        {(["supplier", "manual", "missing"] as const).map((section) => {
          const manual = section === "manual";
          const matches = (group: SupplierCatalogGroup) => section === "missing"
            ? group.status === "missing"
            : group.status !== "missing" && (group.source === "manual") === manual;
          const all = groups.filter(
            matches,
          );
          const filtered = visibleGroups.filter(
            matches,
          );
          if (section === "missing" && !all.length || !filtered.length && (normalizedGroupQuery || groupScope !== "all")) return null;
          const title = section === "missing" ? "未再返回的分组" : manual ? "手动分组" : langframeDirectory ? "官网分组与应用 Key 用途" : "供应商分组";
          const renderGroup = (group: SupplierGroupRow) => (
            <SupplierGroup active={activeGroupId === group.rowId}
              onSelect={() => {
                setOpenedGroupIds(current => new Set([...current, ...(activeGroupId ? [activeGroupId] : []), group.rowId]));
                setActiveGroup(activeGroupId === group.rowId ? null : group.rowId);
              }} key={group.rowId} supplier={entry} group={group}
              searchQuery={groupNameMatches(group, normalizedGroupQuery) ? "" : normalizedGroupQuery}
              ensureSupplier={saveBasics} onConnectionsChanged={onConnectionsChanged}
              onDelete={manual && !groups.some(other => other !== group && other.id === group.id)
                ? () => requestLeave(() => void removeManualGroup(group), { ids: [`supplier-group:${entry.id}:${group.rowId}`] }) : undefined}
              deleting={busy} />
          );
          return (
            <section
              className="sm-group-section"
              aria-label={title}
              key={section}
            >
              <button
                className="sm-group-section-toggle"
                type="button"
                aria-expanded={!collapsedGroups[section]}
                onClick={() =>
                  setCollapsedGroups((value) => ({
                    ...value,
                    [section]: !value[section],
                  }))
                }
              >
                {collapsedGroups[section] ? (
                  <ChevronRight size={16} />
                ) : (
                  <ChevronDown size={16} />
                )}
                <strong>{title}</strong>
                <span className="sm-count">{filtered.length}</span>
                <span className="sm-group-section-action">
                  {collapsedGroups[section] ? "展开" : "收起"}
                </span>
              </button>
              <div hidden={collapsedGroups[section]}>
                <p className="sm-muted">
                  {section === "missing" ? "最近一次成功目录扫描未返回这些分组，保留原 Key 与历史；分组恢复后会自动回到当前列表。" : manual
                    ? "自己添加的分组；删除时一并移除该分组在本应用保存的 Key。"
                    : directoryOverview.listDescription}
                </p>
                {all.length > 24 ? <VirtualList items={filtered} itemKey={group => group.rowId} renderItem={renderGroup}
                  itemMeasurementKey={group => activeGroupId === group.rowId ? "expanded" : "collapsed"}
                  estimatedHeight={86} label={`${title}列表`} className="sm-group-virtual" resetKey={`${groupScope}:${normalizedGroupQuery}`}
                  keepMountedKeys={retainedGroupIds} /> : filtered.map(renderGroup)}
                {!filtered.length && (
                  <p className="sm-muted">
                    {all.length
                      ? "没有匹配的分组"
                      : manual
                        ? "暂无手动分组"
                        : "暂无供应商分组"}
                  </p>
                )}
              </div>
            </section>
          );
        })}
        {groups.length > 0 && visibleGroups.length === 0 && (
          <div className="sm-empty sm-group-empty" role="status">
            <Search size={27} />
            <h3>{normalizedGroupQuery ? `没有匹配“${appliedGroupQuery.trim()}”的分组或模型` : "当前范围没有分组"}</h3>
            <p>已有 {groups.length} {langframeDirectory ? "项" : "个分组"}，当前搜索条件隐藏了它们。</p>
            <button
              className="sm-button"
              type="button"
              onClick={clearGroupFilter}
            >
              显示全部分组
            </button>
          </div>
        )}
        {!groups.length && (
          <div className="sm-empty sm-group-empty">
            <Layers3 size={27} />
            <h3>
              {record?.scanStatus === "unscanned" || !record
                ? "准备好你的第一个分组"
                : "这个站点没有公开分组目录"}
            </h3>
            <p>先扫描站点，或手动填写分组名，再用 Key 读取可用模型。</p>
            <button
              className="sm-button"
              type="button"
              onClick={() => setAddGroup(true)}
            >
              <Plus size={14} /> 手动添加分组
            </button>
          </div>
        )}
      </section>
      </div>
    </div>
  );
}

function SupplierGroup({
  active, onSelect,
  supplier,
  group,
  searchQuery,
  ensureSupplier,
  onConnectionsChanged,
  onDelete,
  deleting,
}: {
  active: boolean; onSelect: () => void;
  supplier: SupplierEntry;
  group: SupplierGroupRow;
  searchQuery: string;
  ensureSupplier: () => Promise<SupplierRecord>;
  onConnectionsChanged: () => Promise<void>;
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const { requestLeave } = useSettingsLeaveGuard();
  const leaveOptions = { ids: [`supplier-group:${supplier.id}:${group.rowId}`] };
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  const [selectedConnectionId, setSelectedConnectionId] = useState("");
  const refreshControl = useRef<HTMLButtonElement>(null);
  const matchingConnections = group.connections;
  const connection =
    matchingConnections.find((item) => item.id === selectedConnectionId) ??
    matchingConnections.find((item) => item.apiKeySet) ??
    matchingConnections[0];
  const usage = "canvas" as const;
  const langframe = supplier.record?.kind === "langframe", keyUsage = langframe && isLangframeKeyUsage(group);
  const displayName = keyUsage ? langframeKeyUsageName(group) : group.id;
  return (
    <article className={`sm-group-card ${active ? "is-active" : ""}`}>
      <header className="sm-group-header">
        <div className="sm-group-identity">
          <SupplierGroupName group={group} langframe={langframe} active={active} onSelect={onSelect} />
          {!keyUsage && <span className="sm-group-stable-id" title="供应商稳定分组编号">编号 {group.supplierGroupId?.trim() ? group.supplierGroupId : "—"}</span>}
          <span
            className={`sm-badge ${group.source === "manual" ? "is-manual" : ""}`}
          >
            {group.status === "missing"
              ? "本次目录未返回（保留历史）"
              : group.savedOnly ? "已保存连接"
              : keyUsage ? "应用 Key 用途"
              : group.source === "manual"
                ? "手动分组"
                : group.source === "catalog"
                  ? "站点目录"
                  : "已保存分组"}
          </span>
          <span className="sm-group-key-status" data-configured={Boolean(connection?.apiKeySet)}>{connection?.apiKeySet ? "Key 已保存" : "Key —"}</span>
          {!keyUsage && <span className="sm-group-rate" title="后台倍率">倍率 {group.details?.rateMultiplier !== undefined ? `${group.details.rateMultiplier}×` : "—"}</span>}
          {typeof connection?.config.modelScanLastSuccessAt === "string" ? <time className="sm-group-refreshed" title={new Date(connection.config.modelScanLastSuccessAt).toLocaleString("zh-CN")} dateTime={connection.config.modelScanLastSuccessAt}>
            刷新 {new Date(connection.config.modelScanLastSuccessAt).toLocaleDateString("zh-CN", { month: "short", day: "numeric" })}
          </time> : <span className="sm-group-refreshed">刷新 —</span>}
        </div>
        {active && <button type="button" className="sm-icon" aria-label={`刷新 ${displayName} 型号`} title="刷新模型" disabled={deleting || !connection?.apiKeySet}
          onClick={() => refreshControl.current?.click()}><RefreshCw size={14} /></button>}
        {onDelete && (
          <button
            type="button"
            className="sm-button sm-delete-group"
            disabled={deleting}
            aria-label={`删除手动分组 ${group.id}`}
            title="删除分组及其保存的 Key"
            onClick={onDelete}
          >
            <Trash2 size={14} /> 删除
          </button>
        )}
      </header>
      <div hidden={!active}>
      {group.details && <section className="sm-group-details" aria-label={`${displayName} 分组说明`}>
        <div className="sm-group-details-heading">
          <strong>分组说明</strong>
          <small>来源：{group.details.source === "key-groups" ? "密钥分组页" : "模型广场"}{group.details.stale ? " · 上次读取记录" : ""}</small>
        </div>
        {group.details.description && <p className="sm-group-description">{group.details.description}</p>}
        <div className="sm-group-facts">
          {supplierGroupResolutionLabel(group.details) && <span>{supplierGroupResolutionLabel(group.details)}</span>}
          {group.details.concurrencyLimit !== undefined && <span>说明并发上限：{group.details.concurrencyLimit}</span>}
          {group.details.rpmLimit !== undefined && <span>每分钟请求上限：{group.details.rpmLimit}</span>}
          {group.details.rateMultiplier !== undefined && <span>后台倍率：{group.details.rateMultiplier}×</span>}
          {group.details.imageRateMultiplier !== undefined && <span>图片倍率：{group.details.imageRateMultiplier}×</span>}
        </div>
        {!!group.details.imagePrices?.length && <details className="sm-group-prices">
          <summary>后台分辨率标价（额度/张）</summary>
          <div className="sm-group-price-tiers">{group.details.imagePrices.map(price => {
            const unsupported = group.details!.unsupportedResolutions?.includes(price.resolution) ||
              (group.details!.exclusiveResolutions && !group.details!.supportedResolutions?.includes(price.resolution));
            return <div key={price.resolution} className={unsupported ? "is-unsupported" : ""}>
              <strong>{price.resolution}</strong><span>{price.amount}</span>
              <small>{unsupported ? "分组说明排除项" : group.details!.supportedResolutions?.includes(price.resolution) ? "分组说明列出项" : "分组标价项"}</small>
            </div>;
          })}</div>
          <p>保留后台原始标价；充值优惠和量大优惠见分组原文。</p>
        </details>}
      </section>}
      {matchingConnections.length > 0 && (
        <label className="sm-field sm-existing-connections">
          <span>已保存的连接</span>
          <select
            aria-label={`${group.id} 已保存的连接`}
            value={connection?.id}
            onChange={(event) => requestLeave(() => setSelectedConnectionId(event.target.value), leaveOptions)}
          >
            {matchingConnections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {opened && <GroupConnectionEditor
        key={`${supplier.id}:${supplier.record?.state?.sourceId ?? "legacy"}:${group.rowId}:${selectedConnectionId}`}
        supplier={supplier}
        group={group}
        searchQuery={searchQuery}
        usage={usage}
        connection={connection}
        refreshControl={refreshControl}
        ensureSupplier={ensureSupplier}
        onConnectionsChanged={onConnectionsChanged}
      />}
      </div>
    </article>
  );
}

function GroupConnectionEditor({
  supplier,
  group,
  searchQuery,
  usage,
  connection,
  refreshControl,
  ensureSupplier,
  onConnectionsChanged,
}: {
  supplier: SupplierEntry;
  group: SupplierGroupRow;
  searchQuery: string;
  usage: ProviderConnectionUsage;
  connection?: ProviderConnectionView;
  refreshControl: RefObject<HTMLButtonElement | null>;
  ensureSupplier: () => Promise<SupplierRecord>;
  onConnectionsChanged: () => Promise<void>;
}) {
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [referenceHosting, setReferenceHosting] = useState(connection?.config.referenceImageHosting === "litterbox-24h");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [sourceSelection, setSourceSelection] = useState<{ query: string; source: string }>();
  const setModelSource = (source: string) => setSourceSelection({ query: searchQuery, source });
  const [kindFilter, setKindFilter] = useState<"all" | ModelKind>("all");
  const [stateFilter, setStateFilter] = useState("all");
  const [expanded, setExpanded] = useState(true);
  const [addingModel, setAddingModel] = useState(false);
  const [modelId, setModelId] = useState("");
  const [capability, setCapability] = useState<"image" | "video">("image");
  const [protocol, setProtocol] = useState<SupplierModelProtocol>(
    connection?.config.protocol === "responses"
      ? "responses"
      : connection?.config.protocol === "gemini"
        ? "gemini"
        : "openai-images",
  );
  const [models, setModels] = useState<ModelDescriptor[]>(() =>
    savedModels(connection),
  );
  const [modelStatus, setModelStatus] = useState(() => modelInventoryScanStatus(connection?.config ?? {}));
  const [defaultModel, setDefaultModel] = useState(
    typeof connection?.config.defaultModel === "string"
      ? connection.config.defaultModel
      : "",
  );
  
  const alive = useRef(true);
  const savedDefault = typeof connection?.config.defaultModel === "string" ? connection.config.defaultModel : "";
  const defaultModelValue = defaultModel === savedDefault ? savedDefault : defaultModel.trim();
  const savedHosting = connection?.config.referenceImageHosting === "litterbox-24h";
  const dirty = Boolean(apiKey || defaultModel !== savedDefault || referenceHosting !== savedHosting || (addingModel && modelId));
  useSettingsDraft({ id: `supplier-group:${supplier.id}:${group.rowId}`, label: `${supplier.name} / ${group.id} / ${connection?.name ?? "新连接"}`, dirty, busy, onDiscard: () => {
    setApiKey(""); setShowKey(false); setDefaultModel(savedDefault); setReferenceHosting(savedHosting); setModelId(""); setAddingModel(false);
  } });
  const requestRevision = useRef(0);
  const latestConnection = useRef(connection);
  useEffect(() => {
    latestConnection.current = connection;
  }, [connection]);
  const draft = connection
    ? undefined
    : supplierConnectionDraft(
        supplier.supplierKey,
        group,
        usage,
        supplier.apiUrl || supplier.siteUrl,
      );
  const provider = connection?.provider ?? draft!.provider;
  const capabilities = manualModelCapabilities(
    provider,
    usage,
    connection?.config ?? draft?.config,
  ).filter((kind): kind is "image" | "video" => kind === "image" || kind === "video");
  const effectiveCapability = capabilities.includes(capability)
    ? capability
    : (capabilities[0] ?? capability);
  const protocols = manualModelProtocols(
    provider,
    usage,
    connection?.config ?? draft?.config,
    effectiveCapability,
  );
  const effectiveProtocol = protocols.includes(protocol)
    ? protocol
    : (protocols[0] ?? protocol);
  const modelInScope = (model: ModelProductScopeFacts) => catalogModelVisible(model,
    connectionModelScopeIdentity(connection ?? { config: draft?.config }, model.id, group.id), { audioVisible: false });
  const needsScopeReview = (model: ModelProductScopeFacts) => classifyModelProductScope(model,
    connectionModelScopeIdentity(connection ?? { config: draft?.config }, model.id, group.id)).needsReview;
  // Views may omit text rows, but editing a manual list must preserve the raw
  // saved rows (including legacy fields) rather than persist the filtered view.
  const rawManualModels = Array.isArray(connection?.config.manualModels) ? connection.config.manualModels : [];
  const manualModels = manualCatalogViews(connection);
  const modelReadVersion = JSON.stringify([connection?.credentialEpoch, connection?.config.modelScanCheckedAt,
    connection?.config.modelScanRequestId, connection?.config.modelScanComplete, modelInventoryScanStatus(connection?.config ?? {})]);
  const verificationRevision = useSupplierVerificationRevision(expanded && typeof connection?.config.supplierId === "string" ? connection.config.supplierId : undefined);
  const connectionId = connection?.id;
  const modelSnapshotVersion = `${connectionId ?? ""}:${modelReadVersion}`;
  const [displayedModelVersion, setDisplayedModelVersion] = useState(modelSnapshotVersion);
  if (displayedModelVersion !== modelSnapshotVersion) {
    setDisplayedModelVersion(modelSnapshotVersion);
    setModels(savedModels(connection));
    setModelStatus(modelInventoryScanStatus(connection?.config ?? {}));
    setMessage("");
    setFailed(false);
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      requestRevision.current += 1;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (!connectionId || !expanded) return;
    const revision = requestRevision.current;
    void readSupplierModels(connectionId, false, { cachedOnly: true })
      .then(({ models: items, status, checkedAt }) => {
        if (!alive.current || cancelled || revision !== requestRevision.current) return;
        const config = latestConnection.current?.config ?? {};
        if (checkedAt && typeof config.modelScanCheckedAt === "string" &&
          Date.parse(checkedAt) < Date.parse(config.modelScanCheckedAt)) return;
        setModels(items);
        setModelStatus(status ?? modelInventoryScanStatus(config));
      })
      .catch((error: unknown) => {
        if (!alive.current || cancelled || revision !== requestRevision.current) return;
        setFailed(true);
        setModelStatus(latestConnection.current?.config.modelScanStatus === "unauthorized" ? "unauthorized" : "failed");
        setMessage(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [connectionId, expanded, modelReadVersion, verificationRevision]);

  async function persist(
    extra?: Record<string, unknown> | ((current: ProviderConnectionView | undefined) => Record<string, unknown>),
  ): Promise<ProviderConnectionView> {
    validateDefaultModel();
    const parent = supplier.record ?? (await ensureSupplier());
    const current = latestConnection.current;
    const key = apiKey.trim();
    if (!current?.apiKeySet && !key)
      throw new Error("请填写此分组的 API Key。");
    const config: Record<string, unknown> = current
      ? { ...current.config }
      : supplierConnectionDraft(
          parent.supplierKey,
          group,
          usage,
          parent.apiUrl || parent.siteUrl,
        ).config;
    Object.assign(config, {
      supplierId: parent.id,
      supplierSourceId: parent.state?.sourceId,
      supplierKey: parent.supplierKey,
      usage,
      ...(usage === "canvas" && provider === "rest" ? { referenceImageHosting: referenceHosting ? "litterbox-24h" : "disabled" } : {}),
      defaultModel:
        defaultModelValue || (!current ? (config.defaultModel ?? "") : ""),
      ...(typeof extra === "function" ? extra(current) : extra),
    });
    
    const saved = await saveConnection({
      id: current?.id,
      name:
        current?.name ??
        `${parent.name} · ${group.id}`,
      provider,
      apiKey: key || undefined,
      config,
    });
    latestConnection.current = saved;
    if (key) {
      setModels(savedModels(saved));
      setModelStatus(
        typeof saved.config.modelScanStatus === "string"
          ? saved.config.modelScanStatus
          : "unscanned",
      );
    }
    setApiKey("");
    setDefaultModel(
      typeof saved.config.defaultModel === "string"
        ? saved.config.defaultModel
        : "",
    );
    await onConnectionsChanged();
    return saved;
  }

  async function runAction(action: "save" | "default" | "test" | "refresh" | "hosting") {
    setBusy(true);
    setMessage("");
    setFailed(false);
    const revision = ++requestRevision.current;
    try {
      if (action === "default") {
        const existing = latestConnection.current;
        if (!existing) throw new Error("请先保存连接。");
        validateDefaultModel();
        const saved = await saveConnection({ id: existing.id, name: existing.name, provider: existing.provider,
          config: { ...existing.config, defaultModel: defaultModelValue } });
        latestConnection.current = saved;
        setDefaultModel(String(saved.config.defaultModel ?? ""));
        await onConnectionsChanged();
        if (alive.current) setMessage("默认模型已保存。");
        return;
      }
      if (action === "hosting" && latestConnection.current) {
        latestConnection.current = await saveReferenceImageHosting(latestConnection.current.id, referenceHosting);
        await onConnectionsChanged();
        if (alive.current) setMessage(referenceHosting ? "参考图临时链接已启用，仅在你运行需要公网链接的模型时上传。" : "参考图临时链接已关闭。");
        return;
      }
      const saving = action === "save" || action === "hosting" || Boolean(apiKey.trim()) || !latestConnection.current;
      const current = saving ? await persist() : latestConnection.current!;
      if (action === "hosting") {
        if (alive.current) setMessage(referenceHosting ? "参考图临时链接已启用，仅在你运行需要公网链接的模型时上传。" : "参考图临时链接已关闭。");
        return;
      }
      if (!current.apiKeySet) throw new Error("请先保存此分组的 Key。");
      if (saving && current.verificationScheduled) {
        if (!alive.current || revision !== requestRevision.current) return;
        setExpanded(true);
        setMessage("Key 已保存，正在读取模型与价格。可在「核验记录」查看计划。");
        return;
      }
      const result = await testConnectionDetails(current.id);
      await onConnectionsChanged();
      if (!alive.current || revision !== requestRevision.current) return;
      setModels(result.models);
      setModelStatus(
        result.status ?? (result.models.length ? "live" : "empty"),
      );
      setExpanded(true);
      setMessage(inventoryReadSummary(result.status, result.models.length, result.rawModelCount));
    } catch (error) {
      if (alive.current && revision === requestRevision.current) {
        if (action === "save" || action === "test" || action === "refresh") {
          try { await onConnectionsChanged(); } catch { /* Keep the original scan failure visible. */ }
        }
        setFailed(true);
        if (action === "save" || action === "test" || action === "refresh") setModelStatus(
          error instanceof Error && "httpStatus" in error && [401, 403].includes(Number(error.httpStatus)) ? "unauthorized" : "failed",
        );
        setMessage(errorMessage(error, apiKey));
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function addManualModel() {
    const id = modelId.trim();
    if (!id) {
      setFailed(true);
      setMessage("请输入供应商提供的准确模型 ID。");
      return;
    }
    if (
      !protocols.includes(effectiveProtocol) ||
      !capabilities.includes(effectiveCapability)
    ) {
      setFailed(true);
      setMessage("此连接不支持所选协议，请选择该分组支持的协议或刷新模型目录。");
      return;
    }
    if (rawManualModels.some(model => model && typeof model === "object" && model.id === id)) {
      setFailed(true);
      setMessage("这个模型已经手动添加。");
      return;
    }
    setBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const manual: ManualSupplierModel = {
        id,
        name: id,
        capability: effectiveCapability,
        protocol: effectiveProtocol,
      };
      await persist(current => {
        const saved = Array.isArray(current?.config.manualModels) ? current.config.manualModels : [];
        if (saved.some(model => model && typeof model === "object" && model.id === id)) throw new Error("这个模型已经手动添加。");
        return { manualModels: [...saved, manual] };
      });
      if (!alive.current) return;
      setModelId("");
      setAddingModel(false);
      setModelSource("manual");
      setExpanded(true);
      setMessage(
        "模型已手动添加，标记为未验证。模型 ID 与能力是否可用以实际调用结果为准。",
      );
    } catch (error) {
      if (alive.current) {
        setFailed(true);
        setMessage(errorMessage(error, apiKey));
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const grantedIds = Array.isArray(connection?.config.scannedModelIds)
    ? connection.config.scannedModelIds
    : [];
  const mediaModels = models.filter(modelInScope);
  const actualModels = mediaModels.filter(model => model.metadata?.catalogMembershipVerified !== false &&
    (grantedIds.includes(model.id) || (model.metadata?.manual !== true && model.metadata?.source !== "manual"))
  ).map(normalizeTk1688CnyModel);
  const savedModelFacts = new Map(savedModels(connection).map(model => [model.id, model]));
  const retained = retainedKeyModels(mediaModels, connection?.config.modelScanPendingBaseline)
    .filter(model => modelInScope(savedModelFacts.get(model.id) ?? model));
  const removedModels = inventoryModels(connection?.config.modelRemovedModels)
    .filter(model => modelInScope(savedModelFacts.get(model.id) ?? model));
  const defaultModelChoices = [...new Set([...actualModels, ...manualModels].map(model => model.id))];
  const retainedDefaultMissing = Boolean(defaultModel && !defaultModelChoices.includes(defaultModel));
  function validateDefaultModel() {
    if (defaultModelValue && defaultModelValue !== savedDefault && !defaultModelChoices.includes(defaultModelValue))
      throw new Error("请从当前图片或视频目录选择默认模型，或选择不设默认模型。");
  }
  const visibleCatalog = group.models;
  const realScan = modelStatus === "live" || modelStatus === "empty";
  const currentCatalog = group.status !== "missing" && !group.details?.stale && supplier.record?.scanStatus === "live";
  const completeDirectoryComparison = modelStatus === "live" && connection?.config.modelScanComplete === true &&
    actualModels.length > 0 && !retained.length;
  const directoryDiff = supplierModelDirectoryDiff(actualModels, visibleCatalog.filter(model => !model.metadata?.supplierCatalogModelStale));
  const returnedIds = new Set(actualModels.map(model => model.id));
  const modelCount = realScan ? supplierModelCount(actualModels) : "0";
  const keyCheckedAt = modelInventoryLastSuccessAt(connection?.config ?? {});
  const sources = { actual: actualModels, catalog: visibleCatalog, manual: manualModels, missing: removedModels, retained };
  const matchingSource = searchQuery && Object.entries(sources).find(([, items]) => items.some(model => matchesModelText(model, searchQuery)))?.[0];
  const modelSource = sourceSelection?.query === searchQuery && (sourceSelection.source !== "retained" || retained.length)
    ? sourceSelection.source : matchingSource || (!connection?.apiKeySet && visibleCatalog.length ? "catalog" : "actual");
  return (
    <form
      className="sm-group-body"
      autoComplete="off"
      onSubmit={(event) => event.preventDefault()}
    >
      {dirty && <p className="sm-draft-note">有未保存的配置</p>}
      <div className="sm-key-row">
        <label className="sm-key-field">
          <ShieldCheck size={15} />
          <input
            type={showKey ? "text" : "password"}
            value={apiKey}
            name={`supplier-api-key-${supplier.id}-${group.id}-${connection?.id ?? "new"}`}
            autoComplete="new-password"
            spellCheck={false}
            placeholder={
              connection?.apiKeySet
                ? connection.config.accountKeyImportedAt ? "已从站点自动填入 · 留空保留原 Key" : "Key 已加密保存 · 留空保留原 Key"
                : "粘贴此分组的 API Key"
            }
            aria-label={`${group.id} API Key`}
            onChange={(event) => setApiKey(event.target.value)}
            disabled={busy}
          />
          <button
            className="sm-icon"
            type="button"
            aria-label={showKey ? "隐藏新输入的 Key" : "显示新输入的 Key"}
            onClick={() => setShowKey((value) => !value)}
          >
            {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </label>
        <button
          className="sm-button"
          type="button"
          onClick={() => void runAction("save")}
          disabled={busy}
        >
          {busy ? (
            <LoaderCircle className="sm-spin" size={13} />
          ) : (
            <Check size={13} />
          )}
          保存
        </button>
        <button
          className="sm-button sm-primary-soft"
          type="button"
          onClick={() => void runAction("test")}
          disabled={busy || (!connection?.apiKeySet && !apiKey.trim())}
        >
          测试并读取
        </button>
      </div>
      <div className="sm-key-meta">
        <span className={connection?.apiKeySet ? "sm-key-saved" : ""}>
          {connection?.apiKeySet ? connection.config.accountKeyImportedAt ? "● 已从站点同步 Key" : "● 已配置独立 Key" : "○ 尚未配置 Key"}
        </span>
        <span>
          图片与视频按模型能力共用
        </span>
        {connection?.provider && <span>接口：{connection.provider}</span>}
        <span>{modelInventoryStatusLabel(modelStatus, connection?.config)}</span>
        {typeof connection?.config.modelScanCheckedAt === "string" && <span>最近尝试：{new Date(connection.config.modelScanCheckedAt).toLocaleString()}</span>}
        {modelInventoryLastSuccessAt(connection?.config ?? {}) && <span>目录成功更新：{new Date(modelInventoryLastSuccessAt(connection?.config ?? {})!).toLocaleString()}</span>}
      </div>
      <p className="sm-action-hint">保存 Key 后自动读取目录。测试与刷新只查询资料。</p>
      {usage === "canvas" && provider === "rest" && <div className="sm-reference-hosting">
        <label><input type="checkbox" aria-label="参考图临时链接" checked={referenceHosting} disabled={busy} onChange={event => setReferenceHosting(event.target.checked)} /> 参考图临时链接</label>
        <p>仅在接口需要公网链接时，将参考图片上传到 <a href="https://litterbox.catbox.moe/" target="_blank" rel="noreferrer">Litterbox 临时图床</a>，设置 24 小时过期。无需账号；链接持有者可访问图片。此设置仅对当前分组生效。</p>
        <button className="sm-button" type="button" disabled={busy || (!connection?.apiKeySet && !apiKey.trim())} onClick={() => void runAction("hosting")}>保存链接设置</button>
      </div>}
      {message && (
        <p className={`sm-notice ${failed ? "is-error" : ""}`} role="status">
          {message}
        </p>
      )}
      {connection?.apiKeySet &&
        typeof connection.config.disabledReason === "string" && (
          <p className="sm-notice" role="status">
            Key 已保存。{connection.config.disabledReason}
          </p>
        )}
      <div className="sm-model-toolbar">
        <button
          type="button"
          className="sm-model-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          模型清单{" "}
          <span>
            {realScan ? `Key 结果 ${modelCount}` : "本次 Key 目录：—"}
            {manualModels.length ? ` · 手动 ${manualModels.length}` : ""}
          </span>
        </button>
        <div className="sm-actions">
          <button
            className="sm-text-button"
            type="button"
            ref={refreshControl}
            onClick={() => void runAction("refresh")}
            disabled={busy || (!connection?.apiKeySet && !apiKey.trim())}
          >
            <RefreshCw size={12} /> 刷新模型
          </button>
          <button
            className="sm-text-button"
            type="button"
            onClick={() => {
              setAddingModel((value) => !value);
              setExpanded(true);
            }}
            disabled={busy}
          >
            <Plus size={12} /> 手动添加模型
          </button>
        </div>
      </div>
      {group.source !== "manual" && !isLangframeKeyUsage(group) && <DirectoryComparisonStats catalog={currentCatalog ? directoryDiff.catalogCount : "—"}
        keyCount={realScan ? directoryDiff.keyCount : "—"} shared={currentCatalog && modelStatus === "live" ? directoryDiff.sharedCount : "—"}
        catalogOnly={currentCatalog && completeDirectoryComparison ? directoryDiff.catalogOnlyIds.length : "—"} />}
      {addingModel && (
        <div className="sm-manual-model-form">
          {protocols.length ? (
            <>
              <div className="sm-form-grid">
                <label className="sm-field">
                  <span>准确模型 ID</span>
                  <input
                    autoFocus
                    value={modelId}
                    onChange={(event) => setModelId(event.target.value)}
                    placeholder="完整粘贴供应商的模型 ID"
                    spellCheck={false}
                    disabled={busy}
                  />
                </label>
                <label className="sm-field">
                  <span>能力类型</span>
                  <select
                    value={effectiveCapability}
                    onChange={(event) =>
                      setCapability(
                        event.target.value as "image" | "video",
                      )
                    }
                    disabled={busy}
                  >
                    {capabilities.map((value) => (
                      <option key={value} value={value}>
                        {CAPABILITY_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm-field">
                  <span>调用协议</span>
                  <select
                    value={effectiveProtocol}
                    onChange={(event) =>
                      setProtocol(event.target.value as SupplierModelProtocol)
                    }
                    disabled={busy}
                  >
                    {protocols.map((value) => (
                      <option key={value} value={value}>
                        {PROTOCOL_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="sm-actions">
                <button
                  className="sm-button sm-primary"
                  type="button"
                  onClick={() => void addManualModel()}
                  disabled={busy}
                >
                  保存为未验证模型
                </button>
                <button
                  className="sm-button sm-quiet"
                  type="button"
                  onClick={() => setAddingModel(false)}
                  disabled={busy}
                >
                  取消
                </button>
              </div>
              <p className="sm-muted">
                {provider === "rest"
                  ? "复用当前连接已配置的协议。模型 ID 须在连接器目录内，图片与视频能力分别验证。"
                  : "模型绑定当前连接的 Key。仅支持图片和视频，调用方式沿用已配置的协议。"}
              </p>
            </>
          ) : (
            <div className="sm-notice">
              此连接使用专用协议，模型与调用方式沿用已保存配置。可刷新目录获取当前模型。
            </div>
          )}
        </div>
      )}
      {expanded && (
        <div className="sm-model-lists" data-source={modelSource}>
          <div className="sm-model-freshness sm-model-freshness-rows">
            <span>{keyCheckedAt ? `Key 上次成功 ${new Date(keyCheckedAt).toLocaleString("zh-CN")}` : "Key 尚无成功记录"}</span>
            {connection?.apiKeySet && !completeDirectoryComparison && <span>本次未取得完整清单，保留历史记录</span>}
          </div>
          <div className="sm-model-filters">
            <label>模型来源 <select aria-label={`${group.id} 模型来源`} value={modelSource} onChange={event => setModelSource(event.target.value)}>
              <option value="actual">Key 模型（{supplierModelCount(actualModels)}）</option>
              <option value="catalog">{group.source === "manual" ? "手动目录" : isLangframeKeyUsage(group) ? "应用 Key 用途" : "官网目录"}（{supplierModelCount(visibleCatalog)}）</option>
              <option value="missing">Key 未再返回（{supplierModelCount(removedModels)}）</option>
              {retained.length > 0 && <option value="retained">Key 历史记录（{supplierModelCount(retained)}）</option>}
              <option value="manual">手动添加（{manualModels.length}）</option>
            </select></label>
            <label>类型 <select aria-label={`${group.id} 模型类型`} value={kindFilter} onChange={event => setKindFilter(event.target.value as "all" | ModelKind)}><option value="all">全部类型</option><option value="image">图片</option><option value="video">视频</option></select></label>
            <label>状态 <select aria-label={`${group.id} 模型状态`} value={stateFilter} onChange={event => setStateFilter(event.target.value)}><option value="all">全部状态</option><option value="runnable">目录与协议已确认</option><option value="verified">已实测</option></select></label>
            {(kindFilter !== "all" || stateFilter !== "all") && <button type="button" className="sm-text-button" onClick={() => { setKindFilter("all"); setStateFilter("all"); }}>清除类型与状态筛选</button>}
          </div>
          <ModelList
            key={`actual:${searchQuery}:${kindFilter}:${stateFilter}`}
            source="actual"
            active={modelSource === "actual"} searchQuery={searchQuery} kindFilter={kindFilter} stateFilter={stateFilter}
            title="Key 实际读取"
            badge={
              realScan
                ? modelStatus === "empty"
                  ? "成功 · 空列表"
                  : completeDirectoryComparison ? "已读取" : "部分读取"
                : actualModels.length
                  ? "上次目录记录"
                  : "本次目录：—"
            }
            models={actualModels.map((model) => ({
              id: model.id,
              name: cleanModelDisplayName(model.name, model.metadata?.priceLabel),
              description: model.description,
              metadata: model.metadata,
              capability: "other",
              kinds: descriptorKinds(model),
              runnable: modelStatus === "live" && model.metadata?.canvasRunnable !== false && model.operations.length > 0,
              verified: typeof model.metadata?.imageCapabilitiesVerifiedAt === "string",
              priceLabel: modelPickerPriceData(model),
              descriptor: model,
              scopeReview: needsScopeReview(model),
              interfaceLabel: typeof model.metadata?.autoInterfaceLabel === "string" ? model.metadata.autoInterfaceLabel : undefined,
              availability: { ...modelPickerInventoryFact(model, modelStatus, typeof connection?.config.modelScanComplete === "boolean" ? connection.config.modelScanComplete : undefined),
                facts: [
                  { label: "扫描状态", value: modelStatus },
                  ...(typeof connection?.config.modelScanComplete === "boolean" ? [{ label: "完整目录", value: String(connection.config.modelScanComplete) }] : []),
                  { label: "协议", value: inventoryFactValue(model.metadata?.protocol), identifier: "token" as const },
                  { label: "提交接口", value: inventoryFactValue(model.metadata?.endpointPath), identifier: "path" as const },
                  ...(inventoryFactValue(model.metadata?.imageCapabilitiesVerifiedAt) !== "—" && inventoryFactValue(model.metadata?.imageCapabilitiesVerifiedAt) !== "" ? [{ label: "图片实测时间", value: inventoryFactValue(model.metadata?.imageCapabilitiesVerifiedAt) }] : []),
                ],
              },
              added: completeDirectoryComparison && Array.isArray(connection?.config.modelAddedIds) && connection.config.modelAddedIds.includes(model.id),
            }))}
            empty={
              realScan
                ? modelStatus === "empty" ? "这把 Key 最近一次成功读取返回 0 个型号。" : "本次读取成功，当前范围没有可显示的图片或视频型号；旧记录仍保留。"
                : "保存 Key 后测试或刷新，读取这把 Key 的实际模型。"
            }
          />
          <ModelList
            key={`missing:${searchQuery}:${kindFilter}:${stateFilter}`}
            source="missing"
            active={modelSource === "missing"} searchQuery={searchQuery} kindFilter={kindFilter} stateFilter={stateFilter}
            title="历史差异记录"
            badge="保留上次记录"
            models={removedModels.map(model => ({
              ...model, capability: "other", scopeReview: needsScopeReview(model), kinds: descriptorKinds({ ...model, operations: [] }), availability: {
                label: `本次返回：${realScan && returnedIds.has(model.id) ? "1" : completeDirectoryComparison ? "0" : "—"}`,
                tone: "unknown",
                detail: `历史目录差异保留记录。当前扫描状态：${modelStatus}；完整目录：${connection?.config.modelScanComplete ?? "—"}。`,
                facts: [{ label: "记录范围", value: "历史目录差异保留记录" }, { label: "当前扫描状态", value: modelStatus },
                  { label: "完整目录", value: String(connection?.config.modelScanComplete ?? "—") }],
              },
            }))}
            empty=""
          />
          {retained.length > 0 && <ModelList
            key={`retained:${searchQuery}:${kindFilter}:${stateFilter}`} source="retained" active={modelSource === "retained"}
            searchQuery={searchQuery} kindFilter={kindFilter} stateFilter={stateFilter} title="Key 历史记录" badge="仅供查看"
            models={retained.map(model => ({ id: model.id, name: model.name, capability: "other", scopeReview: needsScopeReview(model), kinds: descriptorKinds(model),
              availability: { label: "上次目录记录", tone: "unknown", detail: "本次尚未取得该型号的 Key 目录记录。" } }))}
            empty=""
          />}
            <ModelList
              key={`catalog:${searchQuery}:${kindFilter}:${stateFilter}`}
              source="catalog"
              active={modelSource === "catalog"} searchQuery={searchQuery} kindFilter={kindFilter} stateFilter={stateFilter}
              title={group.source === "manual" ? "手动目录" : "站点目录"}
              badge={group.source === "manual" ? "手动记录" : currentCatalog ? "官网目录" : "上次目录记录"}
              models={visibleCatalog.map(model => ({ ...model, scopeReview: needsScopeReview(model), runnable: false, verified: false, availability: {
                label: !currentCatalog || model.metadata?.supplierCatalogModelStale ? "上次目录记录" :
                  modelStatus === "live" && returnedIds.has(model.id) ? "Key 返回：1" : completeDirectoryComparison ? "当前 Key 返回：0" : "本次 Key 目录：—",
                tone: "unknown", detail: "官网目录与当前 Key 返回结果分别记录；目录缺失不等于无权限，实际调用仍需对应协议。",
              } }))}
              empty="目录未提供对应模型。"
            />
          <ModelList
            key={`manual:${searchQuery}:${kindFilter}:${stateFilter}`}
            source="manual"
            active={modelSource === "manual"} searchQuery={searchQuery} kindFilter={kindFilter} stateFilter={stateFilter}
            title="手动添加"
            badge="手动记录"
            models={manualModels.map(model => ({ ...model, scopeReview: needsScopeReview(model), availability: { label: "手动记录", tone: "unknown", detail: "来源：用户手动添加的完整型号 ID。" } }))}
            empty="没有手动模型。扫描不到时可填写准确模型 ID。"
          />
          {connection && (
            <label className="sm-field sm-default-model">
              <span>
                默认模型 ID <small>可留空，在创作时选择</small>
              </span>
              <div className="sm-default-model-row">
                <select
                  aria-label={`${group.id} 默认模型`}
                  value={defaultModel}
                  onChange={(event) => setDefaultModel(event.target.value)}
                  disabled={busy}
                >
                  <option value="">不设默认模型，在创作时选择</option>
                  {retainedDefaultMissing && <option value={defaultModel} disabled>{defaultModel} · 原选择不在当前图片/视频目录</option>}
                  {defaultModelChoices.map(id => <option key={id} value={id}>{id}</option>)}
                </select>
                <button
                  className="sm-button"
                  type="button"
                  onClick={() => void runAction("default")}
                  disabled={busy}
                >
                  保存默认
                </button>
              </div>
            </label>
          )}
        </div>
      )}
    </form>
  );
}

type SupplierModelListItem = SupplierCatalogModel & {
  descriptor?: ModelDescriptor;
  scopeReview?: boolean;
  description?: string;
  kinds?: ModelKind[];
  runnable?: boolean;
  verified?: boolean;
  availability?: { label: string; tone: string; detail: string; facts?: InformationItem[] };
  added?: boolean;
  qualityLabel?: string;
  interfaceLabel?: string;
};

function supplierModelCount(models: readonly Tk1688DisplayModel[], grouped = false): string {
  const groups = groupTk1688Models(models);
  if (!groups.length && !grouped) return String(models.length);
  const ordinaryCount = models.filter(model => !tk1688ModelFamily(model)).length;
  const merchantCount = groups.reduce((count, group) => count + group.merchants.length, 0);
  return `${groups.length + ordinaryCount} 个基础型号 · ${merchantCount} 条商家渠道`;
}

export function SupplierModelRow({ model, route = false }: { model: SupplierModelListItem; route?: boolean }) {
  const routeSummary = route ? tk1688RouteSummary(model) : undefined;
  const priceModel = model.descriptor ?? catalogPriceDescriptor({ ...model, id: model.id, name: model.name ?? model.id, operations: [],
    metadata: { ...model.metadata, priceLabel: supplierCatalogDisplayPrice(model),
      ...(model.metadata?.supplierCatalogModelStale === true ? { priceStatus: "partial" } : {}) } });
  const sources = [
    ["型号文档", model.metadata?.documentationUrl ?? model.metadata?.docsUrl ?? model.descriptor?.metadata?.documentationUrl ?? model.descriptor?.metadata?.docsUrl],
    ["报价来源", priceModel.pricing?.sourceUrl ?? model.metadata?.priceSourceUrl],
  ].flatMap(([label, raw]) => {
    if (typeof raw !== "string") return [];
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && !url.username && !url.password && ![...url.searchParams.keys()].some(key => /^(?:api[_-]?key|access[_-]?token|token|signature|x-amz-signature)$/iu.test(key)) ? [{ label: String(label), href: url.href }] : [];
    } catch { return []; }
  }).filter((item, index, all) => all.findIndex(other => item.href === other.href) === index);
  return (
    <div className={`sm-model-item${route ? " sm-model-route" : ""}`}>
      <div className="sm-model-name">
        <strong title={route ? tk1688RouteLabel(model) : cleanModelDisplayName(model.name ?? model.id, model.priceLabel)}>{route ? tk1688RouteLabel(model) : cleanModelDisplayName(model.name ?? model.id, model.priceLabel)}</strong>
        <code title={model.id}>{model.id}</code>
      </div>
      <div className="sm-model-facts">
        {model.scopeReview && <span className="sm-model-state is-unknown" title="输出资料尚不完整或存在冲突，保留原记录；提交仍按当前 Key 与操作规则校验。">输出资料待核对</span>}
        {model.added && <span className="sm-model-state is-ok">新增</span>}
        {model.availability && <span className={`sm-model-state is-${model.availability.tone}`} title={model.availability.detail}>{model.availability.label === "可用" ? "目录已确认" : model.availability.label}</span>}
        <span>
          {supplierModelDisplayKinds(model).map(kind => CAPABILITY_LABELS[kind]).join(" / ")}
        </span>
        {model.protocol && model.protocol !== "unknown" && <small>{PROTOCOL_LABELS[model.protocol]}</small>}
        {model.qualityLabel && <small title={model.availability?.detail}>{model.qualityLabel}</small>}
        {model.interfaceLabel && <small className="sm-model-interface">{model.interfaceLabel}</small>}
        {(model.availability || sources.length > 0) && <details className="sm-model-evidence"><summary>查看依据</summary>
          {model.availability?.facts ? <InformationGrid items={model.availability.facts} label="目录与调用依据" /> : model.availability && <p>{model.availability.detail}</p>}
          {sources.length > 0 && <div className="sm-model-source-links">{sources.map(source =>
            <a key={source.href} href={source.href} target="_blank" rel="noreferrer">{source.label}</a>)}</div>}
        </details>}
      </div>
      <div className="sm-model-price"><ModelPriceCompact model={priceModel} /></div>
      <div className="sm-model-price-evidence">
        {modelPickerPriceData(priceModel) !== "—" && <details className="sm-model-price-details"><summary>价格明细</summary><ModelPriceTable model={priceModel} /></details>}
        <ModelPriceEvidence model={priceModel} />
      </div>
      {routeSummary && <p className="sm-model-route-summary">{routeSummary}</p>}
    </div>
  );
}

function Tk1688ModelCard({
  group,
  allRoutes,
  searchQuery,
}: {
  group: ReturnType<typeof groupTk1688Models<SupplierModelListItem>>[number];
  allRoutes: ReturnType<typeof groupTk1688Models<SupplierModelListItem>>[number];
  searchQuery: string;
}) {
  const [expanded, setExpanded] = useState(Boolean(searchQuery.trim()));
  const kinds = [...new Set(group.models.flatMap(supplierModelDisplayKinds))];
  return (
    <div className="sm-model-family">
      <button
        type="button"
        className="sm-model-family-toggle"
        aria-expanded={expanded}
        aria-label={`${expanded ? "收起" : "展开"} ${group.id} 的商家渠道`}
        onClick={() => setExpanded(value => !value)}
      >
        {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        <span className="sm-model-family-name">
          <strong>{group.id}</strong>
          <span>{allRoutes.smart ? "自动路由 · " : ""}{allRoutes.merchants.length} 条商家渠道{group.models.length !== allRoutes.models.length && ` · ${group.models.length} / ${allRoutes.models.length} 条路线符合筛选`}</span>
        </span>
        {kinds.length > 0 && <span className="sm-model-family-kinds">{kinds.map(kind => CAPABILITY_LABELS[kind]).join(" / ")}</span>}
        <span className="sm-model-family-action">{expanded ? "收起路线" : "查看路线"}</span>
      </button>
      {expanded && <div className="sm-model-family-routes">
        <div className="sm-model-columns" aria-hidden="true"><span>路由 / 完整 ID</span><span>状态与能力</span><span>参考标价</span></div>
        {group.models.map(model => <SupplierModelRow key={model.id} model={model} route />)}
      </div>}
    </div>
  );
}

function ModelList({
  source,
  title,
  badge,
  models,
  empty,
  active, searchQuery, kindFilter, stateFilter,
}: {
  source: "actual" | "missing" | "catalog" | "manual" | "retained";
  title: string;
  badge: string;
  models: readonly SupplierModelListItem[];
  empty: string;
  active: boolean; searchQuery: string; kindFilter: "all" | ModelKind; stateFilter: string;
}) {
  const [page, setPage] = useState(0);
  if (!active) return null;
  const filtered = models.filter(model => matchesModelText(model, searchQuery) &&
    (kindFilter === "all" || (model.kinds ?? [model.capability]).includes(kindFilter)) &&
    (stateFilter === "all" || (stateFilter === "verified" ? model.verified : model.runnable)));
  const groups = groupTk1688Models(models);
  const filteredGroups = groupTk1688Models(filtered);
  const ordinaryRows = filtered.filter(model => !tk1688ModelFamily(model));
  const rowCount = groups.length ? filteredGroups.length + ordinaryRows.length : filtered.length;
  const pages = Math.max(1, Math.ceil(rowCount / 50));
  const currentPage = Math.min(page, pages - 1);
  const start = currentPage * 50;
  const rows = groups.length ? ordinaryRows.slice(Math.max(0, start - filteredGroups.length), Math.max(0, start + 50 - filteredGroups.length)) : filtered.slice(start, start + 50);
  const familyRows = filteredGroups.slice(start, start + 50);
  return (
    <section className="sm-model-section" data-source={source}>
      <div className="sm-model-section-title">
        <strong>{title}</strong>
        <span>{groups.length ? `${supplierModelCount(filtered, true)}${filtered.length === models.length ? "" : `（全部 ${supplierModelCount(models)}）`}` : filtered.length === models.length ? `${models.length} 个` : `${filtered.length} / ${models.length} 个`}</span>
        <small>{badge}</small>
      </div>
      {groups.length > 0 && <p className="sm-model-route-guide">先按基础型号浏览，展开后比较自动路由与商家渠道。各渠道的能力和参考报价分别显示。</p>}
      {rows.length || familyRows.length ? (
        <>
          {familyRows.length > 0 && <div className="sm-model-families">
            {familyRows.map(group => <Tk1688ModelCard key={group.id} group={group} allRoutes={groups.find(item => item.id === group.id)!} searchQuery={searchQuery} />)}
          </div>}
          {rows.length > 0 && <div className="sm-model-items">
            <div className="sm-model-columns" aria-hidden="true"><span>模型 / ID</span><span>状态与能力</span><span>参考标价</span></div>
            {rows.length > 20 ? <VirtualList items={rows} itemKey={model => model.id} renderItem={model => <SupplierModelRow model={model} />}
              estimatedHeight={76} label={`${title}型号列表`} className="sm-model-virtual" resetKey={String(currentPage)} />
              : rows.map(model => <SupplierModelRow key={model.id} model={model} />)}
          </div>}
        </>
      ) : (
        <p className="sm-model-empty">{models.length ? "当前来源没有符合筛选条件的模型，可清除筛选或切换模型来源。" : empty || "当前来源没有模型。"}</p>
      )}
      {pages > 1 && <nav className="sm-model-pagination" aria-label={`${title} 分页`}>
        <button type="button" className="sm-button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button>
        <span>第 {currentPage + 1} / {pages} 页 · 每页最多 50 {groups.length ? "种型号" : "个"}</span>
        <button type="button" className="sm-button" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>下一页</button>
      </nav>}
    </section>
  );
}
