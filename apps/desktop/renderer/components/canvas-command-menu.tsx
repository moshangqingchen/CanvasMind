"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Command, CornerDownLeft, ImageIcon, Search, Sparkles, Video, X } from "lucide-react";
import { searchCanvasModels, type CanvasModelSearchCandidate } from "../lib/canvas-model-search";
import { cleanModelDisplayName } from "../lib/model-display";
import { modelPickerPriceCompact } from "../lib/model-picker-data";
import { MODEL_PICKER_PAGE_SIZE } from "../lib/model-picker";
import { useDialogFocus } from "./use-dialog-focus";
import styles from "./canvas-command-menu.module.css";

export interface CanvasCommand {
  id: string;
  label: string;
  description?: string;
  shortcut?: string;
  group?: string;
  icon?: ReactNode;
  onSelect: () => void;
}

export interface CanvasCommandMenuProps {
  open: boolean;
  onClose: () => void;
  commands: CanvasCommand[];
  modelCandidates: readonly CanvasModelSearchCandidate[];
  modelsLoading?: boolean;
  onSelectModel: (candidate: CanvasModelSearchCandidate) => void;
}

type SearchResult = CanvasCommand | CanvasModelSearchCandidate;
type SearchGroup = { label: string; items: readonly SearchResult[] };

function searchText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN");
}

function CommandMenuDialog({ onClose, commands, modelCandidates, modelsLoading, onSelectModel }: Omit<CanvasCommandMenuProps, "open">) {
  const dialogRef = useDialogFocus(true, onClose);
  const activeOption = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const menuId = useId();
  const titleId = `${menuId}-title`;
  const listId = `${menuId}-list`;
  const hintId = `${menuId}-hint`;

  const commandGroups = useMemo(() => {
    const tokens = searchText(query).trim().split(/\s+/).filter(Boolean);
    const grouped = new Map<string, CanvasCommand[]>();
    for (const command of commands) {
      const searchable = searchText([command.label, command.description, command.group].filter(Boolean).join(" "));
      if (!tokens.every(token => searchable.includes(token))) continue;
      const label = command.group?.trim() || "常用操作";
      const group = grouped.get(label);
      if (group) group.push(command);
      else grouped.set(label, [command]);
    }
    return Array.from(grouped, ([label, items]): SearchGroup => ({ label, items }));
  }, [commands, query]);
  const models = useMemo(() => searchCanvasModels(modelCandidates, query), [modelCandidates, query]);
  const groups = useMemo(() => {
    const modelGroup = { label: "使用模型创建节点", items: models };
    const ordered = query.trim() ? [modelGroup, ...commandGroups] : [...commandGroups, modelGroup];
    let offset = 0;
    return ordered.map(group => {
      const start = offset;
      offset += group.items.length;
      return { ...group, start, end: offset };
    });
  }, [models, commandGroups, query]);
  const count = groups.at(-1)?.end ?? 0;
  const selectedIndex = Math.min(activeIndex, count - 1);
  const pageStart = Math.floor(Math.max(selectedIndex, 0) / MODEL_PICKER_PAGE_SIZE) * MODEL_PICKER_PAGE_SIZE;
  const pageEnd = Math.min(pageStart + MODEL_PICKER_PAGE_SIZE, count);

  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }, [selectedIndex, query]);

  function selectResult(result: SearchResult) {
    onClose();
    if ("model" in result) onSelectModel(result);
    else result.onSelect();
  }

  function changePage(nextStart: number) {
    setActiveIndex(nextStart);
    searchInput.current?.focus();
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!count) return;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((selectedIndex + direction + count) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      activeOption.current?.click();
    }
  }

  return (
    <div className={`canvas-design ${styles.backdrop}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section
        ref={dialogRef}
        className={styles.dialog}
        data-canvas-command-menu
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={event => { if (event.key !== "Escape") event.stopPropagation(); }}
      >
        <header className={styles.header}>
          <div className={styles.title} id={titleId}><Command size={14} aria-hidden="true" />快捷操作</div>
        </header>
        <div className={styles.searchRow}>
          <Search className={styles.searchIcon} size={21} aria-hidden="true" />
          <input
            ref={searchInput}
            className={styles.searchInput}
            type="text"
            role="combobox"
            aria-label="搜索画布操作"
            aria-controls={listId}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={selectedIndex >= 0 ? `${menuId}-option-${selectedIndex}` : undefined}
            aria-describedby={hintId}
            placeholder="搜索型号、版本号（如 2.5）、供应商或分组…"
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={event => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={handleSearchKeyDown}
          />
          <button className={styles.closeButton} type="button" onClick={onClose} aria-label="关闭快捷操作" title="关闭（Esc）"><X size={17} aria-hidden="true" /></button>
        </div>
        <div className={styles.results} id={listId} role="listbox" aria-label="画布搜索结果">
          {groups.map((group, groupIndex) => {
            const start = Math.max(group.start, pageStart);
            const end = Math.min(group.end, pageEnd);
            if (start >= end) return null;
            return (
            <div className={styles.group} key={group.label} role="group" aria-labelledby={`${menuId}-group-${groupIndex}`}>
              <div className={styles.groupHeading} id={`${menuId}-group-${groupIndex}`}><span>{group.label}</span><span aria-hidden="true">{group.items.length}</span></div>
              {group.items.slice(start - group.start, end - group.start).map((result, itemIndex) => {
                const index = start + itemIndex;
                const active = index === selectedIndex;
                const candidate = "model" in result ? result : undefined;
                return (
                  <button
                    key={"model" in result ? result.key : result.id}
                    id={`${menuId}-option-${index}`}
                    ref={active ? activeOption : undefined}
                    className={`${styles.command}${active ? ` ${styles.active}` : ""}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-posinset={index - group.start + 1}
                    aria-setsize={group.items.length}
                    data-model-id={candidate?.model.id}
                    data-connection-id={candidate?.connectionId}
                    data-node-type={candidate?.nodeType}
                    tabIndex={-1}
                    onPointerMove={() => setActiveIndex(index)}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => selectResult(result)}
                  >
                    {"model" in result ? <ModelIdentity candidate={result} /> : <>
                      <span className={styles.commandIcon} aria-hidden="true">{result.icon ?? <Sparkles size={17} />}</span>
                      <span className={styles.commandCopy}><span className={styles.commandLabel}>{result.label}</span>{result.description && <span className={styles.commandDescription}>{result.description}</span>}</span>
                      {result.shortcut && <kbd className={styles.shortcut}>{result.shortcut}</kbd>}
                    </>}
                    <CornerDownLeft className={styles.enterIcon} size={15} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            );
          })}
          {!count && <div className={styles.empty}><Search size={27} aria-hidden="true" /><strong>{modelsLoading ? "正在读取模型目录…" : "没有找到匹配结果"}</strong>{!modelsLoading && <span>试试型号的一部分、供应商或分组名称</span>}</div>}
        </div>
        <footer className={styles.footer}>
          <div className={styles.keyHints} id={hintId}><span><kbd><ArrowUp size={11} /><ArrowDown size={11} /></kbd>选择</span><span><kbd><CornerDownLeft size={12} /></kbd>执行</span><span><kbd>esc</kbd>关闭</span></div>
          <div className={styles.pagination}>
            <span className={styles.resultCount} role="status" aria-live="polite">{modelsLoading ? "模型加载中" : count > MODEL_PICKER_PAGE_SIZE ? `${pageStart + 1}–${pageEnd} / ${count}` : `${count} 项结果`}</span>
            {count > MODEL_PICKER_PAGE_SIZE && <>
              <button type="button" className={styles.closeButton} aria-label="上一页搜索结果" disabled={!pageStart} onClick={() => changePage(pageStart - MODEL_PICKER_PAGE_SIZE)}><ChevronLeft size={15} /></button>
              <button type="button" className={styles.closeButton} aria-label="下一页搜索结果" disabled={pageEnd === count} onClick={() => changePage(pageEnd)}><ChevronRight size={15} /></button>
            </>}
          </div>
        </footer>
      </section>
    </div>
  );
}

function ModelIdentity({ candidate }: { candidate: CanvasModelSearchCandidate }) {
  const { model, supplierLabel, groupLabel, connectionLabel } = candidate;
  const quote = useMemo(() => modelPickerPriceCompact(model, { showTokenRates: true }), [model]);
  const name = cleanModelDisplayName(model.name, model.metadata?.priceLabel);
  const imageModel = candidate.nodeType === "image-generation";
  return <>
    <span className={styles.commandIcon} aria-hidden="true">{imageModel ? <ImageIcon /> : <Video />}</span>
    <span className={styles.commandCopy}>
      <strong className={styles.modelId}>{model.id}</strong>
      {name && name !== model.id && <span className={styles.modelAlias}>{name}</span>}
      <span className={styles.modelPath}>{[supplierLabel, groupLabel, connectionLabel].filter(Boolean).join(" / ")}</span>
      <span className={styles.modelPrice}>
        <span className={styles.priceCaption}>报价</span>
        <span className={styles.priceValue} aria-label="模型报价" title={quote}>{quote}</span>
      </span>
    </span>
    <span className={styles.kind}>{imageModel ? "图片" : "视频"}</span>
  </>;
}

export function CanvasCommandMenu({ open, ...props }: CanvasCommandMenuProps) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<CommandMenuDialog {...props} />, document.body);
}
