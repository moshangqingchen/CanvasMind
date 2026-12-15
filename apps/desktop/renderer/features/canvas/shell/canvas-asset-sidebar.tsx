"use client";

import { useState } from "react";
import { FolderOpen, Music, Search, Upload, Video, X } from "lucide-react";
import type { AssetView } from "../../../components/types";
import { useAssetPage } from "../../../lib/use-asset-page";
import { nodeCards } from "./canvas-chrome";

interface CanvasAssetSidebarProps {
  assets: AssetView[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  disabled: boolean;
  generationDisabled: boolean;
  onClose: () => void;
  onAdd: (type: string) => void;
  onPlace: (asset: AssetView) => void;
  onUpload: (file: File) => Promise<AssetView | null>;
  onLoadMore: () => Promise<void>;
}

const mediaLabels = { image: "图片", video: "视频", audio: "音频", text: "文本" };

export function CanvasAssetSidebar({ assets, total, hasMore, loading, disabled, generationDisabled,
  onClose, onAdd, onPlace, onUpload, onLoadMore }: CanvasAssetSidebarProps) {
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const search = query.trim();
  const results = useAssetPage({ query: search, mediaOnly: true, limit: 80 }, Boolean(search), revision);
  const items = search ? results.page.items : assets;
  const pending = search ? results.loading : loading;
  const count = search ? results.page.total : Math.max(total, assets.length);
  const searchError = search && results.error;

  return <aside className="sidebar mobile-open" aria-label="节点与素材库">
    <button className="icon-button mobile-panel-close mobile-only" type="button" onClick={onClose} aria-label="关闭节点库"><X size={15} /></button>
    <div className="section-title asset-section-title">
      <span>素材库</span>
      {(!search || (!pending && !searchError)) && <span className="section-count" aria-label={`${count} 个素材`}>{count}</span>}
    </div>
    <label className="canvas-library-search">
      <Search size={15} aria-hidden="true" />
      <input type="search" aria-label="搜索素材" placeholder="搜索素材名称" maxLength={500} value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <label className="upload-label">
      <Upload size={14} /><span>上传图片、视频或音频</span>
      <input type="file" accept="image/*,video/*,audio/*" multiple disabled={disabled} onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void Promise.all(files.map(onUpload)).then(uploaded => {
          if (uploaded.some(Boolean)) setRevision(value => value + 1);
        });
      }} />
    </label>
    <details className="canvas-library-nodes">
      <summary>节点库</summary>
      <div className="node-menu">{nodeCards.filter(card => card.type !== "asset").map(({ type, label, Icon }) =>
        <button type="button" key={type} disabled={disabled || (type.endsWith("-generation") && generationDisabled)} onClick={() => onAdd(type)}>
          <span className="icon"><Icon size={14} /></span><strong>{label}</strong>
        </button>
      )}</div>
    </details>
    <div className="asset-list" aria-busy={pending}>
      {items.map(asset => <button className="asset-row" type="button" key={asset.id} disabled={disabled || asset.kind === "text"}
        onClick={() => onPlace(asset)} title="放入画布">
        <span className="asset-thumb">{asset.kind === "image"
          ? <img src={`/api/assets/${encodeURIComponent(asset.id)}/preview?size=160`} alt="" loading="lazy" decoding="async" />
          : asset.kind === "video" ? <Video size={15} /> : asset.kind === "audio" ? <Music size={15} /> : <FolderOpen size={15} />}</span>
        <span className="asset-meta"><span className="asset-name">{asset.name}</span><span className="asset-kind">{mediaLabels[asset.kind]}</span></span>
      </button>)}
      {searchError ? <div role="status" className="canvas-library-status">
        {results.error}<button className="button small" type="button" onClick={() => {
          if (results.page.nextCursor) void results.more();
          else setRevision(value => value + 1);
        }}>重试</button>
      </div> : <>
        {!items.length && <span className="field-note" role="status">{pending ? "正在读取素材…" : search ? "没有找到匹配素材" : "暂无素材，可上传或拖入画布。"}</span>}
        {(search ? Boolean(results.page.nextCursor) : hasMore) && <button type="button" className="button small" disabled={pending}
          onClick={() => { void (search ? results.more() : onLoadMore()); }}>{pending ? "正在读取…" : "加载更多素材"}</button>}
      </>}
    </div>
  </aside>;
}
