import Link from "next/link";
import { ChevronRight, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { taskProgressLabel, type TaskProgress } from "../lib/response-progress";
import { TaskProgressSummary } from "./response-progress";
import styles from "./creative-home.module.css";

const labels = { queued: "排队中", running: "运行中", needs_attention: "待核对", succeeded: "已完成", failed: "失败", cancelled: "已取消" };
const filters = { all: "全部", active: "进行中", review: "待核对", failed: "失败", done: "已完成" };
type Task = { owner: string; type: "thread" | "canvas"; status: keyof typeof labels; title: string; createdAt: string; id: string; progress?: TaskProgress };
const active = (t: Task) => t.status === "queued" || t.status === "running";
const date = new Intl.DateTimeFormat("zh-CN", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" });

export function StudioActivity({ open }: {open: (id:string) => void}) {
  const [tasks, setTasks] = useState<Task[]>();
  const [error, setError] = useState(false);
  const [retry, reload] = useState(0);
  const [filter, select] = useState<keyof typeof filters>("all");
  const [limit, setLimit] = useState(30);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await fetch("/api/creative/activity", {cache: "no-store", signal:controller.signal});
        if (!response.ok) throw new Error();
        const {tasks}: {tasks:Task[]} = await response.json();
        if (controller.signal.aborted) return;
        setTasks(tasks); setError(false);
        if (tasks.some(active)) timer = setTimeout(load, 2000);
      } catch {
        if (!controller.signal.aborted) {
          setError(true);
          timer = setTimeout(load, 5000);
        }
      }
    }
    void load();
    return () => {controller.abort(); clearTimeout(timer);};
  }, [retry]);
  const visible = tasks?.filter(row => filter === "all" || (filter === "active" ? active(row) :
    row.status === (filter === "done" ? "succeeded" : filter === "review" ? "needs_attention" : "failed")));
  return <section className={styles.panel}>
    <h1>任务中心</h1>
    <div className={styles.panelHead}>
      <div className={styles.filter}>{(Object.keys(filters) as (keyof typeof filters)[]).map(key =>
        <button key={key} aria-pressed={key === filter} onClick={() => { select(key); setLimit(30); }}>{filters[key]}</button>)}</div>
      <button className={styles.primary} onClick={() => reload(n=>n+1)}><RefreshCw size={14}/>重新读取</button>
    </div>
    {error && <p role="alert">任务列表读取失败，正在重新读取。</p>}
    {visible?.slice(0,limit).map(row => {
      const body = <><span data-state={row.status}>{taskProgressLabel(row.progress) ?? labels[row.status]}</span>
        <span className={styles.activityTitle}><strong>{row.title}</strong>
          {row.progress && <TaskProgressSummary progress={row.progress} />}
        </span>
        <small>{row.type === "thread" ? "对话" : "画布"} · {date.format(new Date(row.createdAt))}</small><ChevronRight size={15}/></>;
      return row.type === "thread" ? <button key={row.id} data-run-id={row.id} className={styles.activity} onClick={() => open(row.owner)}>{body}</button>
        : <Link prefetch={false} className={styles.activity} key={row.id} data-run-id={row.id} href={"/canvas/"+encodeURIComponent(row.owner)}>{body}</Link>;
    })}
    {!error && !visible?.length && <p className={styles.empty}>{tasks ? "没有匹配的任务" : "正在读取任务…"}</p>}
    {visible && visible.length > limit && <button className={styles.more} onClick={() => setLimit(n=>n+30)}>加载更多</button>}
  </section>;
}
