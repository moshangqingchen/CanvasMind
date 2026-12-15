"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CreativeDraft } from "./creative-composer";
import type { CreativeThread, CreativeThreadSummary } from "../lib/creative-thread";
import { readSubmissions } from "../lib/submission-journal";
import { possibleDuplicate, unaccountedSubmission } from "../lib/creative-duplicate";
import { archivedCreativeAssetId } from "../lib/creative-workflow";
import { listThreads, readThread, readThreadChanges, submitCreativeTurn, threadHasActiveRuns } from "../lib/creative-thread-client";

function showAddress(id?: string) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("thread", id);
  else url.searchParams.delete("thread");
  history.replaceState(history.state, "", url);
}
function describe(error: unknown) {
  return error instanceof Error ? error.message : "生成记录暂时无法读取";
}

export function useCreativeThreads() {
  const [threads, setThreads] = useState<CreativeThreadSummary[]>([]);
  const [listError, setListError] = useState("");
  const [thread, setThread] = useState<CreativeThread>();
  const [pending, setPending] = useState<CreativeDraft>();
  const [checking, setChecking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [review, setReview] = useState<{ reason: string; decide: (allow: boolean) => void }>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState("");
  const writing = useRef(false);
  const request = useRef(0);
  const refreshId = useRef(0);
  const refresh = useCallback(async () => {
    const token = ++refreshId.current;
    try {
      const result = await listThreads();
      if (refreshId.current === token) { setThreads(result); setListError(""); }
    } catch (error) {
      if (refreshId.current === token) setListError(describe(error));
    }
  }, []);

  const open = useCallback(async (id?: string) => {
    if (writing.current) return;
    const token = ++request.current;
    setPageError(""); setLoadingMore(false);
    showAddress(id);
    setReadError(""); setUncertain(false);
    setLoading(Boolean(id));
    if (!id) { setThread(undefined); return; }
    setThread(current => current?.id === id ? current : { id, title: "", revision: 0, turns: [] });
    try {
      const next = await readThread(id);
      if (token !== request.current) return;
      setThread(next);
      setUncertain(readSubmissions(id).length > 0);
    } catch (error) {
      if (token === request.current) setReadError(describe(error));
    } finally {
      if (token === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = new URL(location.href).searchParams.get("thread");
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      void refresh();
      if (id && /^creative-thread-[0-9a-f-]{36}$/i.test(id)) void open(id);
    });
    return () => { active = false; };
  }, [refresh, open]);

  const older = useCallback(async () => {
    if (!thread?.before || writing.current || loading || loadingMore) return;
    const token = ++request.current;
    setPageError(""); setLoadingMore(true);
    try {
      const page = await readThread(thread.id, { before: thread.before, limit: "24" });
      if (token !== request.current) return;
      const ids = new Set(thread.turns.map(t => t.snapshot.run.id));
      setThread({ ...thread, before: page.before, hasEarlierAttention: page.hasEarlierAttention,
        turns: [...page.turns.filter(t => !ids.has(t.snapshot.run.id)), ...thread.turns] });
    } catch (error) {
      if (token === request.current) setPageError(describe(error));
    } finally {
      if (token === request.current) setLoadingMore(false);
    }
  }, [thread, loading, loadingMore]);

  // Only read while this conversation is active. A delayed page response
  // cannot replace another selection, a new revision, or a just-created run.
  useEffect(() => {
    if (!thread || loading || loadingMore || checking || pending || (!threadHasActiveRuns(thread) && !uncertain)) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const token = request.current;
    const tick = async () => {
      if (disposed || token !== request.current) return;
      try {
        const next = await readThreadChanges(thread);
        if (disposed || token !== request.current) return;
        if (next.revision < thread.revision) {
          timer = setTimeout(tick, 2500);
          return;
        }
        setThread(next); setReadError("");
        const needsLookup = readSubmissions(next.id).length > 0;
        setUncertain(needsLookup);
        if (!threadHasActiveRuns(next) && !needsLookup) void refresh();
      } catch (error) {
        if (disposed || token !== request.current) return;
        setReadError(describe(error));
        timer = setTimeout(tick, 5000);
      }
    };
    timer = setTimeout(tick, uncertain ? 6000 : 1800);
    return () => { disposed = true; clearTimeout(timer); };
  }, [checking, loading, loadingMore, pending, refresh, thread, uncertain]);

  const generate = useCallback(async (draft: CreativeDraft) => {
    if (loading || loadingMore || writing.current) throw new Error("请等待当前操作完成。");
    if (thread && !thread.revision && readError) throw new Error("请先重新读取对话。");
    const target = thread ?? {
      id: "creative-thread-" + crypto.randomUUID(),
      title: Array.from(draft.prompt.trim().split(/\r?\n/u)[0] ?? "").slice(0, 48).join("") ||
        (draft.mode === "image" ? "图片生成" : "视频生成"),
      revision: 0, turns: [],
    };
    let revision = target.revision;
    writing.current = true;
    // Lock the selected conversation before the first asynchronous check.
    // A long history lookup must not race a switch to another draft.
    request.current++;
    setChecking(true);
    let started = false;
    try {
      if (thread) {
        // Pagination cannot hide an unresolved charge. Include older evidence
        // for the explicit submit check, without rendering all old turns.
        const history = thread.before && (thread.hasEarlierAttention || readSubmissions(thread.id).length)
          ? await readThread(thread.id, {}) : thread;
        const duplicate = possibleDuplicate(history, draft, archivedCreativeAssetId);
        const outstanding = await unaccountedSubmission(history, draft, readSubmissions(thread.id));
        if (duplicate || outstanding) {
          const reason = duplicate
            ? `与 ${new Date(duplicate.snapshot.run.createdAt).toLocaleTimeString("zh-CN")} 的 ${duplicate.draft.modelId} 任务输入相同，原任务结果未知。`
            : "有一笔可能相同的提交还没有收到回执。";
          const allow = await new Promise<boolean>(resolve => {
            setReview({ reason, decide: value => { setReview(undefined); resolve(value); } });
          });
          if (!allow) throw new DOMException("已取消本次生成。", "AbortError");
        }
      }
      started = true;
      setChecking(false);
      setReadError(""); setThread(target); setPending(draft);
      const snapshot = await submitCreativeTurn(draft, target, value => {
        revision = value;
        setThread({ ...target, revision });
        showAddress(target.id);
      });
      const next = { ...target, revision, turns: [...target.turns, { snapshot, draft, outputs: [] }] };
      setThread(next);
      // A local adapter can finish before the POST response arrives.
      if (!threadHasActiveRuns(next)) {
        const resolved = await readThreadChanges({ ...target, revision }).catch(() => undefined);
        if (resolved) setThread(resolved);
        else setReadError("结果读取失败，请重新读取原任务。");
      }
    } catch (error) {
      if (!started) throw error;
      if (!revision) setThread(undefined);
      else setUncertain(readSubmissions(target.id).length > 0);
      throw error;
    } finally {
      writing.current = false; setChecking(false); setPending(undefined);
      if (started && revision) void refresh();
    }
  }, [loading, loadingMore, readError, thread, refresh]);

  return { threads, thread, older, loadingMore, pageError, pending, checking, review, loading, listError, readError, uncertain, refresh, open, generate };
}
