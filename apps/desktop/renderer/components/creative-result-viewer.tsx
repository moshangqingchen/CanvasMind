"use client";

import { ChevronLeft, ChevronRight, Clapperboard, Columns2, Expand, Maximize, MessageSquare, Minus, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { CreativeTurn } from "../lib/creative-thread";
import type { AssetView } from "./types";
import styles from "./creative-result-viewer.module.css";

export interface ResultFrame {
  key: string;
  asset: AssetView;
  turn: CreativeTurn;
}

interface PictureView { zoom: number; x: number; y: number }
const fit: PictureView = { zoom: 1, x: 0, y: 0 };

function bound(zoom: number, x: number, y: number) {
  if (zoom === 1) return fit;
  const limit = (zoom - 1) / 2;
  const clamp = (value: number) => Math.min(limit, Math.max(-limit, value));
  return { zoom, x: clamp(x), y: clamp(y) };
}

// All panels use the same normalized camera so different source sizes stay in sync.
export function zoomPicture(view: PictureView, factor: number, anchorX = 0, anchorY = 0) {
  const zoom = Math.min(8, Math.max(1, view.zoom * factor));
  return bound(zoom, anchorX + (view.x - anchorX) * zoom / view.zoom, anchorY + (view.y - anchorY) * zoom / view.zoom);
}

function Picture({ frame, view, move }: {
  frame: ResultFrame; view: PictureView; move: (value: PictureView) => void;
}) {
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; start: PictureView } | null>(null);
  const { asset } = frame;
  const src = "/api/assets/" + encodeURIComponent(asset.id) + "/content";
  function down(event: PointerEvent<HTMLDivElement>) {
    if (view.zoom <= 1 || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: view };
  }
  function pan(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.id !== event.pointerId) return;
    move(bound(origin.start.zoom, origin.start.x + (event.clientX - origin.x) / event.currentTarget.clientWidth,
      origin.start.y + (event.clientY - origin.y) / event.currentTarget.clientHeight));
  }
  if (failed) return <div className={styles.failed} role="status">原件暂时无法打开<button type="button" onClick={() => setFailed(false)}>重新读取</button></div>;
  if (asset.kind === "video") return <video className={styles.video} src={src} controls playsInline aria-label={asset.name} onError={() => setFailed(true)}/>;
  return <div className={styles.picture} data-zoomed={view.zoom > 1}
    onPointerDown={down} onPointerMove={pan} onLostPointerCapture={() => { drag.current = null; }}
    onWheel={event => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      const rect = event.currentTarget.getBoundingClientRect();
      move(zoomPicture(view, event.deltaY < 0 ? 1.16 : 1 / 1.16,
        (event.clientX - rect.left) / rect.width - .5, (event.clientY - rect.top) / rect.height - .5));
    }}
    onDoubleClick={() => move(view.zoom > 1 ? fit : zoomPicture(view, 2))}>
    <img src={src} alt={asset.name} draggable={false} decoding="async" onError={() => setFailed(true)}
      style={{ transform: "translate(" + view.x * 100 + "%, " + view.y * 100 + "%) scale(" + view.zoom + ")" }}/>
  </div>;
}

function pair(images: ResultFrame[], anchor: string) {
  const index = images.findIndex(frame => frame.key === anchor);
  return (index < 0 ? images.slice(-2) : index === 0 ? images.slice(0, 2) : images.slice(index - 1, index + 1)).map(frame => frame.key);
}

export function CreativeResultViewer({ frames, start, compare, close }: {
  frames: ResultFrame[]; start: string; compare: boolean; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const images = frames.filter(item => item.asset.kind === "image");
  const [selection, setSelection] = useState(() => compare ? pair(images, start) : [start]);
  const [view, setView] = useState(fit);
  const visible = selection.flatMap(key => frames.filter(item => item.key === key));
  const comparing = visible.length > 1;
  const current = visible.at(-1);
  const index = current ? frames.indexOf(current) : -1;
  const list = comparing ? images : frames;
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    const active = strip.current?.querySelectorAll("button[aria-pressed=true]");
    active?.item(active.length - 1)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selection]);
  function select(key: string) {
    setSelection([key]);
    setView(fit);
  }
  function toggle(key: string) {
    if (!comparing) return select(key);
    if (selection.includes(key)) {
      if (selection.length > 2) setSelection(selection.filter(item => item !== key));
    } else if (selection.length < 4) setSelection([...selection, key]);
  }
  function step(by: number) {
    const next = frames[index + by];
    if (next && !comparing) select(next.key);
  }
  const isImage = current?.asset.kind === "image";
  return <dialog ref={dialog} className={styles.viewer} aria-label={comparing ? "对比版本" : "沉浸查看"}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.ctrlKey || event.metaKey || (event.target as Element).closest("video")) return;
      if (event.key === "ArrowLeft") step(-1);
      else if (event.key === "ArrowRight") step(1);
      else if (event.key === "0") setView(fit);
      else if (isImage && (event.key === "+" || event.key === "=" || event.key === "-")) setView(zoomPicture(view, event.key === "-" ? .8 : 1.25));
      else return;
      event.preventDefault();
    }}>
    <header className={styles.top}>
      <div className={styles.mode} role="group" aria-label="结果视图">
        <button type="button" onClick={close}><MessageSquare size={15}/>对话</button>
        <button type="button" aria-pressed={!comparing} onClick={() => current && select(current.key)}><Expand size={15}/>沉浸</button>
        <button type="button" aria-pressed={comparing} disabled={images.length < 2} onClick={() => {
          if (!comparing && current) { setSelection(pair(images, current.key)); setView(fit); }
        }}><Columns2 size={15}/>对比版本</button>
      </div>
      {isImage && <div className={styles.zoom} role="group" aria-label={comparing ? "同步缩放" : "缩放"}>
        {comparing && <small>同步缩放</small>}
        <button type="button" aria-label="缩小" disabled={view.zoom <= 1} onClick={() => setView(zoomPicture(view, .8))}><Minus size={16}/></button>
        <output>{Math.round(view.zoom * 100)}%</output>
        <button type="button" aria-label="放大" disabled={view.zoom >= 8} onClick={() => setView(zoomPicture(view, 1.25))}><Plus size={16}/></button>
        <button type="button" title="恢复适应窗口（0）" aria-label="恢复适应窗口" onClick={() => setView(fit)}><Maximize size={16}/></button>
      </div>}
      <button type="button" className={styles.close} title="返回对话（Esc）" aria-label="返回对话" onClick={close}><X size={20}/></button>
    </header>
    <section className={styles.grid} data-count={visible.length} aria-label="原件预览">
      {visible.map((frame, i) => <figure key={frame.key}>
        <Picture frame={frame} view={view} move={setView}/>
        <figcaption>
          {comparing && <b>{"ABCD"[i]}</b>}
          <strong title={frame.turn.draft.prompt || frame.asset.name}>{frame.turn.draft.prompt || frame.asset.name}</strong>
          <small>{frame.turn.draft.modelId}</small>
          {!!frame.asset.metadata.width && !!frame.asset.metadata.height && <small>{String(frame.asset.metadata.width)} × {String(frame.asset.metadata.height)}</small>}
        </figcaption>
      </figure>)}
      {!current && <p role="status">结果已更新，请返回对话重新选择。</p>}
    </section>
    <footer className={styles.bottom}>
      {!comparing && <button type="button" aria-label="上一件作品" disabled={index < 1} onClick={() => step(-1)}><ChevronLeft size={19}/></button>}
      <div ref={strip} className={styles.strip} aria-label="已加载的作品" role="group">
        {list.map((frame, i) => {
          const selected = selection.indexOf(frame.key);
          return <button key={frame.key} type="button" aria-pressed={selected >= 0} title={frame.asset.name}
            aria-label={"版本 " + (i+1) + " · " + frame.asset.name} onClick={() => toggle(frame.key)}
            disabled={comparing && (selected < 0 ? selection.length >= 4 : selection.length <= 2)}>
            {frame.asset.kind === "image" ? <img alt="" loading="lazy" src={"/api/assets/" + encodeURIComponent(frame.asset.id) + "/preview?size=160"}/> : <Clapperboard size={18}/>}
            {comparing && selected >= 0 && <b>{"ABCD"[selected]}</b>}
          </button>;
        })}
      </div>
      {!comparing && <button type="button" aria-label="下一件作品" disabled={index < 0 || index >= frames.length - 1} onClick={() => step(1)}><ChevronRight size={19}/></button>}
      <small>{comparing ? "选取 2–4 张图片 · 已选 " + visible.length : (index + 1) + " / " + frames.length}</small>
    </footer>
  </dialog>;
}
