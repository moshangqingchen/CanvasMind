"use client";
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { createLiuguangStore, type LiuguangEdge, type LiuguangStore } from "./liuguang-store";

const EffectsContext = createContext<LiuguangStore | null>(null);
export function LiuguangEffectsProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createLiuguangStore);
  return <EffectsContext.Provider value={store}>{children}</EffectsContext.Provider>;
}
export const useLiuguangStore = () => useContext(EffectsContext);
export function useLiuguangEdge(edge: LiuguangEdge) {
  const store = useLiuguangStore();
  useLayoutEffect(() => { store?.edge(edge); }, [store, edge]);
  useLayoutEffect(() => () => store?.removeEdge(edge.id), [store, edge.id]);
}
