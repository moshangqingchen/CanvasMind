import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Clapperboard, Image as ImageIcon, Play, Replace, Waves, X } from "lucide-react";
import { memo, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { normalizeDraggedMediaFile } from "../lib/dropped-media";
import type { CreativeReference } from "./creative-composer";
import styles from "./creative-composer.module.css";

export function localReference(original: File): CreativeReference | undefined {
  const file = /^(image|video|audio)\//u.test(original.type) && original.size ? original : normalizeDraggedMediaFile(original);
  if (file) return { key: crypto.randomUUID(), kind: "file", file };
}

function nameOf(item: CreativeReference) {
  return item.kind === "file" ? item.file.name : item.asset.name;
}

function kindOf(item: CreativeReference) {
  return item.kind === "file" ? item.file.type.split("/")[0] : item.asset.kind;
}

// Original files are previewed only for the lifetime of the mounted element.
function usePreviewSource(item: CreativeReference, thumbnail = false) {
  return useCallback((media: HTMLImageElement | HTMLMediaElement | null) => {
    if (!media) return;
    const source = item.kind === "file" ? URL.createObjectURL(item.file)
      : `/api/assets/${encodeURIComponent(item.asset.id)}/${thumbnail ? "preview?size=160" : "content"}`;
    media.src = source;
    return () => {
      media.removeAttribute("src");
      if (media instanceof HTMLMediaElement) media.load();
      if (item.kind === "file") URL.revokeObjectURL(source);
    };
  }, [item, thumbnail]);
}

const Thumbnail = memo(function Thumbnail({ item }: { item: CreativeReference }) {
  const kind = kindOf(item);
  const source = usePreviewSource(item, kind === "image");
  const [failed, setFailed] = useState(false);
  const Icon = kind === "audio" ? Waves : kind === "video" ? Clapperboard : ImageIcon;
  return <span className={styles.thumb} aria-hidden="true">
    {(failed || kind === "audio") && <><Icon size={20}/><span>{failed ? "预览失败" : nameOf(item)}</span></>}
    {!failed && kind === "image" && <img ref={source} alt="" draggable={false} onError={() => setFailed(true)}/>}
    {!failed && kind === "video" && <>
      <video ref={source} preload="metadata" muted playsInline draggable={false} onError={() => setFailed(true)}/>
      <Play className={styles.play} size={17} fill="currentColor"/>
    </>}
  </span>;
});

function ReferenceMedia({ item }: { item: CreativeReference }) {
  const ref = usePreviewSource(item);
  const [failure, setFailure] = useState(false);
  const kind = kindOf(item);
  const props = { ref, onError: () => setFailure(true) };
  if (failure) return <p role="status">无法预览此文件，已保留原始素材。</p>;
  if (kind === "audio") return <audio {...props} controls preload="metadata" />;
  if (kind === "video") return <video {...props} controls preload="metadata" />;
  return <img {...props} alt={nameOf(item)} />;
}

function ReferencePreview({ item, index, total, onClose, onSelect, onMove, onReplace }: {
  item: CreativeReference; index: number; total: number;
  onClose: () => void; onSelect: (index: number) => void; onMove: (from: number, to: number) => void;
  onReplace: (file: CreativeReference) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const replacement = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog ref={dialog} aria-label={`预览参考素材 ${nameOf(item)}`} className={styles.preview}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={event => {
      if (event.target instanceof HTMLMediaElement || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const next = index + (event.key === "ArrowLeft" ? -1 : 1);
      if (next >= 0 && next < total) {
        if (event.altKey) onMove(index, next);
        else onSelect(next);
      }
    }}>
    <header><span>{index + 1} / {total}</span><strong>{nameOf(item)}</strong>
      <button type="button" aria-label="更换参考素材" onClick={() => replacement.current?.click()}><Replace size={15}/>更换</button>
      <input ref={replacement} type="file" hidden aria-label="更换为本地文件" accept="image/*,video/*,audio/*" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        const next = localReference(file);
        if (!next) { setError("请选择非空的图片、视频或音频文件。原素材已保留。"); return; }
        onReplace(next);
        onClose();
      }}/>
      <button type="button" aria-label="关闭参考预览" onClick={onClose}><X size={18}/></button>
    </header>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.previewStage}><ReferenceMedia key={item.key} item={item}/></div>
    {total > 1 && <footer>
      <button type="button" aria-label="上一个参考素材" disabled={!index} onClick={() => onSelect(index - 1)}><ChevronLeft size={18}/></button>
      <button type="button" disabled={!index} onClick={() => onMove(index, index - 1)}><ArrowLeft size={14}/>前移</button>
      <button type="button" disabled={index === total - 1} onClick={() => onMove(index, index + 1)}>后移<ArrowRight size={14}/></button>
      <button type="button" aria-label="下一个参考素材" disabled={index === total - 1} onClick={() => onSelect(index + 1)}><ChevronRight size={18}/></button>
    </footer>}
  </dialog>;
}

export const CreativeReferences = memo(function CreativeReferences({ items, onEdit }: {
  items: CreativeReference[]; onEdit: (items: CreativeReference[]) => void;
}) {
  const [preview, setPreview] = useState<CreativeReference>();
  const [target, setTarget] = useState<number>();
  const hintId = useId();
  const dragged = useRef<CreativeReference | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = preview && items.indexOf(preview);
  const [feedback, setFeedback] = useState("");
  const previousCount = useRef(0);
  useLayoutEffect(() => {
    const row = list.current;
    if (row && previousCount.current < items.length) row.scrollLeft = row.scrollWidth;
    previousCount.current = items.length;
  }, [items.length]);
  function move(from: number, to: number) {
    if (from === to || !items[from] || !items[to]) return;
    const next = [...items];
    next.splice(from, 1);
    next.splice(to, 0, items[from]);
    onEdit(next);
    setFeedback(`${nameOf(items[from])} 已移到第 ${to + 1} 位`);
  }
  function focus(index: number) {
    requestAnimationFrame(() => list.current?.children[index]?.querySelector("button")?.focus());
  }
  function remove(index: number) {
    if (items.length > 1) focus(Math.min(index, items.length - 2));
    else list.current?.closest("form")?.querySelector("textarea")?.focus();
    onEdit(items.filter((_, i) => i !== index));
    setFeedback(`已移除 ${nameOf(items[index])}`);
  }
  return <>
    <ul ref={list} className={styles.references} aria-label="已选参考素材">
      {items.map((item, index) => <li key={item.key} className={styles.reference} draggable={items.length > 1}
        data-drop={target === index}
        onDragStart={event => {
          dragged.current = item;
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("application/x-supercanvas-reference", String(index));
        }}
        onDragOver={event => {
          if (!dragged.current) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setTarget(index);
        }}
        onDragEnd={() => { dragged.current = null; setTarget(undefined); }}
        onDrop={event => {
          if (!dragged.current) return;
          event.preventDefault();
          move(items.indexOf(dragged.current), index);
          dragged.current = null;
          setTarget(undefined);
        }}>
        <span id={hintId + index} hidden>第 {index + 1} 项，共 {items.length} 项。Alt 加左右方向键排序，Delete 移除。</span>
        <button type="button" className={styles.previewTrigger} aria-label={`预览 ${nameOf(item)}`} aria-haspopup="dialog"
          aria-describedby={hintId + index}
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Delete"
          title={`${nameOf(item)} · 点击预览，拖动或按 Alt + ← / → 调整顺序`}
          onClick={() => setPreview(item)}
          onKeyDown={event => {
            if (event.key === "Delete") { event.preventDefault(); remove(index); }
            if (!event.altKey || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
            event.preventDefault();
            const to = index + (event.key === "ArrowLeft" ? -1 : 1);
            if (items[to]) { move(index, to); focus(to); }
          }}>
          <Thumbnail item={item}/><span className={styles.fileName}>{nameOf(item)}</span>
          {items.length > 1 && <span aria-hidden="true" className={styles.order}>{index + 1}</span>}
        </button>
        <button type="button" className={styles.remove} title={`移除 ${nameOf(item)}`} aria-label={`移除 ${nameOf(item)}`} onClick={() => remove(index)}><X size={13}/></button>
      </li>)}
    </ul>
    <span role="status" className={styles.fileName}>{feedback}</span>
    {preview && current !== undefined && current >= 0 && <ReferencePreview item={preview} index={current} total={items.length}
      onReplace={replacement => onEdit(items.map((item, index) => index === current ? replacement : item))}
      onClose={() => { setPreview(undefined); focus(current); }} onMove={move} onSelect={index => setPreview(items[index])}/>}
  </>;
});
