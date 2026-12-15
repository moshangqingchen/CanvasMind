"use client";
import { SupplierBalance } from "./supplier-balance";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Image as ImageIcon, Link2,
  ListFilter, Search, Server, Settings2, UserRound, Video, X } from "lucide-react";
import { filterConnectionSources, readSavedConnections, type ConnectionFilters,
  type SavedConnectionGroup, type SavedConnectionSource } from "../lib/creative-connections";
import type { ReferenceChannelView } from "../lib/desktop-client";
import type { SettingsModalProps, SettingsTab } from "./settings-modal";
import styles from "./creative-connections.module.css";

type Configure = (tab: SettingsTab, target?: Pick<SettingsModalProps,
  "targetSupplierId" | "targetConnectionId" | "initialCangyuanGroup">) => void;
const initialFilters: ConnectionFilters = { query: "", media: "all", source: "all" };
const pageSize = 12;
const date = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function useConnections(settingsOpen: boolean) {
  const [attempt, retry] = useState(0);
  const request = useMemo(() => ({ attempt, settingsOpen }), [attempt, settingsOpen]);
  const [result, setResult] = useState<{ request: typeof request; sources: SavedConnectionSource[]; error?: string }>();
  useEffect(() => {
    if (request.settingsOpen) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.resolve().then(() => readSavedConnections(signal)).then(snapshot => {
      if (!signal.aborted) setResult({ request, ...snapshot });
    }).catch(() => {
      if (!signal.aborted) setResult({ request, sources: [], error: "无法读取本机连接，请重试。" });
    });
    return () => controller.abort();
  }, [request]);
  return { ...result, loading: !settingsOpen && result?.request !== request, retry: () => retry(n => n + 1) };
}

function useChannelStatus() {
  const [label, setLabel] = useState("读取中…");
  useEffect(() => {
    const api = window.superCanvasDesktop;
    let active = true;
    let updated = false;
    const show = (snapshot: ReferenceChannelView) => {
      if (!active) return;
      setLabel(!snapshot.enabled ? "未启用" : snapshot.phase === "ready" ? "已连接" :
        snapshot.phase === "connecting" ? "连接中" : snapshot.phase === "error" ? "连接异常" : "未连接");
    };
    const stop = api?.onReferenceChannel?.(snapshot => { updated = true; show(snapshot); });
    void Promise.resolve().then(async () => {
      if (!active) return;
      if (!api?.getReferenceChannel) { setLabel("仅限桌面端"); return; }
      const snapshot = await api.getReferenceChannel();
      if (!updated) show(snapshot);
    }).catch(() => { if (active && !updated) setLabel("读取失败"); });
    return () => { active = false; stop?.(); };
  }, []);
  return label;
}

function ModelList({ group }: { group: SavedConnectionGroup }) {
  const [page, setPage] = useState(0);
  const [copy, setCopy] = useState<{ id: string; ok: boolean }>();
  const pending = useRef(0);
  const pages = Math.ceil(group.models.length / pageSize);
  const current = Math.min(page, pages - 1);
  const visible = group.models.slice(current * pageSize, (current + 1) * pageSize);
  useEffect(() => {
    if (!copy) return;
    const timer = window.setTimeout(() => setCopy(undefined), 2400);
    return () => window.clearTimeout(timer);
  }, [copy]);
  async function copyId(id: string) {
    const revision = ++pending.current;
    try {
      await navigator.clipboard.writeText(id);
      if (revision === pending.current) setCopy({ id, ok: true });
    } catch {
      if (revision === pending.current) setCopy({ id, ok: false });
    }
  }
  if (!group.models.length) return <p className={styles.empty}>此连接暂时没有可显示的图片或视频型号。</p>;
  return <>
    <div className={styles.modelHeading}>
      <span>完整型号 · {group.models.length}</span>
      <span role="status">{copy ? copy.ok ? "已复制完整型号" : "复制失败，请选取型号手动复制" : ""}</span>
      {pages > 1 && <div className={styles.pages}>
        <button type="button" disabled={!current} aria-label="上一页型号" onClick={() => setPage(current - 1)}><ChevronLeft size={15} /></button>
        {current + 1} / {pages}
        <button type="button" disabled={current + 1 >= pages} aria-label="下一页型号" onClick={() => setPage(current + 1)}><ChevronRight size={15} /></button>
      </div>}
    </div>
    <ul className={styles.models} aria-label="本机保存的型号">
      {visible.map(model => <li key={model.id}>
        <div>
          <code>{model.id}</code>
          {model.name && <small>{model.name}</small>}
        </div>
        <div className={styles.tags}>
          {model.isDefault && <span className={styles.default}>默认</span>}
          {model.manual && <span>手动添加</span>}
          {model.kinds.includes("image") && <span><ImageIcon size={13} />图片</span>}
          {model.kinds.includes("video") && <span><Video size={13} />视频</span>}
        </div>
        <button type="button" title="复制完整型号" aria-label={"复制完整型号 " + model.id} onClick={() => void copyId(model.id)}>
          {copy?.ok && copy.id === model.id ? <Check size={16} /> : <Copy size={15} />}
        </button>
      </li>)}
    </ul>
  </>;
}

const ConnectionDetail = memo(function ConnectionDetail({ source, onConfigure, filters }: {
  source: SavedConnectionSource;
  onConfigure: Configure;
  filters: ConnectionFilters;
}) {
  const [selected, setSelected] = useState<string>();
  const group = source.groups.find(item => item.connectionId === selected)
    ?? source.groups.find(item => item.models.length > 0) ?? source.groups[0];
  const personal = source.kind === "personal";
  const checked = group?.checkedAt ? Date.parse(group.checkedAt) : NaN;
  function configure() {
    if (personal) onConfigure("personal-ai", { targetConnectionId: source.id });
    else onConfigure("suppliers", { targetSupplierId: source.id, initialCangyuanGroup: group?.groupId });
  }
  return <section className={styles.detail} aria-label="连接详情">
    <div className={styles.detailHeader}>
      <div><h2>{source.name}</h2>
        {!personal && !source.id.startsWith("template:") && <SupplierBalance supplierId={source.id} refreshable />}
      </div>
      <button type="button" className={styles.configure} onClick={configure}>
        <Settings2 size={15} />{personal ? "配置账号" : group?.groupId ? "配置分组" : group ? "配置供应商" : "添加分组"}
      </button>
    </div>
    {group ? <>
      <div className={styles.group}>
        {personal ? <span>{group.label}</span> : <label>分组
          <select aria-label="连接分组" value={source.groups.indexOf(group)}
            onChange={event => setSelected(source.groups[Number(event.target.value)]?.connectionId)}>
            {source.groups.map((item, index) =>
              <option key={item.connectionId} value={index}>{item.label}{item.alias && " · " + item.alias}（{item.models.length}）</option>)}
          </select>
        </label>}
        <span className={styles.status} data-configured={group.configured}>{group.status}</span>
        {Number.isFinite(checked) && <small>上次成功读取 {date.format(checked)}</small>}
      </div>
      <ModelList key={JSON.stringify([group.connectionId, filters.query, filters.media])} group={group} />
    </> : <p className={styles.empty}>还没有保存分组连接。可在供应商设置中选择分组并配置 Key。</p>}
  </section>;
});

export function CreativeConnections({ onConfigure, settingsOpen }: { onConfigure: Configure; settingsOpen: boolean }) {
  const { sources, loading, error, retry } = useConnections(settingsOpen);
  const channel = useChannelStatus();
  const [filters, setFilters] = useState(initialFilters);
  const [selection, setSelection] = useState<string>();
  const query = useDeferredValue(filters.query);
  const applied = useMemo(() => ({ source: filters.source, media: filters.media, query }), [filters.source, filters.media, query]);
  const results = useMemo(() => filterConnectionSources(sources ?? [], applied), [sources, applied]);
  const identity = (source: SavedConnectionSource) => source.kind + ":" + source.id;
  const current = results.find(item => identity(item) === selection) ?? results.find(item => item.groups.length) ?? results[0];
  const personal = sources?.filter(source => source.kind === "personal").length ?? 0;
  const suppliers = (sources?.length ?? 0) - personal;
  const filtered = !!filters.query || filters.media !== "all" || filters.source !== "all";
  const actions = [
    { tab: "suppliers", icon: Server, title: "供应商与模型", summary: error || loading ? "—" : suppliers + " 家供应商" },
    { tab: "personal-ai", icon: UserRound, title: "个人 AI 网站", summary: loading || (error && !sources?.length) ? "—" : personal + " 个账号" },
    { tab: "reference", icon: Link2, title: "素材通道", summary: channel },
  ] as const;
  return <section className={styles.connections} aria-label="创作连接">
    <header className={styles.heading}>
      <h1>模型中心</h1>
      <p>查看本机保存的连接，按分组查找和复制完整型号。</p>
    </header>
    <div className={styles.actions}>
      {actions.map(({ tab, icon: Icon, title, summary }) =>
        <button key={tab} type="button" onClick={() => onConfigure(tab)} aria-label={"打开" + title + "设置"}>
          <span className={styles.symbol}><Icon size={20} /></span>
          <span><strong>{title}</strong><small>{summary}</small></span>
          <ArrowUpRight size={17} />
        </button>)}
    </div>
    <div className={styles.toolbar}>
      <div className={styles.search} role="search">
        <Search size={16} />
        <input type="text" aria-label="搜索连接和型号" placeholder="搜索供应商、账号、分组或完整型号" autoComplete="off"
          value={filters.query} onChange={event => setFilters({ ...filters, query: event.target.value })}
          onKeyDown={event => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229 && filters.query) {
              event.stopPropagation();
              setFilters({ ...filters, query: "" });
            }
          }} />
        {filters.query && <button type="button" aria-label="清除连接搜索" onClick={() => setFilters({ ...filters, query: "" })}><X size={15} /></button>}
      </div>
      <label className={styles.source}><ListFilter size={16} />
        <select aria-label="连接类型" value={filters.source}
          onChange={event => setFilters({ ...filters, source: event.target.value as ConnectionFilters["source"] })}>
          <option value="all">全部连接</option><option value="supplier">供应商</option><option value="personal">个人 AI 网站</option>
        </select>
      </label>
      <div className={styles.media} role="group" aria-label="型号类型">
        {([["all", "全部"], ["image", "图片"], ["video", "视频"]] as const).map(([value, label]) =>
          <button key={value} type="button" aria-pressed={filters.media === value}
            onClick={() => setFilters({ ...filters, media: value })}>{label}</button>)}
      </div>
    </div>
    {!loading && error && <div className={styles.error} role="status">{error}<button type="button" onClick={retry}>重新读取</button></div>}
    {loading && !sources ? <p className={styles.empty} role="status">正在读取本机连接…</p> : current ?
      <div className={styles.browser} aria-busy={loading}>
        <aside className={styles.list} aria-label="连接列表">
          <div className={styles.listTitle} aria-live="polite">{loading ? "正在读取本机连接…" : "连接来源 · " + results.length}</div>
          <div className={styles.items}>
            {results.map(item => <button key={identity(item)} type="button" aria-pressed={item === current}
              onClick={() => setSelection(identity(item))}>
              {item.kind === "personal" ? <UserRound size={16} /> : <Server size={16} />}
              <span><strong>{item.name}</strong><small>{item.kind === "personal" ? "个人 AI 网站" : item.groups.length + " 个分组"}</small>
                {item.kind === "supplier" && !item.id.startsWith("template:") && <SupplierBalance supplierId={item.id} />}
              </span>
              <ChevronRight size={14} />
            </button>)}
          </div>
          <select className={styles.compact} aria-label="选择连接来源" value={results.indexOf(current)}
            onChange={event => setSelection(identity(results[Number(event.target.value)]!))}>
            {results.map((item, index) => <option key={identity(item)} value={index}>{item.name}</option>)}
          </select>
        </aside>
        <ConnectionDetail key={identity(current)} source={current} onConfigure={onConfigure} filters={applied} />
      </div> : !error && <div className={styles.empty} role="status">
        <p>{filtered ? "没有匹配的连接或型号。" : "还没有保存连接。选择上方的供应商或个人 AI 网站开始配置。"}</p>
        {filtered && <button type="button" onClick={() => setFilters(initialFilters)}>清除筛选</button>}
      </div>}
  </section>;
}
