import { ArrowLeft, Check, ChevronRight, Search, Star } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { searchCanvasModels, type CanvasModelSearchCandidate } from "../lib/canvas-model-search";
import { modelPickerPriceCompact } from "../lib/model-picker-data";
import { useStudioBookmarks } from "./use-studio-bookmarks";
import { SupplierBalance } from "./supplier-balance";
import styles from "./creative-composer.module.css";

type Candidate = CanvasModelSearchCandidate;
type FilterEntry = { key: string; label: string; connectionId: string };

export function creativeModelRoute(item: Candidate) {
  return [item.supplierLabel, item.groupLabel, item.connectionLabel].filter(Boolean).join(" · ");
}

function favoriteId(item: Candidate) {
  return JSON.stringify([item.connectionId, item.groupKey, item.model.id, item.nodeType]);
}

function filterEntries(items: readonly Candidate[], kind: "supplier" | "group") {
  const entries = new Map<string, FilterEntry>();
  for (const item of items) {
    const key = kind === "supplier" ? item.supplierKey : item.groupKey;
    if (!entries.has(key)) entries.set(key, { key, label: kind === "supplier" ? item.supplierLabel : item.groupLabel, connectionId: item.connectionId });
  }
  return [...entries.values()].sort((a, b) => a.label.localeCompare(b.label, "zh-CN", { numeric: true }));
}

function navigateRows(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const target = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : index + (event.key === "ArrowDown" ? 1 : -1);
  event.preventDefault();
  buttons[target]?.focus();
}

const ModelRow = memo(function ModelRow({ item, selected, onChoose, favorite, onFavorite }: {
  item: Candidate; selected: boolean; onChoose: (item: Candidate) => void;
  favorite: boolean; onFavorite: (item: Candidate) => void;
}) {
  const price = useMemo(() => modelPickerPriceCompact(item.model), [item.model]);
  const route = creativeModelRoute(item);
  return <div className={styles.pickerEntry}>
    <button type="button" className={styles.pickerRow} aria-pressed={selected} onClick={() => onChoose(item)}>
      <span className={styles.pickerIdentity}><b>{item.model.id}</b><small>{route}</small></span>
      {price && price !== "—" && <span className={styles.pickerPrice}>{price}</span>}
      {selected && <Check size={14} className={styles.check} />}
    </button>
    <label className={styles.favorite} title={favorite ? "取消收藏" : "收藏型号"}>
      <input type="checkbox" aria-label={`收藏 ${item.model.id} · ${route}`} checked={favorite} onChange={() => onFavorite(item)}/>
      <Star size={15} aria-hidden="true"/>
    </label>
  </div>;
});

export function CreativeModelPicker({ candidates, connections, selected, onChoose }: {
  candidates: readonly Candidate[];
  connections: ReadonlyMap<string, { supplierId?: string }>;
  selected?: Candidate;
  onChoose: (model?: Candidate) => void;
}) {
  const [supplierKey, setSupplierKey] = useState<string | null>(null);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const { ids: favorites, toggle, temporary } = useStudioBookmarks("model");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const toggleFavorite = useCallback((item: Candidate) => toggle(favoriteId(item)), [toggle]);
  const search = useRef<HTMLInputElement>(null);
  const balanceId = useId();
  const list = useRef<HTMLDivElement>(null);
  const delayedQuery = useDeferredValue(query.trim());
  const suppliers = useMemo(() => filterEntries(candidates, "supplier"), [candidates]);
  const supplier = suppliers.find(entry => entry.key === supplierKey);
  const scoped = useMemo(() => supplier ? candidates.filter(item => item.supplierKey === supplier.key) : candidates, [candidates, supplier]);
  const groups = useMemo(() => supplier ? filterEntries(scoped, "group") : [], [scoped, supplier]);
  const activeGroup = groups.some(item => item.key === groupKey) ? groupKey : null;
  const browseModels = Boolean(supplier || delayedQuery || favoritesOnly);
  const rows = useMemo(() => {
    if (!browseModels) return [];
    const items = activeGroup === null ? scoped : scoped.filter(item => item.groupKey === activeGroup);
    return searchCanvasModels(favoritesOnly ? items.filter(item => favorites.has(favoriteId(item))) : items, delayedQuery);
  }, [browseModels, scoped, activeGroup, delayedQuery, favoritesOnly, favorites]);
  const rowElements = useMemo(() => rows.map(item =>
    <ModelRow key={item.key} item={item} selected={item.key === selected?.key} onChoose={onChoose}
      favorite={favorites.has(favoriteId(item))} onFavorite={toggleFavorite}/>
  ), [rows, selected?.key, onChoose, favorites, toggleFavorite]);
  useEffect(() => { search.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => { list.current?.scrollTo(0, 0); }, [rows]);

  function chooseSupplier(key: string | null) {
    setSupplierKey(key);
    setGroupKey(null);
    search.current?.focus({ preventScroll: true });
  }

  return <>
    <div className={styles.pickerHeading}>
      <strong>创作模型</strong>
      <button type="button" aria-label="仅看收藏" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(value => !value)}>
        <Star size={13}/>收藏
      </button>
      <button type="button" aria-label="画布默认" aria-pressed={!selected} onClick={() => onChoose()}>
        {!selected && <Check size={13} />}画布默认
      </button>
    </div>
    {temporary && <p role="status">无法保存收藏，关闭菜单后更改会丢失。</p>}
    <label className={styles.pickerSearch}>
      <Search size={15} aria-hidden="true" />
      <input ref={search} type="search" aria-label="筛选创作模型"
        placeholder={supplier ? "搜索此供应商的型号或分组" : "搜索所有供应商、分组或型号"}
        value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "ArrowDown" || event.key === "Enter") {
            event.preventDefault();
            if (query.trim() === delayedQuery) list.current?.querySelector<HTMLButtonElement>("button")?.focus();
          }
        }} />
    </label>
    {supplier ? <>
      <div className={styles.pickerPath}>
        <button type="button" onClick={() => chooseSupplier(null)}><ArrowLeft size={14} />全部供应商</button>
        <ChevronRight size={12} aria-hidden="true" /><span>{supplier.label}</span>
        <SupplierBalance supplierId={connections.get(supplier.connectionId)?.supplierId} className={styles.pathBalance} refreshable />
      </div>
      <div className={styles.pickerGroups} role="group" aria-label="模型分组">
        <button type="button" aria-pressed={activeGroup === null} onClick={() => setGroupKey(null)}>全部分组</button>
        {groups.map(group => <button type="button" key={group.key} aria-pressed={group.key === activeGroup} onClick={() => setGroupKey(group.key)}>{group.label}</button>)}
      </div>
    </> : !browseModels && <>
      <div className={styles.pickerSection}>供应商 <small>{suppliers.length}</small></div>
      <div ref={list} className={styles.pickerSuppliers} role="group" aria-label="模型供应商" onKeyDown={navigateRows}>
        {suppliers.map((entry, index) => <button type="button" key={entry.key} onClick={() => chooseSupplier(entry.key)}
          aria-label={entry.label} aria-describedby={balanceId + index}>
          <span>{entry.label}</span>
          <ChevronRight size={13} aria-hidden="true" />
          <span className={styles.supplierAmount} id={balanceId + index}>
            <SupplierBalance supplierId={connections.get(entry.connectionId)?.supplierId} />
          </span>
        </button>)}
      </div>
      {suppliers.length === 0 && <p>当前模式没有可选模型</p>}
    </>}
    {browseModels && <>
      <div className={styles.pickerSection}>{favoritesOnly ? "收藏的型号" : supplier ? "型号" : "全部供应商的搜索结果"} <small>{rows.length}</small></div>
      <div ref={list} className={styles.pickerRows} role="group" aria-label="创作模型" onKeyDown={navigateRows}>
        {rowElements}
        {rows.length === 0 && <p>{favoritesOnly ? "没有匹配的收藏。点击型号旁的星标即可收藏。" : "没有匹配的型号"}</p>}
      </div>
    </>}
  </>;
}
