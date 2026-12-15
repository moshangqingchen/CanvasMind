import { useRef, useState } from "react";
import { Check, ChevronRight, Clapperboard, AudioLines, ImagePlus, Columns2, Search } from "lucide-react";
import { IMAGE_REVIEW_LABELS, readImageDesignReview } from "@super-canvas/core";
import { useAssetPage } from "../lib/use-asset-page";
import { ImageReviewConflictError, saveImageDesignReview } from "../lib/image-design-client";
import { ImageDesignCompare, type ImageDesignCompareHandle } from "./image-design-compare";
import { AssetPreviewModal } from "./workspace-modals";
import type { AssetView } from "./types";
import styles from "./creative-home.module.css";

const kinds = { all: "全部", image: "图片", video: "视频", audio: "音频" };
const date = new Intl.DateTimeFormat("zh-CN");

export function StudioLibrary({ section, navigate, attach }: {
  section: "history" | "assets";
  navigate: (section: "history" | "assets") => void;
  attach: (asset: AssetView, canvas?: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<keyof typeof kinds>("all");
  const [revision, reload] = useState(0);
  const [preview, setPreview] = useState<AssetView | null>(null);
  const [chosen, setChosen] = useState<AssetView[]>([]);
  const [comparing, compare] = useState(false);
  const handle = useRef<ImageDesignCompareHandle>(null);
  const { page, loading, error, more } = useAssetPage({
    limit: 36, kind: kind === "all" ? undefined : kind, query: query.trim(), mediaOnly: true, historicalOnly: section === "history",
  }, true, revision);
  const update = (asset: AssetView) => {
    setChosen(items => items.map(row => row.id === asset.id ? asset : row));
    reload(n => n+1);
  };
  const attachSelection = (id: string, canvas = false) => {
    const asset = chosen.find(row => row.id === id);
    if (asset) { compare(false); attach(asset, canvas); }
  };
  return <section className={styles.panel}>
    <h1>作品中心</h1>
    <div className={styles.panelHead}>
      <div className={styles.filter}>{(["history", "assets"] as const).map(id =>
        <button key={id} aria-pressed={section === id} onClick={() => { setKind("all"); setQuery(""); navigate(id); }}>
          {id === "history" ? "生成作品" : "全部素材"}
        </button>)}</div>
      <label className={styles.search}><Search size={15}/><input aria-label="搜索作品与素材" placeholder="搜索名称或评审备注" value={query} maxLength={500} onChange={e => setQuery(e.target.value)}/></label>
    </div>
    <div className={styles.kinds}>
      {(Object.keys(kinds) as (keyof typeof kinds)[]).map(value =>
        <button key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{kinds[value]}</button>)}
      <span>{loading && !page.items.length ? "读取中…" : page.total + " 项"}</span>
    </div>
    {chosen.length > 0 && <div className={styles.compareBar}>
      {chosen.map(asset => <button key={asset.id} onClick={() => setChosen(current => current.filter(a => a.id !== asset.id))}
        aria-label={"取消选择 " + asset.name} title={"取消选择 " + asset.name}>
        <img alt="" src={"/api/assets/" + encodeURIComponent(asset.id) + "/preview?size=160"}/>
      </button>)}
      <button onClick={() => setChosen([])}>清空</button>
      <button className={styles.primary} disabled={chosen.length < 2} onClick={() => compare(true)}><Columns2 size={15}/>并排比稿 · {chosen.length}/4</button>
    </div>}
    {error && <p role="alert">{error} <button onClick={() => reload(n => n+1)}>重新读取</button></p>}
    {page.items.length ? <div className={styles.cards}>{page.items.map(asset => {
      const selected = chosen.some(a => a.id === asset.id);
      const status = readImageDesignReview(asset.metadata).status;
      return <article className={styles.card} key={asset.id}>
        <button className={styles.asset} onClick={() => setPreview(asset)}>
          <div className={styles.cover}>{asset.kind === "image"
            ? <img alt="" loading="lazy" src={"/api/assets/" + encodeURIComponent(asset.id) + "/preview?size=320"}/>
            : asset.kind === "video" ? <Clapperboard size={32}/> : <AudioLines size={32}/>}</div>
          <strong title={asset.name}>{asset.name}</strong><small>{status !== "unreviewed" ? IMAGE_REVIEW_LABELS[status] : kinds[asset.kind as keyof typeof kinds]}
            {Number.isFinite(Date.parse(asset.createdAt)) && " · " + date.format(new Date(asset.createdAt))}</small>
        </button>
        {asset.kind === "image" && <button className={styles.pin} aria-label={"选择比稿：" + asset.name} aria-pressed={selected}
          disabled={!selected && chosen.length === 4} title="选择 2–4 张图片比稿"
          onClick={() => setChosen(list => selected ? list.filter(a => a.id !== asset.id) : [...list, asset])}>
          {selected ? <Check size={16}/> : <Columns2 size={16}/>}</button>}
        <button className={styles.attach} onClick={()=>attach(asset)} aria-label={"用作参考："+asset.name}><ImagePlus size={14}/>用作参考</button>
      </article>;
    })}</div> : !error && !loading && <p className={styles.empty}>{query ? "没有匹配的素材" : section === "history" ? "还没有生成作品" : "素材库为空"}</p>}
    {page.nextCursor && <button className={styles.more} disabled={loading} onClick={()=>void more()}>加载更多 <ChevronRight size={15}/></button>}
    {preview && <AssetPreviewModal asset={preview} orderedAssets={page.items} onSelectAsset={setPreview} onClose={()=>setPreview(null)}/>}
    {comparing && <dialog className={styles.reviewDialog} ref={el => { if (el && !el.open) el.showModal(); }}
        aria-label="作品比稿" onCancel={e => { e.preventDefault(); handle.current?.requestDismiss(); }}>
      <ImageDesignCompare ref={handle} assets={chosen} onClose={() => compare(false)} onDismiss={() => compare(false)}
        onContinueEditing={id => attachSelection(id)} onReuseAsset={id => attachSelection(id, true)}
        onSaveReview={async (id, input) => {
          try { const asset = await saveImageDesignReview(id, input); update(asset); return asset; }
          catch (err) { if (err instanceof ImageReviewConflictError) update(err.asset); throw err; }
        }}/>
    </dialog>}
  </section>;
}
