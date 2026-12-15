import Link from "next/link";
import { Frame, MessageSquare } from "lucide-react";
import type { ProjectSummaryView } from "../lib/client-api";
import type { CreativeThreadSummary } from "../lib/creative-thread";
import { ProjectCover } from "./workspace-project-ui";
import styles from "./creative-home.module.css";

const date = new Intl.DateTimeFormat("zh-CN", {month:"short", day:"numeric"});
export function StudioResume({ projects, threads, open, busy }: {
  projects: ProjectSummaryView[]; threads: CreativeThreadSummary[]; open: (id: string) => void; busy: boolean;
}) {
  const entries = [
    ...projects.map(project => ({ type: "canvas" as const, row: project })),
    ...threads.map(thread => ({ type: "thread" as const, row: thread })),
  ].sort((a,b) => b.row.updatedAt.localeCompare(a.row.updatedAt)).slice(0,4);
  if (!entries.length) return null;
  return <section className={styles.resume} aria-label="继续上次创作">
    <h2>继续上次创作</h2>
    <div className={styles.resumes}>
      {entries.map(entry => {
        const {id,title,updatedAt} = entry.row;
        const body = <>
          <div className={styles.resumeArt}>
            {entry.type === "canvas" ? <ProjectCover project={entry.row}/> : entry.row.coverAssetId ?
              <img alt="" loading="lazy" src={"/api/assets/"+encodeURIComponent(entry.row.coverAssetId)+"/preview?size=160"}/> : <MessageSquare size={24}/>}
          </div>
          <div><strong>{title}</strong>
            <small>{entry.type === "canvas" ? <><Frame size={13}/> 画布</> : <><MessageSquare size={13}/> 对话</>}
              {Number.isFinite(Date.parse(updatedAt)) && " · " + date.format(new Date(updatedAt))}</small></div>
        </>;
        return entry.type === "canvas"
          ? <Link prefetch={false} key={id} href={"/canvas/"+encodeURIComponent(id)} aria-label={"继续画布 · "+title} title={title}>{body}</Link>
          : <button key={id} onClick={() => open(id)} disabled={busy} aria-label={"继续对话 · "+title} title={title}>{body}</button>;
      })}
    </div>
  </section>;
}
