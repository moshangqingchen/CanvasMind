"use client";

import { ArrowUpRight, Frame, LoaderCircle, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchProjects, type ProjectSummaryView } from "../lib/client-api";
import { conversionProblem, transferCreativeTurn } from "../lib/creative-turn-canvas";
import type { CreativeTurn } from "../lib/creative-thread";
import styles from "./creative-thread-view.module.css";

export function CreativeTurnTransfer({ turn, existing, close }: {
  turn: CreativeTurn; existing: boolean; close: () => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(false);
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState<ProjectSummaryView[]>();
  const [selected, setSelected] = useState("");
  const [failure, setFailure] = useState("");
  const problem = conversionProblem(turn);
  const title = existing ? "加入已有画布" : "转为画布";
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (!existing || problem) return;
    let active = true;
    fetchProjects().then(rows => {
      if (active) setProjects(rows.filter(item => !item.id.startsWith("creative-thread-")));
    }).catch(() => { if (active) setFailure("暂时无法读取画布，请关闭后重试。"); });
    return () => { active = false; };
  }, [existing, problem]);
  async function save() {
    if (request.current || problem || (existing && !selected)) return;
    request.current = true;
    setBusy(true);
    setFailure("");
    try {
      const id = await transferCreativeTurn(turn, existing ? selected : undefined);
      if (dialog.current?.open) router.push("/canvas/" + encodeURIComponent(id));
    } catch (reason) {
      request.current = false;
      setBusy(false);
      setFailure(reason instanceof Error ? reason.message : "未能确认画布已保存，请先查看画布列表。");
    }
  }
  return <dialog className={styles.transfer} ref={dialog} aria-label={title} onCancel={event => {
    event.preventDefault();
    if (!request.current) close();
  }}>
    <header><Frame size={18}/><strong>{title}</strong><button type="button" aria-label="关闭转入画布" disabled={busy} onClick={close}><X size={17}/></button></header>
    <p>保留原提示词、模型参数、{turn.draft.references.length} 份参考素材和 {turn.outputs.length} 份成品。仅保存工作流，不会再次生成。</p>
    {existing && !problem && <>
      <label>目标画布
        <select value={selected} onChange={event => { setSelected(event.target.value); setFailure(""); }} disabled={busy || !projects?.length}>
          <option value="">{!projects ? "正在读取…" : projects.length ? "请选择画布" : "暂无画布，请先新建"}</option>
          {projects?.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <p>新节点会添加到原内容右侧。进入画布后按 F 查看全部节点。</p>
    </>}
    {(problem || failure) && <p role="alert">{problem || failure}</p>}
    <footer>
      <button type="button" onClick={close} disabled={busy}>取消</button>
      <button type="button" disabled={!!problem || busy || (existing && !selected)} onClick={() => void save()}>
        {busy ? <>正在保存<LoaderCircle className={styles.spinner} size={15}/></> : <>{existing ? "加入并打开" : "创建并打开"}<ArrowUpRight size={16}/></>}
      </button>
    </footer>
  </dialog>;
}
