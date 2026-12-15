"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GenerationNodeType } from "../lib/graph-ui";
import { isGenerationSchemeContextParameter } from "../lib/generation-scheme-parameters";
import type { ProviderOperation } from "@super-canvas/providers";
import { fetchConnections } from "../lib/client-api";
import { changeGenerationSchemes, generationSchemeIdentity, GenerationSchemeSchema, readGenerationSchemes, resolveGenerationSchemeForApply,
  type GenerationScheme, type GenerationSchemeList } from "../lib/generation-schemes";
import styles from "./node-generation-schemes.module.css";

const materialOrPrompt = /^(?:prompt|negative_prompt|mask.*|.*asset(?:Id|Ids)?|image|images|image_urls?|reference_(?:images|videos|audios)|first_frame|last_frame|audio_url|video_url|file_path)$/iu;
/** Named application-wide selections; canvas prompts and material bindings stay on their nodes. */
export function NodeGenerationSchemes({ active, nodeType, connectionId, model, parameters, qualityMode, operation, onApply }: {
  active: boolean; nodeType: GenerationNodeType; connectionId: string; model?: string; parameters: Readonly<Record<string, unknown>>;
  qualityMode?: "highest" | "custom"; operation?: ProviderOperation; onApply?: (scheme: GenerationScheme) => Promise<void>;
}) {
  const [open, setOpen] = useState(false), [name, setName] = useState(""), [editing, setEditing] = useState<string>();
  const [list, setList] = useState<GenerationSchemeList>({ revision: 0, schemes: [] });
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const identity = JSON.stringify([active, nodeType, connectionId, model, parameters, qualityMode, operation]);
  const latest = useRef(identity);
  useLayoutEffect(() => { latest.current = identity; }, [identity]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let cancelled = false;
    if (!open || !active) return;
    void Promise.resolve().then(() => { if (cancelled) return; setReady(false); setMessage(""); return readGenerationSchemes(); })
      .then(value => { if (!cancelled && value) { setList(value); setReady(true); } })
      .catch(() => { if (!cancelled) setMessage("常用方案暂未读出，请关闭后重新打开。"); });
    return () => { cancelled = true; };
  }, [open, active]);
  const perform = async (work: (context: string) => Promise<string>) => {
    const context = latest.current;
    setBusy(true); setMessage("");
    try { const result = await work(context); if (mounted.current) setMessage(result); }
    catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : "常用方案操作未完成，请重新读取核对。"); }
    finally { if (mounted.current) setBusy(false); }
  };
  const save = () => perform(async context => {
    if (!ready || !name.trim()) throw new Error("请填写方案名称。");
    if (editing) {
      setList(await changeGenerationSchemes({ action: "rename", id: editing, name: name.trim() }, list.revision));
      setEditing(undefined); setName(""); return "方案名称已保存。";
    }
    if (!model || !onApply) throw new Error("请先选择原连接和完整型号。");
    const connection = (await fetchConnections()).find(item => item.id === connectionId);
    if (!connection) throw new Error("原连接已失效，当前节点未改变。");
    const now = new Date().toISOString();
    const values = Object.fromEntries(Object.entries(parameters).filter(([key, value]) => value !== undefined && !materialOrPrompt.test(key) && !isGenerationSchemeContextParameter(key)));
    const parsed = GenerationSchemeSchema.safeParse({ version: 1, id: crypto.randomUUID(), name: name.trim(), nodeType,
      ...generationSchemeIdentity(connection), model, parameters: values, qualityMode, createdAt: now, updatedAt: now });
    if (!parsed.success) throw new Error("此选择含不适合共用的字段或缺少稳定来源；方案仅保存普通生成参数，不保存凭据、提示词或素材绑定。");
    await resolveGenerationSchemeForApply(parsed.data, nodeType, operation);
    if (latest.current !== context) throw new Error("保存期间节点选择已变化，请按当前参数重新保存。");
    setList(await changeGenerationSchemes({ action: "save", scheme: parsed.data }, list.revision));
    setName(""); return "常用方案已保存，可用于其他节点和项目；提示词及素材绑定未纳入。";
  });
  const apply = (scheme: GenerationScheme) => perform(async context => {
    if (!onApply) throw new Error("当前节点不能应用常用方案。");
    const resolved = await resolveGenerationSchemeForApply(scheme, nodeType, operation);
    if (latest.current !== context) throw new Error("核对期间节点选择已变化，当前节点未改变。");
    await onApply(resolved.scheme);
    return "方案已应用并保存到节点，未发起生成。";
  });
  return <details className={styles.host} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>常用生成方案</summary>
    {open && <div className={styles.content}>
      <p className={styles.note}>跨节点、跨项目使用。只保存原线路、完整型号与生成参数，提示词和素材保持当前节点的内容。</p>
      <label className={styles.name}>方案名称<input aria-label="常用生成方案名称" value={name} maxLength={80} disabled={busy || !active}
        onChange={event => setName(event.target.value)} /></label>
      <div className={styles.actions}><button type="button" disabled={!ready || busy || !active || !name.trim()} onClick={() => void save()}>{editing ? "保存名称" : "保存当前参数为方案"}</button>
        {editing && <button type="button" disabled={busy} onClick={() => { setEditing(undefined); setName(""); }}>取消重命名</button>}</div>
      <ul className={styles.list} aria-label="已保存的常用生成方案">
        {list.schemes.filter(scheme => scheme.nodeType === nodeType).map(scheme => <li key={scheme.id}>
          <strong>{scheme.name}</strong><small title={`${scheme.connectionId} · ${scheme.groupIdentity}`}>{scheme.model}</small>
          <div className={styles.actions}><button type="button" disabled={busy || !active || !onApply} onClick={() => void apply(scheme)}>应用</button>
            <button type="button" disabled={busy || !active} onClick={() => { setEditing(scheme.id); setName(scheme.name); }}>重命名</button>
            <button type="button" disabled={busy || !active} onClick={() => void perform(async () => { setList(await changeGenerationSchemes({ action: "delete", id: scheme.id }, list.revision)); return "方案已删除；现有节点参数保持不变。"; })}>删除</button></div>
        </li>)}
      </ul>
      {ready && !list.schemes.some(scheme => scheme.nodeType === nodeType) && <p className={styles.note}>还没有此类节点的常用方案。</p>}
      {message && <p className={styles.message} role="status" aria-label="常用生成方案操作状态">{message}</p>}
    </div>}
  </details>;
}
