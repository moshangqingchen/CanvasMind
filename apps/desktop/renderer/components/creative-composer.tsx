"use client";

import { Aperture, ArrowUp, BookOpen, Check, ChevronDown, Clapperboard, FolderOpen, Image as ImageIcon, Plus, LoaderCircle, Maximize2, Minimize2, RefreshCw, SlidersHorizontal, Sparkles, Waves } from "lucide-react";
import {
  useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject,
} from "react";
import dynamic from "next/dynamic";
import type { CanvasModelSearchCandidate } from "../lib/canvas-model-search";
import type { ProviderConnectionView } from "../lib/client-api";
import { useAssetPage } from "../lib/use-asset-page";
import { findOperationAlternatives } from "../lib/generation-operation-presentation";
import { filesFromClipboard } from "../lib/dropped-media";
import { useAnchoredSurface } from "./ui/useAnchoredSurface";
import { creativeParameterPreview, useCreativeReferenceDurations, type CreativeParameterContext } from "../lib/creative-parameter-context";
import { creativeInspirations } from "./creative-gallery";
import { CreativeReferences, localReference } from "./creative-composer-references";
import { CreativeModelPicker, creativeModelRoute } from "./creative-model-picker";
import { SupplierBalance } from "./supplier-balance";
import type { AssetView, CanvasNodeData } from "./types";
import styles from "./creative-composer.module.css";

const CreativeParameterPanel = dynamic(
  () => import("./creative-parameter-panel").then(module => module.CreativeParameterPanel),
  { ssr: false },
);

export type CreativeMode = "image" | "video";
export type CreativeReference = { key: string } & ({ kind: "file"; file: File } | { kind: "asset"; asset: AssetView });
export interface CreativeDraft {
  mode: CreativeMode;
  prompt: string;
  references: CreativeReference[];
  files: File[];
  assets: AssetView[];
  connectionId?: string;
  modelId?: string;
  parameters?: Record<string, unknown>;
  qualityMode?: CanvasNodeData["qualityMode"];
}
export type CreativePrompt = Pick<CreativeDraft, "prompt" | "references">;
export type CreativeRestore = { nonce: number } & ({ draft: CreativeDraft } | { content: CreativePrompt });

interface ComposerProps {
  catalog: ReturnType<typeof useCreativeCatalog>;
  reviewing?: boolean;
  workflow?: "generate" | "canvas";
  restore?: CreativeRestore;
  draftRef?: RefObject<CreativeDraft | null>;
  mode: CreativeMode;
  onModeChange: (mode: CreativeMode) => void;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  onCreate: (draft: CreativeDraft) => Promise<void>;
  onSettings: () => void;
  settingsOpen?: boolean;
  onSkills?: () => void;
  incomingAsset?: { asset: AssetView; nonce: number };
}

type Selection = Pick<CreativeDraft, "connectionId" | "modelId"> & { fromDefault?: boolean };
type SavedParameters = Pick<CreativeDraft, "parameters" | "qualityMode">;
const parameterKey = (mode: CreativeMode, connectionId: string, modelId: string) =>
  JSON.stringify([mode, connectionId, modelId]);

type Panel = "mode" | "model" | "parameters" | "assets" | "prompts";
const modeLabels = { image: "图片生成", video: "视频生成" } as const;

function includeAsset(current: CreativeReference[], asset: AssetView): CreativeReference[] {
  if (asset.kind === "text" || asset.metadata.purpose === "supplier-verification" ||
    current.some(ref => ref.kind === "asset" && ref.asset.id === asset.id)) return current;
  return [...current, { key: `asset:${asset.id}`, kind: "asset", asset }];
}

function moveModeFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  const current = options.indexOf(document.activeElement as HTMLButtonElement);
  let index = event.key === "Home" ? 0 : options.length - 1;
  if (event.key.startsWith("Arrow")) index = (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
  event.preventDefault();
  options[index]?.focus();
}

function describeFailure(error: unknown) {
  return {
    error: error instanceof Error ? error.message : "读取失败，请重试",
    setupRequired: error instanceof Error && "code" in error && error.code === "MODEL_SETUP_REQUIRED",
  };
}

async function readCatalog() {
  return (await import("../lib/creative-workflow")).loadCreativeCatalog();
}

/** One live catalog powers both the composer and the cost of repeating a turn. */
export function useCreativeCatalog(settingsOpen: boolean) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(current => current + 1), []);
  const request = useMemo(() => ({ settingsOpen, attempt }), [settingsOpen, attempt]);
  const [result, setResult] = useState<{ request: typeof request; value?: Awaited<ReturnType<typeof readCatalog>>; error?: string }>();
  useEffect(() => {
    if (request.settingsOpen) return;
    let generation = 0;
    const refresh = async () => {
      const current = ++generation;
      try {
        const value = await readCatalog();
        if (generation === current) setResult({ request, value });
      } catch (error) {
        if (generation === current) setResult({ request, ...describeFailure(error) });
      }
    };
    // Skip obsolete loads on unmount and keep the last catalog usable during a background refresh.
    queueMicrotask(() => { if (!generation) void refresh(); });
    window.addEventListener("supplier-catalog-upgraded", refresh);
    return () => {
      generation++;
      window.removeEventListener("supplier-catalog-upgraded", refresh);
    };
  }, [request]);
  const current = result?.request === request ? result : undefined;
  return useMemo(() => ({ value: current?.value, error: current?.error, retry }), [current, retry]);
}

/** The connection owns the account. A display name or inferred legacy label may match several accounts. */
function indexCreativeConnections(connections: readonly ProviderConnectionView[], candidates: readonly CanvasModelSearchCandidate[]) {
  const index = new Map(connections.map(connection => {
    const id = connection.config.supplierId;
    const supplierId = !connection.supplierIdentityProjected && typeof id === "string" && id.trim() ? id : undefined;
    return [connection.id, { connection, supplierId, models: [] as CanvasModelSearchCandidate["model"][] }] as const;
  }));
  for (const candidate of candidates) index.get(candidate.connectionId)?.models.push(candidate.model);
  return index;
}

/** Place only the open menu in the top layer, keeping its trigger and focus order intact. */
function ComposerPopup({ id, panel, label, trigger, onClose, children }: {
  id?: string; panel: Exclude<Panel, "parameters">; label: string;
  trigger: RefObject<HTMLButtonElement | null>; onClose: () => void; children: ReactNode;
}) {
  const host = useRef<HTMLElement | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const width = panel === "model" ? 486 : panel === "mode" ? 220 : 336;
  useLayoutEffect(() => { host.current = popup.current?.parentElement ?? null; }, []);
  useAnchoredSurface({
    open: true, hostRef: host, triggerRef: trigger, surfaceRef: popup, minWidth: width, maxWidth: width, onClose,
  });
  useLayoutEffect(() => {
    const selector = panel === "mode" ? '[aria-pressed="true"]' : panel === "assets" ? "input" : panel === "prompts" ? "button" : "";
    if (selector) popup.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }, [panel]);
  return <div data-composer-popup data-composer-panel={panel} ref={popup} popover="manual" id={id}
    role="group" aria-label={label} className={`${styles.popover} ${panel === "model" ? styles.modelPanel : panel === "mode" ? styles.modes : ""}`}
    onBlur={event => {
      const next = event.relatedTarget;
      if (next && !host.current?.contains(next)) onClose();
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.target instanceof HTMLInputElement && event.key === "Enter") event.preventDefault();
      if (panel === "mode" || panel === "prompts") moveModeFocus(event);
    }}>
    {children}
  </div>;
}

export function CreativeComposer({
  catalog, mode, onModeChange, prompt, onPromptChange, onCreate, onSettings, settingsOpen, onSkills, incomingAsset, workflow = "generate", restore, draftRef, reviewing,
}: ComposerProps) {
  const [references, setReferences] = useState<CreativeReference[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const parameterTrigger = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const [query, setQuery] = useState("");
  const [assetRetry, setAssetRetry] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState<Partial<Record<CreativeMode, Selection>>>({});
  const [drafts, setDrafts] = useState<Record<string, SavedParameters>>({});
  const [submitError, setSubmitError] = useState("");
  const [creating, setCreating] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const editVersion = useRef(0);
  const lastRestore = useRef<number | undefined>(undefined);
  const route = selected[mode];
  const choices = catalog.value?.choices;
  const candidates = useMemo(() => choices?.filter(item => item.nodeType === `${mode}-generation`), [choices, mode]);
  const connections = useMemo(() => indexCreativeConnections(catalog.value?.connections ?? [], candidates ?? []), [catalog.value, candidates]);
  const model = route && candidates?.find(candidate =>
    candidate.connectionId === route.connectionId && candidate.model.id === route.modelId);
  const { context, setupRequired, error } = useMemo<{
    context?: CreativeParameterContext; setupRequired?: boolean; error?: string;
  }>(() => {
    if (!catalog.value) return { error: catalog.error };
    if (route && !model) return { error: "原连接或型号已不可用，请重新选择模型。" };
    try { return { context: catalog.value.resolve(mode, model) }; }
    catch (reason) { return describeFailure(reason); }
  }, [catalog.value, catalog.error, mode, model, route]);
  // Once a default has been shown, a catalog update must not silently change
  // the destination of the next request, even if another Key has the same ID.
  useEffect(() => {
    if (!context || route) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setSelected(current => current[mode] ? current : { ...current, [mode]: {
        connectionId: context.connection.id, modelId: context.model.id, fromDefault: true,
      } });
    });
    return () => { active = false; };
  }, [mode, context, route]);
  const library = useAssetPage({ query: query.trim(), limit: 40, mediaOnly: true }, panel === "assets", assetRetry);
  const lastAsset = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!restore || restore.nonce === lastRestore.current) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      lastRestore.current = restore.nonce;
      // Prompt reuse must leave both the active route and all per-model drafts intact.
      const content = "draft" in restore ? restore.draft : restore.content;
      onPromptChange(content.prompt);
      setReferences([...content.references]);
      if ("draft" in restore) {
        const { mode, connectionId, modelId, parameters, qualityMode } = restore.draft;
        onModeChange(mode);
        setSelected(connectionId || modelId || parameters ? { [mode]: { connectionId, modelId } } : {});
        setDrafts(connectionId && modelId ? {
          [parameterKey(mode, connectionId, modelId)]: { parameters: parameters && { ...parameters }, qualityMode },
        } : {});
      }
      setPanel(null);
      setSubmitError("");
      field.current?.focus({ preventScroll: true });
    });
    return () => { active = false; };
  }, [restore, onModeChange, onPromptChange]);
  useEffect(() => {
    if (!incomingAsset || incomingAsset.nonce === lastAsset.current) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      lastAsset.current = incomingAsset.nonce;
      setReferences(current => includeAsset(current, incomingAsset.asset));
      setSubmitError("");
      field.current?.focus({ preventScroll: true });
    });
    return () => { live = false; };
  }, [incomingAsset]);
  const editReferences = useCallback((items: CreativeReference[]) => {
    setReferences(items);
    setSubmitError("");
  }, []);
  const connectionId = route?.connectionId ?? context?.connection.id;
  const modelId = route?.modelId ?? context?.model.id;
  const activeKey = connectionId && modelId ? parameterKey(mode, connectionId, modelId) : undefined;
  const saved = activeKey ? drafts[activeKey] : undefined;
  const parameters = saved?.parameters ?? context?.parameters;
  const qualityMode = saved?.qualityMode ?? context?.qualityMode;
  const draft = useMemo<CreativeDraft>(() => ({
    mode, prompt, connectionId, modelId, parameters, qualityMode, references,
    files: references.flatMap(ref => ref.kind === "file" ? [ref.file] : []),
    assets: references.flatMap(ref => ref.kind === "asset" ? [ref.asset] : []),
  }), [mode, prompt, connectionId, modelId, parameters, qualityMode, references]);
  useLayoutEffect(() => {
    if (draftRef && (!restore || restore.nonce === lastRestore.current)) draftRef.current = draft;
  }, [draft, draftRef, restore]);
  // A completed request owns only the draft it captured. Keep edits made while
  // awaiting it, including a new restore with an identical prompt.
  useLayoutEffect(() => {
    editVersion.current++;
  }, [mode, prompt, references, activeKey, drafts, workflow, restore?.nonce, incomingAsset?.nonce]);
  const durations = useCreativeReferenceDurations(references);
  // The input and submit path always receive the live draft. Only the quote can lag a render.
  const previewPrompt = useDeferredValue(prompt);
  const preview = useMemo(
    () => context && parameters ? creativeParameterPreview(context, parameters, references, previewPrompt, durations) : undefined,
    [context, parameters, references, previewPrompt, durations],
  );
  const choice = useMemo(() => context?.candidates.find(candidate => candidate.key === context.key), [context]);
  const modelRoute = choice && creativeModelRoute(choice);
  const supplierId = context && connections.get(context.connection.id)?.supplierId;
  const pricing = previewPrompt === prompt && !preview?.problem ? preview : undefined;
  const missingHint = preview?.missingHint;
  const assetOptions = library.page.items;
  const hasImage = preview?.hasImage ?? false;
  const problem = preview?.problem;
  const options = useMemo(() => {
    if (!context || !problem) return [];
    return findOperationAlternatives({
      nodeType: context.nodeType, hasImageInput: hasImage, currentModelId: modelId,
      currentConnection: context.connection, candidates: [...connections.values()],
    });
  }, [connections, context, modelId, problem, hasImage]);
  // Only generation needs complete inputs. Saving an unfinished canvas remains available.
  const blocked = workflow === "generate" && Boolean(problem || missingHint);
  const chosenAssets = useMemo(() => new Set(references.flatMap(ref => ref.kind === "asset" ? [ref.asset.id] : [])), [references]);
  const ModeIcon = mode === "image" ? ImageIcon : Clapperboard;

  function openPanel(next: Panel, button: HTMLButtonElement) {
    trigger.current = button;
    if (next === "assets") { setQuery(""); }
    setPanel(current => current === next ? null : next);
  }
  function finishChoice() {
    close();
    trigger.current?.focus({ preventScroll: true });
  }
  function close() {
    setPanel(null);
  }
  function configure() {
    close();
    setSubmitError("");
    onSettings();
  }
  function choose(candidate: CanvasModelSearchCandidate | undefined, parameters?: Record<string, unknown>) {
    setSubmitError("");
    if (candidate && parameters) {
      const key = parameterKey(mode, candidate.connectionId, candidate.model.id);
      setDrafts(current => ({ ...current, [key]: { parameters, qualityMode: "custom" } }));
    }
    setSelected(current => ({ ...current, [mode]: candidate && { connectionId: candidate.connectionId, modelId: candidate.model.id } }));
    if (candidate === model && error) catalog.retry();
  }
  function toggleAsset(asset: AssetView) {
    setSubmitError("");
    setReferences(current => current.some(ref => ref.kind === "asset" && ref.asset.id === asset.id)
      ? current.filter(ref => ref.kind !== "asset" || ref.asset.id !== asset.id)
      : includeAsset(current, asset));
  }
  function addFiles(files: ArrayLike<File> | null) {
    if (!files?.length) return;
    const additions: CreativeReference[] = [];
    const invalid: string[] = [];
    for (const original of Array.from(files)) {
      const file = localReference(original);
      if (file) additions.push(file);
      else invalid.push(original.name);
    }
    setReferences(current => [...current, ...additions]);
    setSubmitError(invalid.length ? `未添加 ${invalid.join("、")}，请选择非空的图片、视频或音频文件。` : "");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || reviewing || blocked || panel || settingsOpen || (!prompt.trim() && !references.length)) return;
    if (setupRequired) { configure(); return; }
    if (!context || !connectionId || !modelId || !parameters) return;
    const version = editVersion.current;
    const restoreId = lastRestore.current;
    submitting.current = true;
    setCreating(true);
    setSubmitError("");
    try {
      await onCreate({ ...draft, references: [...references], parameters: { ...parameters } });
      if (workflow === "generate" && version === editVersion.current) {
        onPromptChange("");
        setReferences([]);
      }
    } catch (error) {
      if (restoreId !== lastRestore.current) return;
      if (error instanceof DOMException && error.name === "AbortError") {
        requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
        return;
      }
      const reason = describeFailure(error);
      if (version !== editVersion.current) setSubmitError(current => current || `上次提交：${reason.error}`);
      else if (reason.setupRequired) configure();
      else setSubmitError(reason.error);
    } finally {
      submitting.current = false;
      setCreating(false);
    }
  }

  const submitLabel = workflow === "canvas" ? "创建画布" : "生成";
  return <form className={styles.composer} aria-label="创作输入区" onSubmit={submit}
    aria-busy={creating && !reviewing} data-workflow={workflow} data-expanded={expanded} data-dragging={dragging}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDragging(true);
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    }}
    onDrop={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      addFiles(event.dataTransfer.files);
    }}>
    <fieldset className={styles.fields}>
      <div className={styles.entry} data-attachments={references.length > 0}>
        <div className={styles.attachments}>
          {references.length > 0 && <CreativeReferences items={references} onEdit={editReferences}/>}
          <button type="button" className={styles.add} aria-label="添加本地参考素材" title="添加本地图片、视频或音频" onClick={() => filesInput.current?.click()}>
            <Plus size={22} strokeWidth={1.65} aria-hidden="true"/>
          </button>
          <input ref={filesInput} aria-label="本地参考文件" type="file" accept="image/*,video/*,audio/*" hidden multiple onChange={event => { addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
        </div>
        <textarea ref={field} className={expanded ? styles.expanded : undefined} aria-label="创作提示词" value={prompt} placeholder={mode === "image" ? "描述你想创作的画面，或将参考素材拖到这里…" : "描述镜头、动作和氛围，或将参考素材拖到这里…"}
          onChange={event => { setSubmitError(""); onPromptChange(event.target.value); }}
          onPaste={event => {
            const files = filesFromClipboard(event.clipboardData);
            if (!files.length || event.clipboardData.getData("text/plain")) return;
            event.preventDefault();
            addFiles(files);
          }}
          onKeyDown={event => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              if (!event.repeat) event.currentTarget.form?.requestSubmit();
            }
          }} />
        <button type="button" className={styles.expand} title={expanded ? "收起输入框" : "展开输入框"} aria-label={expanded ? "收起输入框" : "展开输入框"} aria-expanded={expanded}
          onClick={() => { setExpanded(!expanded); field.current?.focus(); }}>{expanded ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
      </div>
      <div className={styles.toolbar}>
        <div className={styles.anchor}>
          <button className={styles.mode} type="button" data-composer-toggle aria-label="选择创作类型" aria-expanded={panel === "mode"} aria-controls={`${popupId}-mode`}
            onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); if (panel !== "mode") openPanel("mode", event.currentTarget); } }}
            onClick={event => openPanel("mode", event.currentTarget)}>
            <ModeIcon size={17}/>{modeLabels[mode]}<ChevronDown className={styles.chevron} size={13}/>
          </button>
          {panel === "mode" && <ComposerPopup panel="mode" trigger={trigger} onClose={close} id={`${popupId}-mode`} label="创作类型">
            <strong>创作类型</strong>
            <button type="button" disabled aria-label="Agent 模式"><Sparkles size={18}/>Agent 模式<small>暂未接入</small></button>
            {(["image", "video"] as const).map(kind => <button type="button" key={kind} aria-pressed={mode === kind} onClick={() => { setSubmitError(""); onModeChange(kind); finishChoice(); }}>
              {kind === "image" ? <ImageIcon size={18}/> : <Clapperboard size={18}/>} {modeLabels[kind]}{mode === kind && <Check className={styles.check} size={16}/>}
            </button>)}
            <button type="button" disabled aria-label="音频生成"><Waves size={18}/>音频生成<small>暂未接入</small></button>
          </ComposerPopup>}
        </div>
        <div className={`${styles.anchor} ${styles.modelAnchor}`}>
          <button type="button" data-composer-toggle className={styles.model} aria-label="选择创作模型" aria-expanded={panel === "model"} aria-controls={`${popupId}-model`} onClick={event => openPanel("model", event.currentTarget)}>
            <Aperture size={17}/><span className={styles.modelIdentity} title={modelRoute ? `${modelId} · ${modelRoute}` : modelId}>
              <span className={styles.modelName}>{modelId ?? (error ? "选择模型" : "加载中…")}</span>
              {modelRoute && <small className={styles.modelRoute}>{modelRoute}</small>}
            </span>
            <ChevronDown className={styles.chevron} size={14}/>
          </button>
          {panel === "model" && <ComposerPopup panel="model" trigger={trigger} onClose={close} id={`${popupId}-model`} label="模型选择">
            {error && route && !catalog.error && <p role="alert">{error}</p>}
            {catalog.error ? <>
              <p role="alert">{catalog.error}</p><button type="button" onClick={catalog.retry}>重新读取</button>
            </> : candidates ? <CreativeModelPicker candidates={candidates} connections={connections} selected={route?.fromDefault && !error ? undefined : model} onChoose={item => {
              choose(item); finishChoice();
            }}/> : <p role="status">正在读取模型…</p>}
            {candidates?.length === 0 && <button type="button" onClick={configure}>模型配置</button>}
          </ComposerPopup>}
        </div>
        <button type="button" ref={parameterTrigger} data-composer-toggle className={styles.parameterTrigger} aria-label="模型参数" aria-haspopup="dialog"
          aria-expanded={panel === "parameters"} title={preview?.summary || "调整当前型号的生成参数"}
          onClick={event => { if (error) catalog.retry(); openPanel("parameters", event.currentTarget); }}>
          <SlidersHorizontal size={16}/><span>参数</span>
          {preview?.summary && <small>{preview.summary.split(" · ").map((value, index) =>
            <span key={index}>{value}</span>)}</small>}
        </button>
        <div className={styles.tools}>
          {onSkills && <button type="button" aria-label="技能" title="技能" className={styles.tool} onClick={() => { close(); onSkills(); }}><Sparkles size={16}/><span>技能</span></button>}
          <div className={styles.anchor}>
            <button type="button" data-composer-toggle className={styles.tool} title="提示词" aria-label="提示词" aria-expanded={panel === "prompts"} onClick={event => openPanel("prompts", event.currentTarget)}><BookOpen size={16}/><span>提示词</span></button>
            {panel === "prompts" && <ComposerPopup panel="prompts" trigger={trigger} onClose={close} label="提示词示例"><strong>提示词示例</strong>
              {creativeInspirations.map(item => <button key={item.title} type="button" onClick={() => {
                onPromptChange(prompt ? prompt + "\n" + item.prompt : item.prompt);
                close(); field.current?.focus();
              }}>{item.title}</button>)}
            </ComposerPopup>}
          </div>
          <div className={styles.anchor}>
            <button type="button" data-composer-toggle className={styles.tool} title="素材库" aria-label="素材" aria-expanded={panel === "assets"} onClick={event => openPanel("assets", event.currentTarget)}><FolderOpen size={16}/><span>素材</span></button>
            {panel === "assets" && <ComposerPopup panel="assets" trigger={trigger} onClose={close} label="素材库">
              <div className={styles.pickerHeading}><strong>选择素材</strong>
                <button type="button" title="刷新素材" aria-label="刷新素材" onClick={() => setAssetRetry(v => v+1)}><RefreshCw size={14}/></button>
              </div>
              <input type="search" aria-label="搜索素材" placeholder="搜索素材名称" value={query} onChange={event => { setQuery(event.target.value); }}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "ArrowDown") return;
                  event.preventDefault();
                  event.currentTarget.nextElementSibling?.querySelector("button")?.focus();
                }}/>
              {library.error ? <>
                <p role="alert">{library.error}</p><button type="button" onClick={() => setAssetRetry(v => v+1)}>重新读取</button>
              </> : library.loading && !assetOptions.length ? <p role="status">正在读取素材…</p> : assetOptions.length === 0 ? <p>没有匹配的素材</p> : <div className={styles.assetRows} key={query}>
                {assetOptions.map(asset =>
                  <button type="button" key={asset.id} aria-pressed={chosenAssets.has(asset.id)} onClick={() => toggleAsset(asset)}>
                    {asset.kind === "image" ? <img loading="lazy" width={28} height={28} alt="" src={`/api/assets/${encodeURIComponent(asset.id)}/preview?size=160`}/>
                      : asset.kind === "video" ? <Clapperboard size={18}/> : <Waves size={18}/>}
                    <span>{asset.name}</span>{chosenAssets.has(asset.id) && <Check size={14}/>}
                  </button>)}
                {library.page.nextCursor && <button type="button" disabled={library.loading} onClick={() => void library.more()}>显示更多素材</button>}
              </div>}
              <button type="button" onClick={finishChoice}>完成</button>
            </ComposerPopup>}
          </div>
        </div>
        <button className={styles.send} type="submit" aria-label={submitLabel} aria-describedby={popupId+"-intent"} aria-keyshortcuts="Control+Enter Meta+Enter"
          title={blocked && missingHint ? missingHint : `${submitLabel}（Ctrl / ⌘ + Enter）`} disabled={creating || reviewing || blocked || settingsOpen || (!prompt.trim() && !references.length) || (!context && !setupRequired)}>
          {reviewing ? "待确认" : creating ? <>{workflow === "canvas" ? "创建中" : "提交中"}<LoaderCircle size={17}/></> :
            <><span>{workflow === "canvas" ? "创建画布" : setupRequired ? "模型配置" : "立即生成"}</span><ArrowUp size={16} strokeWidth={2.3}/></>}
        </button>
      </div>
      <div className={styles.costs}>
        {supplierId && choice && <div className={styles.account} role="group" aria-label="当前供应商余额">
          <span>{choice.supplierLabel}</span>
          <SupplierBalance supplierId={supplierId} />
        </div>}
        <div className={styles.intent} id={popupId + "-intent"} aria-live="polite">
          {workflow === "canvas" ? "仅保存工作流，不提交生成" : setupRequired ? "先配置模型连接" :
            <>
              {pricing && pricing.priceText !== "—"
                ? <>{pricing.priceLabel} <b title={pricing.referenceHint}>{pricing.priceText}</b></>
                : !missingHint && <>预计费用 <b>—</b></>}
              {missingHint ? <button type="button" className={styles.missing} aria-haspopup="dialog"
                onClick={event => openPanel("parameters", parameterTrigger.current ?? event.currentTarget)}>
                {missingHint}<SlidersHorizontal size={13} aria-hidden="true"/>
              </button> : pricing?.priceText === "—" && <span>可能产生费用</span>}
            </>}
        </div>
      </div>
    </fieldset>
    {preview?.problem && <div className={styles.problem} role="status">
      {preview.problem}
      {options.map(item => <button type="button" key={item.connectionId + ":" + item.modelId} onClick={() => {
        const next = candidates?.find(row => row.connectionId === item.connectionId && row.model.id === item.modelId);
        if (next) choose(next);
      }}>{item.label}</button>)}
    </div>}
    {panel === "parameters" && <CreativeParameterPanel context={context} preview={preview} parameters={parameters}
      routeLabel={modelRoute || context?.connection.name} error={error} onRetry={catalog.retry} onClose={finishChoice} onSettings={configure}
      onChoose={choose} onReset={activeKey && saved?.parameters ? () => {
        setDrafts(current => {
          const next = { ...current };
          delete next[activeKey];
          return next;
        });
      } : undefined}
      onChange={values => {
        if (activeKey) setDrafts(current => ({ ...current, [activeKey]: { parameters: values, qualityMode: "custom" } }));
      }} />}
    {submitError && submitError !== error && <p className={styles.error} role="alert">{submitError}</p>}
    {error && !setupRequired && !panel && <p className={styles.error} role="alert">
      {error}<button type="button" onClick={catalog.retry}>重新读取</button><button type="button" onClick={configure}>模型配置</button>
    </p>}
  </form>;
}
