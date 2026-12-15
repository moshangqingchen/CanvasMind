"use client";

import { Play, ArrowUpRight, Check, Copy, Search, Sparkles, X, Heart } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useStudioBookmarks } from "./use-studio-bookmarks";
import styles from "./creative-gallery.module.css";

export type CreativeAction = "image" | "video" | "storyboard" | "canvas";

type CreativeGalleryProps = {
  showShortcuts?: boolean;
  onInspiration: (prompt: string, mode?: "image") => void;
  onAction: (action: CreativeAction) => void;
};

type Inspiration = {
  title: string;
  category: string;
  image: string;
  credit?: string;
  prompt: string;
};

export const creativeInspirations: Inspiration[] = [
  {
    title: "一剑入江湖", category: "古风武侠", image: "cinema-wuxia", credit: "沧海创作 · 作品参考",
    prompt: "武侠电影近景，白衣女子横剑立于殿中，衣袖随转身扬起。长剑横贯前景，门外的冷光划过脸庞，镜头聚焦她等待对手出招时的眼神。",
  },
  {
    title: "星冠之下", category: "奇幻史诗", image: "cinema-fantasy",
    prompt: "银发女王站在蓝灰色的暮光里，星芒状冠冕在逆光中勾出轮廓。拍一帧奇幻电影的近景，光穿过额前薄纱，在雕花银铠上留下细碎反光。",
  },
  {
    title: "穿越硝烟", category: "战争电影", image: "cinema-war",
    prompt: "一名戴着旧钢盔的士兵在风里回望，脸上有细小的尘土。用侧面近景拍下这一瞬，远处的火光从灰色烟幕中透出，在帽檐上镀出一线暖色。",
  },
  {
    title: "荒野来信", category: "西部冒险", image: "cinema-western", credit: "Seedream 4.0 · 公开示例",
    prompt: "晴天下的红岩峡谷，一位编着发辫的西部旅人扶正宽檐帽，停下来向远处张望。以半身近景保留帽檐的阴影、领巾的褶皱和远山的尘色。",
  },
  {
    title: "烈焰中的远征", category: "史诗冒险", image: "cinema-fire", credit: "长翅膀的乌龟 · 《图腾》",
    prompt: "一名披风旅人背向镜头，在燃烧的林地边停步。远处一团光穿过飞灰与橙色烟尘，以宽阔的远景留下孤独的剪影。",
  },
  {
    title: "霓虹觉醒", category: "科幻人物", image: "cinema-cyber", credit: "黑白电影 · MIRROR FEVER",
    prompt: "黑白双色头发的未来少女在霓虹灯下抬眼。以近景刻画金属耳饰、服饰的光泽和湿润的眼睛，让粉色霓虹与青绿色街灯在背景中化成光斑。",
  },
  {
    title: "古寺听秋", category: "东方电影", image: "cinema-temple", credit: "叁叁贰_ · 《余烬》",
    prompt: "深秋午后，以古银杏弯曲的枝干框住寺院的红门和青瓦。两个人从满地金叶间走过，镜头停留在长长的树影上。",
  },
  {
    title: "烟雨旧江南", category: "古风场景", image: "cinema-lake", credit: "叁叁贰_ · 《余烬》",
    prompt: "江南湖面落着细雨，近处的红梅斜入画面。隔着淡青色水雾看远岸的亭台、远山和一叶小舟，以留白构成安静的东方电影远景。",
  },
];

const categories = ["精选", ...creativeInspirations.map((item) => item.category)];
const actions: {id:CreativeAction; title:string; detail:string}[] = [
  {id:"image",title:"图片创作",detail:"描述画面或添加参考"},
  {id:"video",title:"视频创作",detail:"从文字或画面开始"},
  {id:"canvas",title:"无限画布",detail:"打开或新建画布"},
  {id:"storyboard",title:"分镜创作",detail:"套用多镜头脚本"},
];

export function StudioShortcuts({ onAction }: Pick<CreativeGalleryProps, "onAction">) {
  return <section className={styles.shortcuts} aria-label="快捷创作">
    {actions.map(({id, title, detail}) => (
      <button type="button" key={id} aria-label={title} className={styles.action} data-kind={id} onClick={() => onAction(id)}>
        <strong>{title}</strong><small>{detail}</small>
        <span aria-hidden="true" className={styles.art}>
          <span className={styles.plate}>
            <Cover image={"studio-" + id} />
            {id === "video" && <Play className={styles.play} fill="currentColor" size={20} />}
          </span>
        </span>
      </button>
    ))}
  </section>;
}

function Cover({ image }: { image: string }) {
  return <Image src={`/creative/${image}.webp`} alt="" fill unoptimized style={{ objectFit: "cover" }} />;
}

function InspirationDetail({ item, onClose, onApply }: {
  item: Inspiration;
  onClose: () => void;
  onApply: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(item.prompt);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <dialog ref={dialog} className={styles.detail} aria-labelledby="inspiration-detail-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.detailInterior}>
        <div className={styles.detailImage}><Cover image={item.image} /></div>
        <button type="button" className={styles.closeDetail} onClick={onClose} aria-label="关闭灵感详情"><X size={17} /></button>
        <div className={styles.detailBody}>
          <small>{item.category}</small>
          <h2 id="inspiration-detail-title">{item.title}</h2>
          {item.credit && <p className={styles.credit}>{item.credit}</p>}
          <h3>提示词内容</h3>
          <p className={styles.prompt}>{item.prompt}</p>
          <footer>
            <button type="button" onClick={() => void copyPrompt()}>
              {copyStatus === "copied" ? <Check size={15} /> : <Copy size={15} />}
              {copyStatus === "copied" ? "已复制" : "复制提示词"}
            </button>
            <button type="button" className={styles.applyPrompt} onClick={onApply}>使用提示词<ArrowUpRight size={16} /></button>
          </footer>
          {copyStatus === "failed" && <small role="status">请选中提示词文字复制。</small>}
        </div>
      </div>
    </dialog>
  );
}

export function CreativeGallery({ onInspiration, onAction, showShortcuts = true }: CreativeGalleryProps) {
  const saved = useStudioBookmarks("art");
  const [onlySaved,setOnlySaved] = useState(false);
  const [category, setCategory] = useState("精选");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("featured");
  const [detail, setDetail] = useState<Inspiration | null>(null);

  const search = query.trim().toLowerCase();
  const filtered = creativeInspirations.filter((item) =>
    (!onlySaved || saved.ids.has(item.image)) && (category === "精选" || item.category === category)
    && [item.title, item.category, item.prompt].some((value) => value.toLowerCase().includes(search))
  );
  if (sort === "title") filtered.sort((left, right) => left.title.localeCompare(right.title, "zh-CN"));

  return (
    <div className={styles.gallery}>
      {showShortcuts && <StudioShortcuts onAction={onAction} />}
      <section className={styles.inspirations} aria-label="灵感图库">
        <div className={styles.sectionTitle}>
          <h2>灵感广场</h2>
          <button className={styles.liked} type="button" aria-pressed={onlySaved} onClick={()=>setOnlySaved(!onlySaved)}>
            <Heart size={15} fill={onlySaved?"currentColor":"none"}/>我的收藏{saved.ids.size ? " "+saved.ids.size : ""}
          </button>
          {saved.temporary && <small role="status">收藏仅在当前页面保留</small>}
          <div className={styles.searchTools}>
            <select aria-label="灵感排序" className={styles.sort} value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="featured">精选顺序</option>
              <option value="title">按标题</option>
            </select>
            <label className={styles.search}>
              <Search size={16} aria-hidden />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索灵感与提示词" aria-label="搜索灵感与提示词" />
            </label>
          </div>

        </div>
        <div className={styles.filters}>
          <div className={styles.categories} aria-label="灵感分类" role="group">
            {categories.map((name) => (
              <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>
                {name === "精选" && <Sparkles size={14} aria-hidden />}
                {name}
              </button>
            ))}
          </div>
        </div>
        {filtered.length > 0 ? (
          <div className={styles.cards}>
            {filtered.map((item) => (
              <article key={item.image} className={styles.card} data-art={item.image}>
                <button type="button" className={styles.cardCover} aria-label={`查看灵感：${item.title}`} onClick={() => setDetail(item)}>
                  <Cover image={item.image} />
                </button>
                <button type="button" className={styles.like} aria-pressed={saved.ids.has(item.image)}
                  aria-label={"收藏灵感："+item.title} title={saved.ids.has(item.image)?"取消收藏":"收藏灵感"} onClick={()=>saved.toggle(item.image)}>
                  <Heart size={15} fill={saved.ids.has(item.image)?"currentColor":"none"}/>
                </button>
                <span className={styles.cardText}><strong>{item.title}</strong><small>{item.category}</small></span>
                <button type="button" className={styles.cardApply} aria-label={`使用灵感：${item.title}`} title="使用提示词" onClick={() => onInspiration(item.prompt, "image")}>
                  <ArrowUpRight size={16} />
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className={styles.empty} role="status">
            {onlySaved && !saved.ids.size ? "还没有收藏，点击灵感图上的心形即可收藏" : "没有找到匹配的灵感"}
            <button type="button" onClick={() => { setOnlySaved(false); setQuery(""); setCategory("精选"); }}>查看全部灵感</button>
          </div>
        )}
      </section>
      {detail && <InspirationDetail item={detail} onClose={() => setDetail(null)} onApply={() => {
        setDetail(null);
        onInspiration(detail.prompt, "image");
      }} />}
    </div>
  );
}
