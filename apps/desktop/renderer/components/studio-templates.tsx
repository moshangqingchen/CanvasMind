import { useState, useEffect, useRef } from "react";
import { BookmarkMinus, Image as ImageIcon, Clapperboard } from "lucide-react";
import { readThread } from "../lib/creative-thread-client";
import type { CreativeDraft } from "./creative-composer";
import type { CreativeThreadSummary, StudioTemplate } from "../lib/creative-thread";
import styles from "./creative-home.module.css";

// Persist identities only. Loading uses the original run’s public, ordered
// references. Never store credentials, local file objects or private graphs.
function parseTemplate(value: string): StudioTemplate | null {
  try {
    const row = JSON.parse(value);
    if (row && typeof row.runId === "string" && typeof row.threadId === "string" &&
        (row.mode === "image" || row.mode === "video") && Number.isFinite(Date.parse(row.createdAt))) return row;
  } catch { /* Ignore damaged bookmark values. */ }
  return null;
}
const date = new Intl.DateTimeFormat("zh-CN", {month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"});
export function SavedTemplates({ entries, threads, remove, apply }: {
  entries: Set<string>; threads: CreativeThreadSummary[]; remove: (key: string) => void; apply: (draft: CreativeDraft) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef(0);
  useEffect(() => () => { current.current++; }, []);
  async function load(row: StudioTemplate) {
    const token = ++current.current; setError(""); setBusy(true);
    try {
      const source = await readThread(row.threadId, { turn:row.runId });
      const turn = source.turns.find(item => item.snapshot.run.id === row.runId);
      if (!turn || turn.missingReferenceCount) throw new Error("原记录或参考素材不完整，已保留当前草稿。");
      if (token === current.current) apply(turn.draft);
    } catch (error) { setError(error instanceof Error ? error.message : "模板读取失败"); }
    finally { setBusy(false); }
  }
  if (!entries.size) return null;
  return <section className={styles.saved}>
    <h2>我的模板</h2>
    {error && <p role="alert">{error}</p>}
    <div className={styles.skillGrid}>{[...entries].reverse().map(key => {
      const row = parseTemplate(key);
      if (!row) return null;
      const title = threads.find(t => t.id === row.threadId)?.title || "创作模板";
      return <div key={key} className={styles.savedItem}>
        <button type="button" disabled={busy} onClick={() => void load(row)}>
          {row.mode === "image" ? <ImageIcon size={19}/> : <Clapperboard size={19}/>}<strong>{title}</strong>
          <span>{date.format(new Date(row.createdAt))} · 使用模板</span>
        </button>
        <button className={styles.removeTemplate} title="移除模板，保留原作品" aria-label={"移除模板 "+title} onClick={() => remove(key)}><BookmarkMinus size={16}/></button>
      </div>;
    })}</div>
  </section>;
}
