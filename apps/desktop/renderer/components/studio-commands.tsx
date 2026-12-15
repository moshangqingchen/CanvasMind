"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Search, X } from "lucide-react";
import styles from "./creative-home.module.css";

export type StudioCommand = { id: string; title: string; group: string };

export function StudioCommands({ commands, close, onChoose }: { commands: StudioCommand[]; close: () => void; onChoose:(id:string)=>void }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDialogElement>(null);
  const id = useId();
  const search = query.trim().toLocaleLowerCase();
  const results = commands.filter(item => (item.title + item.group).toLocaleLowerCase().includes(search)).slice(0, 60);
  const active = Math.min(index, results.length - 1);
  useEffect(() => {
    const modal = root.current;
    modal?.showModal();
    modal?.querySelector("input")?.focus();
    return () => modal?.close();
  }, []);
  useEffect(() => {
    root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, query]);
  function choose(item: StudioCommand) {
    root.current?.close();
    close();
    onChoose(item.id);
  }

  return <dialog className={styles.commandBox} ref={root} aria-label="快速跳转"
    onClick={e => { if (e.target === e.currentTarget) close(); }} onCancel={close}>
    <section>
      <div>
        <Search size={19}/><input aria-label="搜索画布、功能和模板" type="text" role="combobox" autoComplete="off"
          placeholder="搜索画布、功能和模板" value={query} aria-expanded="true" aria-controls={id}
          aria-activedescendant={active >= 0 ? id+"-"+active : undefined}
          onChange={e=>{ setQuery(e.target.value); setIndex(0); }}
          onKeyDown={e=>{
            if (e.nativeEvent.isComposing || e.keyCode === 229 || active < 0) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
            }
            if (e.key === "Enter" && !e.repeat) { e.preventDefault(); choose(results[active]!); }
          }}/>
        <button aria-label="关闭快速跳转" onClick={close}><X size={17}/></button>
      </div>
      <div id={id} role="listbox" aria-label="快速跳转结果">
        {results.map((item,i)=><button type="button" key={item.id} id={id+"-"+i} role="option" tabIndex={-1}
          aria-selected={active===i} onClick={()=>choose(item)}>
          <small>{item.group}</small><span>{item.title}</span><ArrowUpRight size={15}/>
        </button>)}
        {!results.length && <p role="status">没有找到匹配的画布或功能</p>}
      </div>
      <footer>↑ ↓ 选择　 Enter 打开　 Esc 关闭</footer>
    </section>
  </dialog>;
}
