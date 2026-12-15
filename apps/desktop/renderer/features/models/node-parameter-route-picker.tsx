"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, Check, ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import type { SupplierBillingSnapshot } from "@super-canvas/db";
import { watchSupplierBalances } from "../../lib/client-supplier-billing";
import { billingCompact } from "../../lib/supplier-billing-display";
import { nodeParameterRouteBalance, nodeParameterRouteGroups, nodeParameterRoutePath, nodeParameterRouteRows, nodeParameterRouteSharedSupplierId, type NodeParameterRoute } from "../../lib/node-parameter-routes";
import { ModelPriceTable } from "../../components/model-price-table";
import { useAnchoredSurface } from "../../components/ui/useAnchoredSurface";
import styles from "./node-parameter-route-picker.module.css";
import { Banner } from "../../ui/Banner";

type BillingAccount = { id: string; live?: SupplierBillingSnapshot; billing?: SupplierBillingSnapshot };
type RouteRow = ReturnType<typeof nodeParameterRouteRows>[number];
type SupplierGroup = ReturnType<typeof nodeParameterRouteGroups>[number];
const navigationItems = "button[data-route-open-supplier], button[data-route-choice]";

function focusItem(button?: HTMLButtonElement | null) {
  button?.focus({ preventScroll: true });
  button?.scrollIntoView({ block: "nearest" });
}

function accountBalance(accounts: readonly BillingAccount[], id?: string) {
  const account = accounts.find(row => row.id === id);
  return account?.live ?? account?.billing;
}

function sharedBalanceFor(group: SupplierGroup, accounts: readonly BillingAccount[]) {
  const accountId = nodeParameterRouteSharedSupplierId(group.connections);
  return accountId ? billingCompact(accountBalance(accounts, accountId)) : undefined;
}

function RouteChoice({ row, balance, sharedBalanceId, onChoose }: {
  row: RouteRow;
  balance: string;
  sharedBalanceId?: string;
  onChoose: (id: string) => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const connection = row.connection;
  const reasonId = useId();
  const switchId = useId();
  const quoteId = useId();
  const identityId = useId();
  const balanceId = useId();
  const switchDescription = connection.switchModelId ? `${row.sameModel ? "同型号；" : ""}切换后将使用：${row.switchModelName}（${connection.switchModelId}）` : undefined;
  const visibleSwitchDescription = row.sameModel ? undefined : switchDescription;
  const identityDescription = `${row.path}\n分组名称：${connection.groupLabel ?? connection.group}\n连接名称：${connection.name}\n分组 ID：${connection.group}\n连接 ID：${connection.id}`;
  const details = [identityDescription, balance, `同型号报价：${row.comparisonPrice}`, switchDescription, row.unavailableReason].filter(Boolean).join("\n");
  const rowBalance = sharedBalanceId ? undefined : balance;
  const hasDetails = Boolean(connection.modelDescriptor || connection.modelQuote);
  const descriptionIds = [identityId, quoteId, sharedBalanceId ?? (rowBalance ? balanceId : undefined),
    switchDescription ? switchId : undefined, row.unavailableReason ? reasonId : undefined].filter(Boolean).join(" ");
  return <li className={styles.row} data-route-id={connection.id} data-route-group={connection.group} data-route-current={row.current ? "true" : undefined}>
    <button type="button" className={styles.choice} data-route-choice="true"
      aria-label={`选择线路 ${row.path}`} aria-pressed={row.current} aria-disabled={Boolean(row.unavailableReason)}
      aria-describedby={descriptionIds}
      title={details}
      onClick={() => { if (!row.unavailableReason) onChoose(connection.id); }}>
      <span className={styles.identity}>
        <span className={styles.primary}><span className={styles.routeName}><strong>{row.primaryLabel}</strong>
          {row.current && <Check size={13} className={styles.current} aria-label="当前线路" />}
        </span>
          <span className={styles.amount} id={quoteId} aria-label="同型号报价" title={row.comparisonPrice}>{row.comparisonPrice}</span>
        </span>
        {row.groupIdLabel && <small className={styles.groupIdentity}>{row.groupIdLabel}</small>}
        {row.secondaryLabel && <small className={styles.connectionName}>{row.secondaryLabel}</small>}
        {(rowBalance || visibleSwitchDescription) && <span className={styles.secondary}>
          {rowBalance && <small id={balanceId}>{rowBalance}</small>}
          {visibleSwitchDescription && <small id={switchId} aria-label={visibleSwitchDescription}>{row.switchLabel}</small>}
        </span>}
        {row.unavailableReason && <small id={reasonId}>{row.unavailableReason}</small>}
      </span>
      <span id={identityId} className={styles.visuallyHidden}>{identityDescription}</span>
      {row.sameModel && switchDescription && <span id={switchId} className={styles.visuallyHidden}>{switchDescription}</span>}
    </button>
    {hasDetails && <details className={styles.details} open={detailsOpen} onToggle={event => setDetailsOpen(event.currentTarget.open)}>
      <summary aria-label={`${row.path}价格明细`}>明细</summary>
      {detailsOpen && (connection.modelDescriptor ? <ModelPriceTable model={connection.modelDescriptor} /> : <p>{connection.modelQuote ?? "—"}</p>)}
    </details>}
  </li>;
}

function SupplierOption({ group, balance, current, showKey, onBrowse }: {
  group: SupplierGroup;
  balance?: string;
  current: boolean;
  showKey: boolean;
  onBrowse: (supplier: string) => void;
}) {
  const metaId = useId();
  return <li>
    <button type="button" className={styles.supplierOption} data-route-open-supplier={group.supplier}
      aria-label={`查看 ${group.label} 线路`} aria-current={current || undefined} aria-describedby={metaId}
      onClick={() => onBrowse(group.supplier)}>
      <span className={styles.supplierName}>
        <strong>{group.label}</strong>
        {current && <small className={styles.currentSupplier}>当前</small>}
      </span>
      <span id={metaId} className={styles.supplierMeta}>
        {showKey && <span>{group.supplier}</span>}
        <span>{group.connections.length} 条线路</span>{balance && <span>{balance}</span>}
      </span>
      <ChevronRight size={16} className={styles.forward} aria-hidden="true" />
    </button>
  </li>;
}

function SupplierRoutes({ group, sharedBalance, billingAccounts, currentConnection, currentModel, onBack, onChoose }: {
  group: SupplierGroup;
  sharedBalance?: string;
  billingAccounts: readonly BillingAccount[];
  currentConnection: string;
  currentModel?: string;
  onBack?: () => void;
  onChoose: (id: string) => void;
}) {
  const balanceId = useId();
  const rows = useMemo(() => nodeParameterRouteRows(group.connections, currentConnection, currentModel), [group, currentConnection, currentModel]);
  return <section className={styles.routePage} data-route-supplier={group.supplier}
    role="group" aria-label={`${group.label} 线路`} aria-describedby={sharedBalance ? balanceId : undefined}>
    <header className={styles.routeHeader}>
      {onBack && <button type="button" className={styles.back} aria-label="返回供应商列表" title="返回供应商列表" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
      </button>}
      <div className={styles.supplierHeading}>
        <h4 title={group.supplier}>{group.label}</h4>
        <div className={styles.supplierMeta}><span>{rows.length} 条线路</span>{sharedBalance && <span id={balanceId}>{sharedBalance}</span>}</div>
      </div>
    </header>
    <div className={styles.columns}><span>线路</span><span aria-label="报价比对型号" title={currentModel || "—"}>同型号报价</span></div>
    <ul className={styles.list} aria-label="候选线路">
      {rows.map(row => <RouteChoice key={row.connection.id} row={row}
        balance={sharedBalance ?? billingCompact(accountBalance(billingAccounts, row.connection.supplierId))}
        sharedBalanceId={sharedBalance ? balanceId : undefined} onChoose={onChoose} />)}
    </ul>
  </section>;
}

/** A route is one existing connection ID, never a sequence of connection/model writes. */
export function NodeParameterRoutePicker({ label, active, connections, currentConnection, currentModel, billingAccounts,
  onChange, onManage }: {
  label: string;
  active: boolean;
  connections: readonly NodeParameterRoute[];
  currentConnection: string;
  currentModel?: string;
  billingAccounts: readonly BillingAccount[];
  onChange: (connectionId: string) => void;
  /** The owner closes and flushes the parameter card before opening settings. */
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [browsedSupplier, setBrowsedSupplier] = useState<string | null>(null);
  const [previousActive, setPreviousActive] = useState(active);
  const [connectionContext, setConnectionContext] = useState(currentConnection);
  if (connectionContext !== currentConnection) { setConnectionContext(currentConnection); if (open) setOpen(false); }
  if (previousActive !== active) {
    setPreviousActive(active);
    if (previousActive && !active && open) setOpen(false);
  }
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const focusIntent = useRef<"current" | "first" | "last">("current");
  const returnSupplier = useRef<string | null>(null);
  const surfaceId = useId();
  const triggerId = `${surfaceId}-trigger`;
  const current = connections.find(connection => connection.id === currentConnection);
  const path = nodeParameterRoutePath(connections, currentConnection);
  const compactBalance = nodeParameterRouteBalance(accountBalance(billingAccounts, current?.supplierId));
  const groups = useMemo(() => open && active ? nodeParameterRouteGroups(connections) : [], [open, active, connections]);
  const group = groups.length === 1 ? groups[0] : groups.find(candidate => candidate.supplier === browsedSupplier);
  const visibleSupplier = group?.supplier;
  const accountsReady = billingAccounts.length > 0;
  useEffect(() => {
    if (!active || !accountsReady) return;
    const watched = open ? group?.connections ?? connections : current ? [current] : [];
    return watchSupplierBalances(watched.flatMap(row => row.supplierId ? [row.supplierId] : []));
  }, [active, open, current, group, connections, accountsReady]);
  const hasOptions = groups.length > 0;

  useAnchoredSurface({ open, active, onClose: () => setOpen(false), hostRef: host, triggerRef: trigger, surfaceRef: surface,
    minWidth: 320, maxWidth: 480, preferSidePlacement: true });
  useLayoutEffect(() => {
    if (!open) return;
    const buttons = [...(surface.current?.querySelectorAll<HTMLButtonElement>(navigationItems) ?? [])];
    const selected = focusIntent.current === "last" ? buttons.at(-1) : focusIntent.current === "first" ? buttons[0]
      : buttons.find(button => button.dataset.routeOpenSupplier === returnSupplier.current)
        ?? buttons.find(button => button.matches('[aria-current="true"], [aria-pressed="true"]')) ?? buttons[0];
    focusItem(selected ?? surface.current?.querySelector<HTMLButtonElement>("button"));
  }, [open, visibleSupplier, hasOptions]);

  const openPicker = (intent: typeof focusIntent.current) => {
    focusIntent.current = intent;
    returnSupplier.current = null;
    setBrowsedSupplier(null);
    setOpen(true);
  };
  const browse = (supplier: string) => {
    focusIntent.current = "current";
    returnSupplier.current = supplier;
    setBrowsedSupplier(supplier);
  };
  const back = () => { setBrowsedSupplier(null); };

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(navigationItems) : null;
    if (open && event.key === "ArrowLeft" && group && groups.length > 1) {
      event.preventDefault(); event.stopPropagation(); back(); return;
    }
    if (event.key === "ArrowRight" && target?.hasAttribute("data-route-open-supplier")) {
      event.preventDefault(); event.stopPropagation(); target.click(); return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (!target && event.target !== trigger.current) return;
    event.preventDefault(); event.stopPropagation();
    if (!open) {
      openPicker(event.key === "End" || event.key === "ArrowUp" ? "last" : "first"); return;
    }
    const buttons = [...(surface.current?.querySelectorAll<HTMLButtonElement>(navigationItems) ?? [])];
    if (!buttons.length) return;
    const index = target ? buttons.indexOf(target) : -1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    focusItem(buttons[next]);
  };
  const choose = (connectionId: string) => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    if (connectionId !== currentConnection) onChange(connectionId);
  };

  return <div ref={host} className={styles.host} data-node-config-layer-open={open && active ? "true" : undefined} data-dialog-return-focus-id={triggerId} onKeyDown={keyDown}
    onBlur={event => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <div className={styles.bar} aria-label="当前线路">
      <span className={styles.path} title={current ? `${path} · ${current.name} · ${current.id}` : currentConnection || "未配置 API"}>{path}</span>
      {compactBalance && <small className={styles.balance} title={compactBalance}>{compactBalance}</small>}
      <button id={triggerId} ref={trigger} type="button" className={styles.trigger} aria-label={`${label} 线路`}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? surfaceId : undefined}
        onClick={() => { if (open) setOpen(false); else openPicker("current"); }}>
        换线路 {connections.length}<ChevronDown size={12} aria-hidden="true" />
      </button>
    </div>
    {currentConnection && !current && <Banner tone="warning">原连接已归档或删除（{currentConnection}）。节点选择已保留，请恢复连接或手动选择其他连接。</Banner>}
    {current?.available === false && <Banner tone="warning">当前实际连接是 {current.name}（{current.group}），{current.unavailableReason ?? "该分组密钥不可用"}。请重新配置或选择其他可用分组。</Banner>}
    {open && active && <div ref={surface} id={surfaceId} popover="manual" className={styles.surface}
      role="dialog" aria-label={`${label} 候选线路`} aria-modal="false">
      {group ? <SupplierRoutes key={group.supplier} group={group} sharedBalance={sharedBalanceFor(group, billingAccounts)}
        billingAccounts={billingAccounts} currentConnection={currentConnection} currentModel={currentModel}
        onBack={groups.length > 1 ? back : undefined} onChoose={choose} /> : <>
        <header className={styles.heading}><strong>选择供应商</strong>{hasOptions && <span>{groups.length} 家</span>}</header>
        {hasOptions ? <ul className={styles.list} aria-label="供应商列表">
          {groups.map(candidate => <SupplierOption key={candidate.supplier} group={candidate} current={candidate.supplier === current?.supplier}
            showKey={groups.some(other => other !== candidate && other.label === candidate.label)}
            balance={sharedBalanceFor(candidate, billingAccounts)} onBrowse={browse} />)}
        </ul> : <p className={styles.empty}>暂无连接，请先配置供应商。</p>}
      </>}
      <button type="button" className={styles.manage} aria-label="管理供应商与密钥" onClick={() => { setOpen(false); onManage(); }}>
        <ExternalLink size={14} />管理供应商与密钥
      </button>
    </div>}
  </div>;
}
