"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAssetPage, type AssetPage, type AssetPageQuery } from "./asset-pages";
import type { AssetView } from "../components/types";

export function useAssetPage(query: AssetPageQuery, open: boolean, revision: number, onLoaded?: (assets: AssetView[]) => void) {
  const key = JSON.stringify(query);
  const callback = useRef(onLoaded);
  useEffect(() => { callback.current = onLoaded; }, [onLoaded]);
  const owner = useRef<{ key: string; controller: AbortController; busy: boolean } | null>(null);
  const [state, setState] = useState<{ key: string; page: AssetPage; loading: boolean; error: string }>({ key: "", page: { items: [], total: 0, nextCursor: null }, loading: false, error: "" });
  useEffect(() => {
    if (!open) return;
    const context = { key, controller: new AbortController(), busy: true };
    owner.current = context;
    const timer = setTimeout(() => {
      setState({ key, page: { items: [], total: 0, nextCursor: null }, loading: true, error: "" });
      void fetchAssetPage(JSON.parse(key), context.controller.signal).then(page => {
        if (context.controller.signal.aborted || owner.current !== context) return;
        callback.current?.(page.items);
        setState({ key, page, loading: false, error: "" });
      }).catch(() => {
        if (!context.controller.signal.aborted && owner.current === context)
          setState({ key, page: { items: [], total: 0, nextCursor: null }, loading: false, error: "素材读取失败，请重试" });
      }).finally(() => { context.busy = false; });
    }, 150);
    return () => { clearTimeout(timer); context.controller.abort(); if (owner.current === context) owner.current = null; };
  }, [key, open, revision]);
  const more = useCallback(async () => {
    const context = owner.current;
    if (!context || context.busy || context.key !== key || state.key !== key || !state.page.nextCursor) return;
    context.busy = true;
    setState(current => ({ ...current, loading: true, error: "" }));
    try {
      const page = await fetchAssetPage({ ...JSON.parse(key), cursor: state.page.nextCursor }, context.controller.signal);
      if (context.controller.signal.aborted || owner.current !== context) return;
      callback.current?.(page.items);
      setState(current => ({ key, page: { ...page, items: [...new Map([...current.page.items, ...page.items].map(asset => [asset.id, asset])).values()] }, loading: false, error: "" }));
    } catch {
      if (!context.controller.signal.aborted && owner.current === context) setState(current => ({ ...current, loading: false, error: "素材读取失败，请重试" }));
    } finally { context.busy = false; }
  }, [key, state]);
  return { ...(state.key === key ? state : { key, page: { items: [], total: 0, nextCursor: null }, loading: open, error: "" }), more };
}
