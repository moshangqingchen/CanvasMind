"use client";

import dynamic from "next/dynamic";
import { Bookmark, Check, ChevronDown, CircleAlert, Clapperboard, Columns2, Copy, Download, Ellipsis, Expand, FolderOpen, Frame, ImageOff, ImagePlus, Info, LoaderCircle, Maximize2, MessageSquare, Plus, Quote, RefreshCw, SlidersHorizontal, SquarePen, Waves } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { downloadAssetPreferLocal } from "../lib/asset-download";
import { assetDownloadLabel, latestAssetDownload, revealAssetDownload, useAssetDownloadStore } from "../lib/asset-download-status";
import type { CreativeTurn } from "../lib/creative-thread";
import { localizeRunError } from "../lib/error-localization";
import { imageOutputDimensionNotice, imageOutputTransparencyLabel } from "../lib/image-output-notice";
import { isPendingGeneratedResultStatus, pendingGeneratedResultLabel } from "../lib/pending-run-reconciliation";
import { resultElapsed, resultFileSize } from "../lib/result-provenance";
import { safeErrorDisplay } from "../lib/safe-error-display";
import { taskConnectionLabel, taskOutcomeLabel, taskOutcomeNote } from "../lib/task-evidence";
import { creativeParameterPreview } from "../lib/creative-parameter-context";
import type { loadCreativeCatalog } from "../lib/creative-workflow";
import type { CreativeDraft, CreativePrompt, CreativeReference } from "./creative-composer";
import type { AssetView } from "./types";
import { generationPercent } from "../lib/response-progress";
import { GenerationProgress, ResponseProgress } from "./response-progress";
import styles from "./creative-thread-view.module.css";

const ResultViewer = dynamic(() => import("./creative-result-viewer").then(mod => mod.CreativeResultViewer), { ssr: false });
const TurnTransfer = dynamic(() => import("./creative-turn-transfer").then(mod => mod.CreativeTurnTransfer), { ssr: false });

interface CreativeThreadViewProps {
  turns: CreativeTurn[];
  catalog?: Awaited<ReturnType<typeof loadCreativeCatalog>>;
  onEdit: (draft: CreativeDraft) => void;
  onReusePrompt?: (content: CreativePrompt, missing: number) => void;
  onUseParameters?: (draft: CreativeDraft) => void;
  onSaveTemplate?: (draft: CreativeDraft) => void;
  onRegenerate: (draft: CreativeDraft) => void;
  onAttach: (asset: AssetView) => void;
  onPreview: (asset: AssetView) => void;
  busy: boolean;
}
type Actions = Omit<CreativeThreadViewProps, "turns"> & {
  onTransfer: (turn: CreativeTurn, existing: boolean) => void;
  onImmerse: (key: string) => void;
};

function videoDraft(asset: AssetView): CreativeDraft {
  return { mode: "video", prompt: "", files: [], assets: [asset],
    references: [{ key: "asset:" + asset.id, kind: "asset", asset }] };
}

const dateFormat = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const parameterLabels: Record<string, string> = {
  aspectRatio: "比例", aspect_ratio: "比例", ratio: "比例", resolution: "分辨率", imageSize: "图片尺寸", image_size: "图片尺寸",
  size: "尺寸", width: "宽度", height: "高度", quality: "质量", n: "数量", output_format: "格式", outputFormat: "格式",
  series: "模型系列", tier: "档位",
  background: "背景", duration: "时长", durationSeconds: "时长（秒）", seconds: "时长（秒）", fps: "帧率", seed: "随机种子",
  mode: "模式", generate_audio: "生成音频", generateAudio: "生成音频", watermark: "水印", style: "风格",
  size_tier: "分辨率档位", image_quality: "图片质量", output_quality: "输出质量", output_compression: "输出压缩",
  response_format: "返回方式", audio: "音频", negative_prompt: "反向提示词", reference_mode: "参考模式",
};

function setting(values: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = values[key];
    if (typeof value === "number" || (typeof value === "string" && value.trim())) return String(value);
  }
}

function Reference({ item, onPreview }: { item: CreativeReference; onPreview: Actions["onPreview"] }) {
  const file = item.kind === "file" ? item.file : undefined;
  const asset = item.kind === "asset" ? item.asset : undefined;
  const source = asset && `/api/assets/${encodeURIComponent(asset.id)}/preview?size=160`;
  const kind = asset?.kind ?? file?.type.split("/")[0];
  const name = asset?.name ?? file?.name;
  const preview = useCallback((image: HTMLImageElement | null) => {
    if (!image) return;
    const url = file ? URL.createObjectURL(file) : source;
    if (!url) return;
    image.src = url;
    return () => { if (file) URL.revokeObjectURL(url); };
  }, [file, source]);
  const Icon = kind === "video" ? Clapperboard : kind === "audio" ? Waves : ImageOff;
  const content = <>
    <Icon size={16} aria-hidden="true"/>
    {kind === "image" && <img alt="" ref={preview} loading="lazy" onError={event => { event.currentTarget.hidden = true; }}/>}
  </>;
  return asset
    ? <button type="button" className={styles.reference} onClick={() => onPreview(asset)} aria-label={`预览参考素材 · ${name}`} title={name}>{content}</button>
    : <span className={styles.reference} role="img" aria-label={name} title={name}>{content}</span>;
}

function Output({ asset, busy, onPreview, onAttach, onEdit, immerse }: Pick<Actions, "busy" | "onPreview" | "onAttach" | "onEdit"> & { asset: AssetView; immerse: () => void }) {
  const [previewFailed, setPreviewFailed] = useState(false);
  const [original, setOriginal] = useState(false);
  const download = useAssetDownloadStore(state => latestAssetDownload(state, asset.id));
  const downloading = download && ["preparing", "pending", "progressing"].includes(download.state);
  const src = `/api/assets/${encodeURIComponent(asset.id)}`;
  const width = Number(asset.metadata.width);
  const height = Number(asset.metadata.height);
  const dimensions = width > 0 && height > 0 ? { width, height } : {};
  const fakeVideo = asset.kind === "video" && asset.metadata.fake === true;
  return <figure className={styles.output}>
    <div className={styles.media}>
      {previewFailed || fakeVideo ? <span className={styles.unavailable}>
        <ImageOff size={19}/>{fakeVideo ? "模拟视频结果" : "预览不可用，可尝试下载原件"}
      </span> : asset.kind === "video"
        ? <video src={src + "/content"} controls playsInline preload="metadata" {...dimensions} aria-label={asset.name} onError={() => setPreviewFailed(true)}/>
        : <button className={styles.image} type="button" aria-label={`查看大图 · ${asset.name}`} onClick={() => onPreview(asset)}>
          <img alt={asset.name} loading="lazy" decoding="async" {...dimensions}
            src={src + (original ? "/content" : "/preview?size=1200")} onError={() => original ? setPreviewFailed(true) : setOriginal(true)}/>
        </button>}
      <div className={styles.tools}>
        <button type="button" aria-label="查看大图或视频" title="放大预览" onClick={() => onPreview(asset)}><Maximize2 size={16}/></button>
        <button type="button" aria-label="沉浸查看本作品" title="沉浸查看" onClick={immerse}><Expand size={15}/></button>
        <button type="button" disabled={busy} aria-label="用作参考" title="用作参考" onClick={() => onAttach(asset)}><ImagePlus size={17}/></button>
        {asset.kind === "image" && <button type="button" disabled={busy} aria-label={"图转视频 · " + asset.name} title="从图片继续制作视频" onClick={() => onEdit(videoDraft(asset))}><Clapperboard size={16}/></button>}
        <button type="button" disabled={downloading} title="下载原件" aria-label="下载原件"
          onClick={() => { void downloadAssetPreferLocal(asset.id, asset.name).catch(() => { /* Failure is recorded in the download store. */ }); }}>
          {downloading ? <LoaderCircle className={styles.spinner} size={16}/> : <Download size={16}/>}
        </button>
      </div>
    </div>
    {download && <figcaption role="status">{download.error || assetDownloadLabel(download)}
      {download.native && download.state === "completed" && <button type="button" onClick={() => void revealAssetDownload(download.id)}><FolderOpen size={14}/>打开所在文件夹</button>}
    </figcaption>}
  </figure>;
}

const previewLines = 3;

/** Measure wrapped lines, including explicit line breaks, without shortening the source text. */
export function PromptPreview({ prompt }: { prompt: string }) {
  const id = useId();
  const body = useRef<HTMLSpanElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const expanded = open && long;
  useLayoutEffect(() => {
    const text = body.current;
    if (!text) return;
    const observer = new ResizeObserver(() => {
      const line = parseFloat(getComputedStyle(text).lineHeight);
      setLong(text.getBoundingClientRect().height > previewLines * line + 1);
    });
    // Observe the uncut content so resizing the window works in either state.
    observer.observe(text);
    return () => observer.disconnect();
  }, []);
  function toggle() {
    setOpen(!expanded);
    if (expanded) requestAnimationFrame(() => {
      body.current?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }
  return <>
    <span id={id} className={styles.prompt} data-long={long} style={{ maxHeight: expanded ? undefined : previewLines + "lh" }}>
      <span ref={body}>{prompt}</span>
    </span>
    {long && <button type="button" className={styles.promptToggle} aria-expanded={expanded} aria-controls={id}
      onClick={toggle}>{expanded ? "收起" : "展开全文"}<ChevronDown aria-hidden size={14}/></button>}
  </>;
}

function CopyPrompt({ prompt }: { prompt: string }) {
  const [result, setResult] = useState("");
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(""), 2500);
    return () => window.clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setResult("已复制");
    } catch { setResult("请选中文字手动复制"); }
  }
  return <button type="button" onClick={copy} title="复制提示词" aria-label="复制提示词">
    {result === "已复制" ? <Check size={15}/> : <Copy size={15}/>}<span role="status">{result}</span>
  </button>;
}

function Turn({ turn, catalog, busy, onEdit, onReusePrompt, onUseParameters, onSaveTemplate, onRegenerate, onAttach, onPreview, onTransfer, onImmerse }: Actions & { turn: CreativeTurn }) {
  const [expanded, setExpanded] = useState(false);
  const [more, setMore] = useState(false);
  const moreId = useId();
  const detailsId = useId();
  const { draft, snapshot: { run, nodes }, outputs } = turn;
  // A reference input also has an output ID. Its completion says nothing about the generator.
  const node = nodes.find(item => item.nodeId === run.nodeId) ?? nodes.find(item => item.request?.model)
    ?? nodes.find(item => item.errorJson) ?? nodes.find(item => item.outputAssetIds.some(id => outputs.some(a => a.id === id)));
  const request = node?.request;
  const prompt = draft.prompt || request?.prompt || "";
  const referenceImages = draft.references.filter(item =>
    item.kind === "asset" ? item.asset.kind === "image" : item.file.type.startsWith("image/"));
  const canReuse = Boolean(prompt.trim() || referenceImages.length);
  const model = request?.model || draft.modelId;
  const parameters = { ...draft.parameters, ...request?.parameters };
  const ratio = setting(parameters, "aspectRatio", "aspect_ratio", "ratio");
  const resolution = setting(parameters, "resolution", "size_tier", "imageSize", "image_size", "size");
  const duration = setting(parameters, "duration", "durationSeconds", "seconds");
  const summary = [model, ratio, resolution, duration && (/^\d+(\.\d+)?$/.test(duration) ? duration + " 秒" : duration)].filter(Boolean);
  const date = new Date(run.createdAt);
  const timestamp = Number.isFinite(date.valueOf()) ? dateFormat.format(date) : "";
  const status = node && isPendingGeneratedResultStatus(run.status) && isPendingGeneratedResultStatus(node.status)
    ? node.status : run.status;
  const pending = isPendingGeneratedResultStatus(status);
  const label = taskOutcomeLabel(status, node?.taskEvidence, node?.recoveryAction, outputs.length > 0)
    ?? pendingGeneratedResultLabel(status, request?.submissionPhase, node?.taskEvidence?.status);
  const error = localizeRunError(node?.errorJson, { provider: request?.provider, supplier: request?.supplier,
    status, providerTaskStatus: node?.taskEvidence?.status });
  const uncertain = status === "needs_attention" || run.canRecoverOutputs || run.canResume ||
    node?.recoveryAction === "resume_poll" || node?.recoveryAction === "resume_archive" ||
    (error?.submissionMayHaveOccurred && node?.taskEvidence?.status !== "failed");
  const note = taskOutcomeNote(status, node?.taskEvidence, node?.recoveryAction, outputs.length > 0);
  const media = outputs.filter(asset => asset.kind === "image" || asset.kind === "video");
  const missing = turn.missingReferenceCount ?? 0;
  const repeat = useMemo(() => {
    if (!catalog || missing || !draft.modelId || !draft.connectionId) return;
    const candidate = catalog.choices.find(item => item.connectionId === draft.connectionId &&
      item.model.id === draft.modelId && item.nodeType === draft.mode + "-generation");
    const connection = catalog.connections.find(item => item.id === draft.connectionId);
    // Never use a same-name model from a different group, nor an old charge as a new quote.
    if (!candidate || !connection) return;
    const values = draft.parameters ?? {};
    const preview = creativeParameterPreview({ ...candidate, connection, parameters: values,
      candidates: [candidate], qualityMode: draft.qualityMode }, values, draft.references, draft.prompt);
    return {
      cost: !preview.problem && draft.parameters && preview.priceText !== "—" ? preview.priceLabel + " " + preview.priceText : "",
      missingHint: preview.missingHint,
      referenceHint: preview.referenceHint,
    };
  }, [catalog, draft, missing]);
  const repeatHint = repeat?.missingHint ? repeat.missingHint + "。可通过「重新编辑」补齐。" : "";
  const ratioParts = (ratio || resolution || "").match(/^(\d+)\s*[:x×]\s*(\d+)$/i);
  const requestedRatio = ratioParts && Number(ratioParts[1]) / Number(ratioParts[2]);
  const aspectRatio = requestedRatio && Number.isFinite(requestedRatio) ? Math.min(3, Math.max(0.5, requestedRatio)) : draft.mode === "video" ? 16/9 : 1;
  return <article className={styles.turn} data-creative-turn="" data-run-id={run.id} aria-label={`${draft.mode === "image" ? "图片" : "视频"}生成 · ${timestamp}`}>
    <header className={styles.heading}>
      {prompt && <PromptPreview prompt={prompt}/>}
      <span className={styles.summary}>
        {timestamp && <time dateTime={run.createdAt} title={timestamp}>{timestamp.slice(5, 16)}</time>}
        {summary.map((value, index) => <span key={index}>{value}</span>)}
        <button type="button" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded(value => !value)}>
          {expanded ? "收起详情" : "详细信息"}<Info size={13}/>
        </button>
      </span>
    </header>
    {expanded && <dl className={styles.details} id={detailsId}>
      <dt>生成状态</dt><dd>{label}</dd>
      {timestamp && <><dt>创建时间</dt><dd>{timestamp}</dd></>}
      {!pending && node?.updatedAt && <><dt>耗时</dt><dd>{resultElapsed(run.createdAt, node.updatedAt)}</dd></>}
      {request && <><dt>供应商与分组</dt><dd>{taskConnectionLabel(request)}</dd></>}
      {model && <><dt>{request?.model ? "请求模型" : "所选模型"}</dt><dd>{model}</dd></>}
      {request?.prompt && request.prompt !== prompt && <><dt>请求提示词</dt><dd><PromptPreview prompt={request.prompt}/></dd></>}
      {Object.entries(parameters).map(([key, value]) =>
        (request?.parameters || Object.hasOwn(parameterLabels, key)) && ["string", "boolean", "number"].includes(typeof value) && value !== ""
          ? <Fragment key={key}><dt title={key}>{Object.hasOwn(parameterLabels, key) ? parameterLabels[key] : key}</dt><dd>{typeof value === "boolean" ? (value ? "是" : "否") : String(value)}</dd></Fragment>
          : null)}
      {media.map(asset => <Fragment key={asset.id}><dt>结果文件</dt><dd>{[
        asset.name, asset.mimeType, resultFileSize(asset.size),
        asset.metadata.width && asset.metadata.height ? `${asset.metadata.width} × ${asset.metadata.height}` : null,
        imageOutputTransparencyLabel(asset), imageOutputDimensionNotice(asset),
      ].filter(Boolean).join(" · ")}</dd></Fragment>)}
      <dt>运行编号</dt><dd>{run.id}</dd>
      {node?.taskEvidence?.taskId && <><dt>供应商任务号</dt><dd>{node.taskEvidence.taskId}</dd></>}
    </dl>}
    {draft.references.length > 0 && <div className={styles.references} role="group" aria-label="参考素材">
      {draft.references.map(item => <Reference key={item.key} item={item} onPreview={onPreview}/>)}
    </div>}
    {missing > 0 && <div className={styles.status} role="status">
      <CircleAlert size={17}/>有 {missing} 份原参考素材已不可用。请重新编辑，补齐素材并核对顺序后再生成。
    </div>}
    {media.length > 0 && <div className={styles.outputs}>
      {media.map(asset => <Output key={asset.id} asset={asset} busy={busy} onAttach={onAttach} onPreview={onPreview}
        onEdit={onEdit} immerse={() => onImmerse(run.id + "/" + asset.id)}/>)}
    </div>}
    {pending ? <div className={media.length ? styles.status : styles.pending} role="status"
      style={media.length ? undefined : { aspectRatio, width: `min(100%, calc(var(--media-height) * ${aspectRatio}))` }}>
      <LoaderCircle className={styles.spinner} size={19}/>
      <div className={styles.pendingText}>
        {label}
        {request?.transfer ? <ResponseProgress transfer={request.transfer} />
          : <GenerationProgress percent={generationPercent(node ?? run, run.progress)} />}
      </div>
    </div> : status !== "succeeded" || !media.length ? <div className={styles.status} role="status">
      <CircleAlert size={17}/><div>
        <strong>{status === "succeeded" ? "生成已完成，暂未读取到结果文件" : label}</strong>
        {error?.message && error.message !== label && <p>{safeErrorDisplay(error.message)}</p>}
        {(note || uncertain) && <p>{note || "请先核对原任务状态与扣费记录。"}</p>}
      </div>
    </div> : null}
    <footer className={styles.actions}>
      <button type="button" disabled={busy} onClick={() => onEdit(draft)} title="恢复本轮提示词、参考素材、模型和参数"><SquarePen size={15}/>重新编辑</button>
      {onReusePrompt && <button type="button" disabled={busy || !canReuse}
        title={!canReuse ? "本轮没有可复用的提示词或参考图" : referenceImages.length
          ? "替换提示词和参考图，保留当前模型和参数" : "替换提示词并清空参考素材，保留当前模型和参数"}
        onClick={() => onReusePrompt({ prompt, references: referenceImages }, missing)}>
        <Quote size={15} aria-hidden="true"/>提示词复用
      </button>}
      {media.length > 0 && <button type="button" disabled={busy} onClick={() => onTransfer(turn, false)} title="保留成品和本轮输入，仅创建画布"><Frame size={15}/>转为画布</button>}
      <button type="button" aria-label="重新生成" disabled={busy || pending || uncertain || missing > 0 || !!repeatHint} onClick={() => onRegenerate(draft)}
        title={pending ? "请等待本轮生成结束" : uncertain ? "请先核对原任务状态" : missing > 0 ? "请先补齐原参考素材" : repeatHint || repeat?.referenceHint || repeat?.cost || "使用本轮设置提交新任务，可能产生费用"}>
        <RefreshCw size={15}/>重新生成
        <small>{[repeat?.cost, repeat?.missingHint].filter(Boolean).join(" · ") || "可能产生费用"}</small>
      </button>
      {prompt && <CopyPrompt prompt={prompt}/>}
      <button type="button" aria-label="更多操作" title="更多操作" aria-expanded={more} aria-controls={moreId} onClick={() => setMore(!more)}><Ellipsis size={16}/></button>
      {more && <div id={moreId} className={styles.additional}>
        {media.length > 0 && <button type="button" disabled={busy} onClick={() => onTransfer(turn, true)}><Plus size={14}/>加入已有画布</button>}
        <button type="button" disabled={busy} onClick={() => {
          if (onUseParameters) onUseParameters(draft);
          else onEdit({ ...draft, prompt: "", references: [], files: [], assets: [] });
        }}><SlidersHorizontal size={14}/>使用相同参数</button>
        {onSaveTemplate && <button type="button" disabled={busy} onClick={() => onSaveTemplate(draft)}><Bookmark size={14}/>保存为模板</button>}
        {media.filter(item => item.kind === "image").map((asset, i) =>
          <button key={asset.id} type="button" disabled={busy} onClick={() => onEdit(videoDraft(asset))} title={asset.name}><Clapperboard size={14}/>
            {media.length === 1 ? "从图片继续制作视频" : "用图片 " + (i + 1) + " 制作视频"}
          </button>)}
      </div>}
    </footer>
  </article>;
}

export function CreativeThreadView({ turns, ...actions }: CreativeThreadViewProps) {
  const [viewer, setViewer] = useState<{ start: string; compare: boolean }>();
  const [transfer, setTransfer] = useState<{ turn: CreativeTurn; existing: boolean }>();
  const frames = useMemo(() => turns.flatMap(turn => turn.outputs.filter(asset => asset.kind === "image" || asset.kind === "video")
    .map(asset => ({ turn, asset, key: turn.snapshot.run.id + "/" + asset.id }))), [turns]);
  const images = frames.filter(frame => frame.asset.kind === "image");
  const latest = frames.at(-1);
  return <>
    {latest && <div className={styles.views} role="group" aria-label="结果视图">
      <span aria-current="true"><MessageSquare size={14}/>对话</span>
      <button type="button" onClick={() => setViewer({ start: latest.key, compare: false })}><Expand size={14}/>沉浸</button>
      <button type="button" disabled={images.length < 2} title={images.length < 2 ? "至少需要两张已生成的图片" : "选择 2–4 张图片同步缩放"}
        onClick={() => setViewer({ start: images.at(-1)!.key, compare: true })}><Columns2 size={14}/>对比版本</button>
    </div>}
    <div className={styles.thread}>{turns.map(turn => <Turn key={turn.snapshot.run.id} turn={turn} {...actions}
      onImmerse={start => setViewer({ start, compare: false })} onTransfer={(item, existing) => setTransfer({ turn: item, existing })}/>)}</div>
    {viewer && <ResultViewer frames={frames} {...viewer} close={() => setViewer(undefined)}/>}
    {transfer && <TurnTransfer {...transfer} close={() => setTransfer(undefined)}/>}
  </>;
}
