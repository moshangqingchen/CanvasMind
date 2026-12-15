"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useDeferredValue, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useTransition, type Ref } from "react";
import { Pin, PinOff, Pause, Play, WandSparkles, ListChecks, BookOpen, Boxes, Check, ChevronRight, CircleHelp, Clapperboard, Cloud, Folder, Frame, HardDrive, Image as ImageIcon, LayoutGrid, PanelLeftClose, PanelLeftOpen, Plus, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { StudioResume } from "./studio-resume";
import { SavedTemplates } from "./studio-templates";
import type { StudioTemplate } from "../lib/creative-thread";
import { createProject, fetchProjects, type ProjectSummaryView } from "../lib/client-api";
import { nextWorkspaceTitle } from "../lib/neural-workspace";
import { HOME_VIEW_KEY, writeUiPreference } from "../lib/ui-preferences";
import { CreativeComposer, useCreativeCatalog, type CreativeDraft, type CreativeMode, type CreativePrompt, type CreativeRestore } from "./creative-composer";
import { CreativeGallery, StudioShortcuts, type CreativeAction } from "./creative-gallery";
import { useCanvasMotion } from "./canvas-motion";
import { useStudioBookmarks } from "./use-studio-bookmarks";
import { StudioCommands, type StudioCommand } from "./studio-commands";
import { ThemeControl } from "./theme-control";
import { CreativeAtmosphere } from "./creative-atmosphere";
import { useCompletedTurnBalances } from "./use-completed-turn-balances";
import { useCreativeThreads } from "./use-creative-threads";
import { CreativeThreadView, PromptPreview } from "./creative-thread-view";
import { ArrowLeft, MessageSquare, SquarePen, LoaderCircle } from "lucide-react";
import { AssetPreviewModal } from "./workspace-modals";
import { SettingsModal, type SettingsModalProps, type SettingsTab } from "./settings-modal";
import { ProjectCover } from "./workspace-project-ui";
import type { AssetView } from "./types";
import styles from "./creative-home.module.css";

const StudioLibrary = dynamic(() => import("./studio-library").then(m => m.StudioLibrary), { loading: () => <p role="status">正在打开作品中心…</p> });
const StudioActivity = dynamic(() => import("./studio-activity").then(m => m.StudioActivity));
const CreativeConnections = dynamic(() => import("./creative-connections").then(m => m.CreativeConnections), { loading: () => <p role="status">正在打开创作连接…</p> });
const sections = {
  create: "创作台", canvases: "我的画布", assets: "全部素材", history: "生成作品",
  skills: "模板与技能", connections: "模型中心", tasks: "任务中心", guide: "使用指南",
};
type Section = keyof typeof sections;
const skills = [
  { name: "叙事短片分镜", mode: "video", text: "为下面的故事创作分镜。\n镜头一：\n镜头二：\n镜头三：" },
  { name: "产品视觉", mode: "image", text: "为这款产品拍摄商业静物图。\n产品：\n材质：\n光线：\n背景：" },
  { name: "电影感镜头", mode: "video", text: "拍摄一个电影感镜头。\n场景：\n人物动作：\n摄影机运动：\n光线与色调：" },
  { name: "电商详情页", mode: "image", text: "设计一张电商详情图。产品：\n核心卖点：\n使用场景：\n需要保留的品牌文案：" },
  { name: "角色设定", mode: "image", text: "创作一张角色设定图。角色身份：\n服饰与配色：\n姿态与表情：\n画面风格：" },
] as const;
const dateFormat = new Intl.DateTimeFormat("zh-CN");
const date = (iso: string) => Number.isFinite(Date.parse(iso)) ? dateFormat.format(new Date(iso)) : "—";
const toCanvas = (id: string) => `/canvas/${encodeURIComponent(id)}`;
type SettingsTarget = Pick<SettingsModalProps, "targetSupplierId" | "targetConnectionId" | "initialCangyuanGroup">;
type Incoming = { asset: AssetView; nonce: number };

function NavButton({ label, icon: Icon, active, onClick }: {
  label: string; icon: typeof Sparkles; active?: boolean; onClick: () => void;
}) {
  return <button type="button" className={styles.navButton} aria-label={label} title={label} aria-current={active ? "page" : undefined} onClick={onClick}>
    <Icon size={20} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span>
  </button>;
}

type DraftControls = { apply: (text?: string, mode?: CreativeMode) => void };
const InspirationGallery = memo(CreativeGallery);

// Keep the live draft mounted when changing sections. Typing should only
// update the composer and its quote, independently of the project library.
const DraftEditor = memo(function DraftEditor({ ref, catalog, settingsOpen, incomingAsset, onCreate, onSettings, onSkills, workflow, restore, draftRef, reviewing }: {
  ref: Ref<DraftControls>;
  catalog: ReturnType<typeof useCreativeCatalog>;
  reviewing: boolean;
  workflow: "generate" | "canvas";
  restore?: CreativeRestore;
  draftRef: React.RefObject<CreativeDraft | null>;
  incomingAsset?: Incoming;
  settingsOpen: boolean;
  onCreate: (draft: CreativeDraft) => Promise<void>;
  onSettings: () => void;
  onSkills: () => void;
}) {
  const [mode, setMode] = useState<CreativeMode>("image");
  const [prompt, setPrompt] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    apply(text, nextMode) {
      if (nextMode) setMode(nextMode);
      if (text !== undefined) setPrompt(text);
      requestAnimationFrame(() => frame.current?.querySelector("textarea")?.focus({ preventScroll: true }));
    },
  }), []);
  return <div ref={frame} className={styles.composerFrame} data-mode={mode}>
    <CreativeComposer catalog={catalog} workflow={workflow} reviewing={reviewing} restore={restore} draftRef={draftRef} settingsOpen={settingsOpen} mode={mode} onModeChange={setMode}
      prompt={prompt} onPromptChange={setPrompt} onCreate={onCreate}
      onSettings={onSettings} onSkills={onSkills} incomingAsset={incomingAsset} />
  </div>;
});

export function CreativeHome() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("create");
  // A library, the template picker and settings are secondary destinations.
  // Only an explicit change of creation mode may change what Ctrl+Enter does.
  const [target, setTarget] = useState<"create" | "canvases">("create");
  const templates = useStudioBookmarks("template");
  const draft = useRef<DraftControls>(null);
  const draftRef = useRef<CreativeDraft | null>(null);
  const drafts = useRef(new Map<string, CreativeDraft>());
  const [restore, setRestore] = useState<CreativeRestore>();
  const resumeSettings = useRef(true);
  const [showAll, setShowAll] = useState(false);
  const conversations = useCreativeThreads();
  const { thread, threads, pending, checking, review, generate, open } = conversations;
  const busy = !!pending || checking;
  const cancelReview = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!review) return;
    if (section !== "create") { review.decide(false); return; }
    cancelReview.current?.focus({preventScroll:true});
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") review.decide(false); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [review, section]);
  const inThread = Boolean(thread) && section === "create";
  const timeline = useRef<HTMLDivElement>(null);
  const latest = thread?.turns.at(-1);
  const lastScrollTop = useRef(0);
  const scrollAnchor = useRef<{ id: string; top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const anchor = scrollAnchor.current, area = timeline.current;
    if (conversations.loadingMore || !anchor) return;
    if (area && anchor.id === thread?.id) {
      area.scrollTop = anchor.top + area.scrollHeight - anchor.height;
      lastScrollTop.current = area.scrollTop;
    }
    scrollAnchor.current = null;
  }, [thread, conversations.loadingMore]);
  // Reopening a saved conversation continues with its most recent settings.
  // Only explicit actions bring previous prompts and references back.
  useEffect(() => {
    if (!resumeSettings.current || !latest || conversations.loading || pending) return;
    let live = true;
    queueMicrotask(() => {
      if (!live || !resumeSettings.current) return;
      resumeSettings.current = false;
      if (draftRef.current?.prompt || draftRef.current?.references.length) return;
      const value = { ...latest.draft, prompt: "", references: [], files: [], assets: [] };
      setRestore(last => ({ nonce: (last?.nonce ?? 0) + 1, draft: value }));
    });
    return () => { live = false; };
  }, [latest, conversations.loading, pending]);
  const follow = useRef(true);
  useEffect(() => {
    const area = timeline.current;
    if (!area || !inThread) return;
    const alignLatest = () => {
      if (!follow.current) return;
      area.scrollTop = area.scrollHeight;
      lastScrollTop.current = area.scrollTop;
    };
    alignLatest();
    const contents = area.firstElementChild;
    if (!contents) return;
    const observer = new ResizeObserver(alignLatest);
    observer.observe(contents);
    observer.observe(area);
    return () => observer.disconnect();
  }, [inThread, thread?.id, latest?.snapshot.run.id, pending]);
  const menu = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLElement>(null);
  const [settings, setSettings] = useState<(SettingsTarget & {initialTab:SettingsTab}) | null>(null);
  const [motion, toggleMotion] = useCanvasMotion();
  const catalog = useCreativeCatalog(Boolean(settings));
  useCompletedTurnBalances(thread, catalog.value?.connections);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const pins = useStudioBookmarks("project");
  const [incoming, setIncoming] = useState<Incoming>();
  const [mobileNav, setMobileNav] = useState(false);
  const configure = useCallback((initialTab:SettingsTab, target?:SettingsTarget)=>{
    setMobileNav(false);
    setSettings({initialTab,...target});
  }, []);
  const [compact, setCompact] = useState(false);
  const [projects, setProjects] = useState<ProjectSummaryView[]>([]);
  const [projectError, setProjectError] = useState("");
  const [projectLoading, setProjectLoading] = useState(true);
  const [projectRetry, setProjectRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [newBusy, startNewCanvas] = useTransition();
  const creating = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<AssetView | null>(null);
  const library = section === "assets" || section === "history";

  useEffect(() => {
    writeUiPreference(HOME_VIEW_KEY, "creative");
    const hotkey = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector("dialog[open], [aria-modal=true]")) return;
      event.preventDefault();
      setMobileNav(false);
      setCommandsOpen(true);
    };
    document.addEventListener("keydown", hotkey);
    return () => document.removeEventListener("keydown", hotkey);
  }, []);
  useEffect(() => {
    let live = true;
    // Let Strict Mode clean up its first mount before starting a request.
    queueMicrotask(() => {
      if (!live) return;
      fetchProjects().then(rows => {
        if (!live) return;
        setProjects(rows);
        setProjectError("");
      }).catch(error => { if (live) setProjectError(error.message); })
        .finally(() => { if (live) setProjectLoading(false); });
    });
    return () => { live = false; };
  }, [projectRetry]);
  const closeNav = useCallback(() => {
    setMobileNav(false);
    requestAnimationFrame(() => menu.current?.focus({preventScroll: true}));
  }, []);
  useEffect(() => {
    if (!mobileNav) return;
    rail.current?.querySelector("button")?.focus({preventScroll:true});
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") closeNav(); };
    const media = matchMedia("(max-width: 600px)");
    const resize = () => { if (!media.matches) setMobileNav(false); };
    document.addEventListener("keydown", escape);
    media.addEventListener("change", resize);
    return () => {
      document.removeEventListener("keydown", escape);
      media.removeEventListener("change", resize);
    };
  }, [mobileNav, closeNav]);

  const navigate = useCallback((next: Section) => {
    if (next === "create" || next === "canvases") setTarget(next);
    setSection(next);
    setMobileNav(false);
    setQuery("");
    setNotice("");
    content.current?.scrollTo(0, 0);
  }, []);
  const inspire = useCallback((text: string, nextMode?: CreativeMode) => {
    navigate(target);
    const current = draftRef.current?.prompt;
    draft.current?.apply(current ? current + "\n" + text : text, nextMode);
  }, [navigate, target]);
  const showSettings = useCallback(() => configure("suppliers"), [configure]);
  const showSkills = useCallback(() => navigate("skills"), [navigate]);
  const chooseAction = useCallback((action: CreativeAction) => {
    if (action === "canvas") navigate("canvases");
    else if (action === "storyboard") inspire(skills[0].text, "video");
    else {
      navigate(target);
      draft.current?.apply(undefined, action);
    }
  }, [inspire, navigate, target]);
  function newCanvas() {
    if (newBusy || creating.current) return;
    creating.current = true;
    setNotice("");
    startNewCanvas(async () => {
      try {
        const project = await createProject(nextWorkspaceTitle("未命名画布", projects));
        router.push(toCanvas(project.id));
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "创建画布失败");
      } finally {
        creating.current = false;
      }
    });
  }
  const createCanvas = useCallback(async (draft: CreativeDraft) => {
    const { createCreativeWorkflow } = await import("../lib/creative-workflow");
    const id = await createCreativeWorkflow(draft);
    router.push(toCanvas(id));
  }, [router]);
  function restoreDraft(value: CreativeDraft) {
    setRestore(last => ({ nonce: (last?.nonce ?? 0) + 1, draft: value }));
    requestAnimationFrame(() => draft.current?.apply());
  }
  function reusePrompt(content: CreativePrompt, missing: number) {
    resumeSettings.current = false;
    setNotice(missing ? `有 ${missing} 份原参考素材已不可用，请核对参考图和顺序后再生成。` : "");
    setRestore(last => ({ nonce: (last?.nonce ?? 0) + 1, content }));
  }
  function selectThread(id?: string) {
    if (busy) return;
    navigate("create");
    follow.current = true;
    if (thread?.id === id) {
      if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
      else draft.current?.apply();
      return;
    }
    if (draftRef.current) drafts.current.set(thread?.id ?? "", draftRef.current);
    const saved = drafts.current.get(id ?? "");
    resumeSettings.current = Boolean(id && !saved);
    drafts.current.delete(id ?? "");
    restoreDraft(saved ?? {mode:"image", prompt:"", files:[], assets:[], references:[]});
    void open(id);
  }
  const submit = useCallback(async (value: CreativeDraft) => {
    if (target === "canvases") return createCanvas(value);
    resumeSettings.current = false;
    follow.current = true;
    await generate(value);
  }, [target, generate, createCanvas]);
  function regenerate(value: CreativeDraft) {
    setNotice("");
    follow.current = true;
    void generate(value).catch(error => {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setNotice(error instanceof Error ? error.message : "重新生成失败");
    });
  }
  const filter = useDeferredValue(query.trim().toLocaleLowerCase());
  const ordered = useMemo(() => pins.ids.size ? [...projects].sort((a,b) =>
    Number(pins.ids.has(b.id)) - Number(pins.ids.has(a.id))) : projects, [projects,pins.ids]);
  const visibleProjects = useMemo(() => section !== "canvases" || !filter ? ordered :
    ordered.filter(project => project.title.toLocaleLowerCase().includes(filter)), [section, ordered, filter]);
  function attach(asset: AssetView, canvas = false) {
    setIncoming(last => ({asset, nonce:(last?.nonce ?? 0)+1}));
    navigate(canvas ? "canvases" : target);
    draft.current?.apply();
  }
  function applyParameters(value: CreativeDraft) {
    const current = draftRef.current;
    restoreDraft({ ...value, prompt: current?.prompt ?? "", files: current?.files ?? [],
      assets: current?.assets ?? [], references: current?.references ?? [] });
  }
  function saveTemplate(value: CreativeDraft) {
    const turn = thread?.turns.find(t => t.draft === value);
    if (!thread || !turn || turn.missingReferenceCount) {
      setNotice("请先补齐原参考素材，再保存模板。"); return;
    }
    const key = JSON.stringify({ threadId:thread.id, runId:turn.snapshot.run.id,
      createdAt:turn.snapshot.run.createdAt, mode:value.mode } satisfies StudioTemplate);
    if (!templates.ids.has(key)) templates.toggle(key);
    setNotice("已保存到「模板与技能」，可从原记录恢复参数和参考素材。");
  }
  const commands: StudioCommand[] = commandsOpen ? [
    {id:"new-thread", title:"新建对话", group:"操作"},
    {id:"new", title:"新建空白画布", group:"操作"},
    ...Object.entries(sections).map(([id,title]) => ({id,title,group:"导航"})),
    {id:"models", title:"模型与价格", group:"设置"},
    {id:"channel", title:"素材通道", group:"设置"},
    ...skills.map(skill=>({id:skill.name,title:skill.name,group:"模板"})),
    ...threads.map(row=>({id:row.id,title:row.title,group:"对话"})),
    ...ordered.map(project=>({id:"project-"+project.id,title:project.title,group:"画布"})),
  ] : [];
  function runCommand(id:string) {
    if (id==="new-thread") return selectThread();
    if (threads.some(item=>item.id===id)) return selectThread(id);
    if (id==="new") return newCanvas();
    if (id==="models") return showSettings();
    if (id==="channel") return configure("reference");
    if (id.startsWith("project-")) return router.push(toCanvas(id.slice(8)));
    if (Object.hasOwn(sections,id)) return navigate(id as Section);
    const skill = skills.find(item => item.name === id);
    if (skill) inspire(skill.text,skill.mode);
  }
  const composerPage = section === "create" || section === "canvases";

  return <div className={styles.home} data-compact={compact} data-nav-open={mobileNav}>
    {mobileNav && <button className={styles.scrim} aria-label="关闭侧栏" onClick={closeNav} />}
    <aside ref={rail} className={styles.rail} aria-label="创作台导航" inert={!!review}>
      <div className={styles.brandRow}>
        <button className={styles.brand} type="button" title="超级画布" aria-label="超级画布" onClick={() => selectThread()}><img src="/supercanvas-mark.png" width={26} height={26} alt="" /><strong>超级画布</strong></button>
        <button className={styles.collapse} type="button" aria-label={compact ? "展开侧栏" : "收起侧栏"} onClick={() => { if (mobileNav) closeNav(); else setCompact(!compact); }}>{compact ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}</button>
      </div>
      <button className={styles.find} aria-label="快速跳转" title="快速跳转 (Ctrl+K)" onClick={()=>{setMobileNav(false);setCommandsOpen(true);}}><Search size={16}/><span>快速跳转</span><kbd>Ctrl K</kbd></button>
      <nav>
        <NavButton label="创作" icon={Sparkles} active={section === "create" && !thread} onClick={() => selectThread()} />
        <NavButton label="画布" icon={Frame} active={section === "canvases"} onClick={() => navigate("canvases")} />
        <NavButton label="作品中心" icon={Folder} active={library} onClick={()=>navigate("history")} />
        <NavButton label="模型中心" icon={Boxes} active={section==="connections"} onClick={() => navigate("connections")} />
        <NavButton label="模板与技能" icon={BookOpen} active={section === "skills"} onClick={() => navigate("skills")} />
        <NavButton label="任务中心" icon={ListChecks} active={section === "tasks"} onClick={() => navigate("tasks")} />
      </nav>
      <section className={styles.recent} aria-label="生成对话">
        <div className={styles.recentHead}><span>对话</span><button type="button" aria-label="新建对话" title="新建对话" disabled={busy} onClick={() => selectThread()}><SquarePen size={15}/></button></div>
        {threads.slice(0,showAll ? threads.length : 6).map(row => <button type="button" key={row.id} className={styles.threadLink}
          title={row.title} aria-current={inThread && row.id===thread?.id ? "page" : undefined} disabled={busy} onClick={()=>selectThread(row.id)}>
          {row.coverAssetId ? <img loading="lazy" alt="" src={`/api/assets/${encodeURIComponent(row.coverAssetId)}/preview?size=160`} /> : <MessageSquare size={15}/>}
          <span>{row.title}</span>
        </button>)}
        {conversations.listError ? <button className={styles.threadMore} title={conversations.listError} onClick={()=>void conversations.refresh()}>重新读取对话</button> :
          !threads.length ? <small>暂无对话</small> : threads.length > 6 && <button className={styles.threadMore} onClick={()=>setShowAll(v=>!v)}>{showAll ? "收起" : "更多对话"}</button>}
      </section>
      <div className={styles.recent}>
        <div className={styles.recentHead}><span>最近画布</span><button onClick={() => navigate("canvases")}>全部</button><button aria-label="新建空白画布" disabled={newBusy} onClick={() => void newCanvas()}><Plus size={13} /></button></div>
        {ordered.slice(0, 6).map(project => <Link prefetch={false} href={toCanvas(project.id)} key={project.id}>{pins.ids.has(project.id)?<Pin size={13}/>:<Frame size={13} />}<span>{project.title}</span></Link>)}
        {projects.length === 0 && <small>{projectLoading ? "正在读取…" : projectError ? "画布列表读取失败" : "暂无画布"}</small>}
      </div>
      <Link className={styles.back} href="/" title="经典工作台" onClick={() => writeUiPreference(HOME_VIEW_KEY, "classic")}><LayoutGrid size={15} /><span>经典工作台</span><small className={styles.version}>v{process.env.NEXT_PUBLIC_APP_VERSION}</small></Link>
    </aside>
    <div className={styles.body} inert={mobileNav}>
      <header className={styles.header} inert={!!review}>
        <button ref={menu} className={styles.mobileMenu} aria-label="打开创作导航" aria-expanded={mobileNav} onClick={() => setMobileNav(!mobileNav)}><PanelLeftOpen size={17} /></button>
        {inThread ? <div className={styles.threadHead}>
          <button type="button" aria-label="返回创作台" disabled={busy} onClick={()=>selectThread()}><ArrowLeft size={17}/></button>
          <strong>{thread?.title}</strong>
          <button type="button" aria-label="开始新对话" title="开始新对话" disabled={busy} onClick={()=>selectThread()}><SquarePen size={16}/></button>
        </div> : <span className={styles.storageNote} title="画布与生成作品保存在本机"><HardDrive size={14}/>本机保存</span>}
        <div className={styles.tools}>
          <button className={styles.cloud} onClick={()=>configure("cloud")}><Cloud size={16} />云端生图</button>
          <button className={styles.iconTool} title="使用指南" aria-label="使用指南" onClick={()=>navigate("guide")}><CircleHelp size={17}/></button>
          <button className={styles.iconTool} title={motion?"暂停动效":"开启动效"} aria-label={motion?"暂停动效":"开启动效"} onClick={toggleMotion}>{motion?<Pause size={15}/>:<Play size={15}/>}</button>
          <ThemeControl compact/>
          <button className={styles.config} aria-label="模型配置" onClick={showSettings}><SlidersHorizontal size={15} /><span>模型配置</span></button>
        </div>
      </header>
      <main className={styles.scroll} data-section={section} data-conversation={inThread} ref={content}>
        {composerPage && !inThread && <CreativeAtmosphere paused={Boolean(settings || mobileNav || commandsOpen || !motion)} />}
        {notice && <div role="status" className={styles.notice}>{templates.temporary && notice.startsWith("已保存到") ? "本机存储不可用，模板仅在本次打开期间保留。" : notice}<button aria-label="关闭提示" onClick={() => setNotice("")}><X size={14} /></button></div>}
        {composerPage && !inThread && <div className={styles.hero}>
          <h1>{section==="create" ? <>你好，今天想要<span>创作什么？</span></> : "我的画布"}</h1>
          <div role="tablist" aria-label="创作视图" className={styles.switcher}>
            <button id="creative-generate-tab" role="tab" aria-selected={section === "create"} onClick={() => navigate("create")}>生成</button>
            <button id="creative-canvas-tab" role="tab" aria-selected={section === "canvases"} onClick={() => navigate("canvases")}>画布</button>
          </div>
        </div>}
        <section hidden={!composerPage} aria-label={inThread ? "生成记录" : section==="canvases" ? "创建工作流" : "生成作品"} className={styles.generation}>
          {inThread && thread && <div ref={timeline} inert={!!review} className={styles.timeline} onClickCapture={event=>{
            if ((event.target as Element).closest('button[aria-expanded="false"]')) follow.current = false;
          }} onScroll={event=>{
            const area=event.currentTarget;
            // A queued programmatic scroll can arrive after the next image has
            // increased scrollHeight. Only scrolling up should stop following.
            const previous = lastScrollTop.current;
            lastScrollTop.current = area.scrollTop;
            if (area.scrollTop === previous) return;
            if (area.scrollHeight - area.scrollTop - area.clientHeight < 2) follow.current = true;
            else if (area.scrollTop < previous) follow.current = false;
          }}>
            <div className={styles.threadBody}>
              {conversations.loading && <p role="status" className={styles.threadStatus}>正在读取对话…</p>}
              {thread.before && <button className={styles.older} disabled={busy || conversations.loadingMore} onClick={() => {
                const area = timeline.current;
                if (area) {
                  follow.current = false;
                  scrollAnchor.current = { id:thread.id, top:area.scrollTop, height:area.scrollHeight };
                }
                void conversations.older();
              }}>{conversations.loadingMore ? "正在读取…" : "查看更早的生成记录"}</button>}
              {conversations.pageError && <p role="alert">{conversations.pageError}</p>}
              <CreativeThreadView key={thread.id} catalog={catalog.value} turns={thread.turns} onSaveTemplate={saveTemplate} onUseParameters={applyParameters}
                busy={busy || conversations.loading || conversations.loadingMore} onPreview={setPreview} onAttach={attach}
                onEdit={restoreDraft} onReusePrompt={reusePrompt} onRegenerate={regenerate}/>
              {checking && !review && <p className={styles.threadStatus} role="status">正在核对历史提交…</p>}
              {pending && <div className={styles.pending} role="status"><p><PromptPreview prompt={pending.prompt}/></p><span><LoaderCircle size={16}/>正在准备{pending.mode === "image" ? "图片" : "视频"}生成 · {pending.modelId}</span></div>}
              {conversations.readError || conversations.uncertain ? <div role="alert" className={styles.notice}>
                <span>{conversations.readError || "原任务提交结果未知，请先核对任务和扣费记录，避免重复提交。"}</span>
                <button onClick={()=>void open(thread.id)}>重新读取</button>
              </div> : !thread.turns.length && !pending && !conversations.loading && <p className={styles.threadStatus}>还没有已提交的任务</p>}
            </div>
          </div>}
          <div className={styles.composeArea}>
            {review && <div className={styles.review} role="alertdialog" aria-modal="true" aria-label="核对重复生成" aria-describedby="duplicate-description">
              <p id="duplicate-description">{review.reason}请先核对原任务，再次生成可能重复扣费。</p>
              <div><button ref={cancelReview} type="button" onClick={() => review.decide(false)}>取消</button>
              <button type="button" onClick={() => review.decide(true)}>仍要生成</button></div>
            </div>}
            <div inert={!!review}>
              <DraftEditor ref={draft} catalog={catalog} draftRef={draftRef} reviewing={!!review} restore={restore} workflow={target==="canvases" ? "canvas" : "generate"} incomingAsset={incoming} settingsOpen={Boolean(settings)} onCreate={submit} onSettings={showSettings} onSkills={showSkills} />
            </div>
            {section==="create" && !inThread && <div className={styles.chips} aria-label="提示词模板">
              {skills.map(skill => <button key={skill.name} onClick={() => inspire(skill.text, skill.mode)}><b>/</b>{skill.name}</button>)}
              <button aria-label="浏览全部模板" onClick={showSkills}><WandSparkles size={14}/>全部模板</button>
            </div>}
          </div>
          {section==="create" && !inThread && <>
            <StudioResume projects={projects} threads={threads} open={selectThread} busy={busy}/>
            <InspirationGallery onInspiration={inspire} onAction={chooseAction} showShortcuts={!projects.length && !threads.length}/>
          </>}
        </section>
        {section === "canvases" && <section className={styles.panel} aria-labelledby="creative-canvas-tab">
          <div className={styles.panelHead}><h2>{visibleProjects.length} 个画布</h2><label className={styles.search}><Search size={15} /><input aria-label="搜索画布" placeholder="搜索画布" value={query} onChange={e=>setQuery(e.target.value)} /></label><button className={styles.primary} disabled={newBusy} onClick={() => void newCanvas()}><Plus size={15} />新建画布</button></div>
          {pins.temporary && <p role="status">本机存储不可用，置顶只在当前页面保留。</p>}
          {projectError ? <p role="alert">{projectError} <button onClick={() => { setProjectError(""); setProjectLoading(true); setProjectRetry(n => n + 1); }}>重新读取</button></p> :
            visibleProjects.length > 0 ? <div className={styles.cards}>{visibleProjects.map(project => <article className={styles.card} key={project.id}>
              <button className={styles.pin} title={pins.ids.has(project.id)?"取消置顶":"置顶画布"} aria-label={"置顶画布："+project.title}
                aria-pressed={pins.ids.has(project.id)} onClick={()=>pins.toggle(project.id)}>
                {pins.ids.has(project.id)?<PinOff size={15}/>:<Pin size={15}/>}</button>
              <Link prefetch={false} href={toCanvas(project.id)}>
              <div className={styles.cover}><ProjectCover project={project} /></div><strong>{project.title}</strong><small>{date(project.updatedAt)} · {project.nodeCount ?? "—"} 个节点</small></Link></article>)}</div> :
            <div className={styles.empty}><Frame /><p>{projectLoading ? "正在读取画布…" : query ? "没有匹配的画布" : "从一张空白画布开始"}</p></div>}
        </section>}
        {section === "connections" && <section className={styles.panel}><CreativeConnections onConfigure={configure} settingsOpen={!!settings}/></section>}
        {section === "tasks" && <StudioActivity open={selectThread}/>}
        {section === "skills" && <section className={styles.panel}><h1>模板与技能</h1>
          {templates.temporary && <p role="status">本机存储空间不足，新增模板仅在本次打开期间保留。</p>}
          <SavedTemplates entries={templates.ids} threads={threads} remove={templates.toggle}
            apply={value => { navigate(target); restoreDraft(value); }}/>
          <h2>快捷创作</h2><StudioShortcuts onAction={chooseAction}/>
          <h2>提示词模板</h2><div className={styles.skillGrid}>{skills.map(skill => <button key={skill.name} onClick={() => inspire(skill.text, skill.mode)}>
          {skill.mode === "image" ? <ImageIcon /> : <Clapperboard />}<strong>{skill.name}</strong><p>{skill.text}</p><span>使用模板 <ChevronRight size={14} /></span></button>)}</div></section>}
        {(section === "history" || section === "assets") && <StudioLibrary section={section} navigate={navigate} attach={attach}/>}
        {section === "guide" && <section className={styles.panel}><h1>使用指南</h1><div className={styles.guide}>
          <CircleHelp /><div><h2>从提示词到画布</h2><p>选择图片或视频，输入想法。点击「添加参考」可以加入本地原文件，也可以从素材库选取参考。</p></div>
          <SlidersHorizontal /><div><h2>选择模型</h2><p>在输入框下方选择已配置的连接与型号。首次使用可在「模型配置」中添加连接。</p></div>
          <MessageSquare /><div><h2>在对话中生成</h2><p>选择「生成」后，点击生成或按 Ctrl + Enter 会提交任务，可能产生费用。可从左侧「对话」回看结果、重新编辑或继续创作。</p></div>
          <Check /><div><h2>在画布中运行</h2><p>选择「画布」后，点击「创建画布」或按 Ctrl + Enter 保存工作流。在画布内检查模型、参数和参考素材，点击「运行全部」开始生成。</p></div>
        </div></section>}
      </main>
    </div>
    {commandsOpen && <StudioCommands commands={commands} onChoose={runCommand} close={()=>setCommandsOpen(false)} />}
    {settings && <SettingsModal open surface="workspace" {...settings} onClose={() => setSettings(null)} />}
    {preview && <AssetPreviewModal asset={preview} orderedAssets={thread?.turns.flatMap(turn=>turn.outputs) ?? []} onSelectAsset={setPreview} onClose={() => setPreview(null)} />}
  </div>;
}
