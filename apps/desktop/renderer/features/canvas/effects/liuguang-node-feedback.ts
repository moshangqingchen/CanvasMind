"use client";
import { useLayoutEffect, type RefObject } from "react";
import { useLiuguangStore } from "./liuguang-provider";

export function useLiuguangNodeFeedback({ nodeId, status, resultKey, anchorRef }: {
  nodeId: string; status: string; resultKey?: string; anchorRef: RefObject<HTMLElement | null>;
}) {
  const store = useLiuguangStore();
  useLayoutEffect(() => {
    store?.node({ id: nodeId, status, resultKey, element: anchorRef.current?.closest<HTMLElement>(".node-card") ?? null });
  }, [store, nodeId, status, resultKey, anchorRef]);
  useLayoutEffect(() => () => store?.removeNode(nodeId), [store, nodeId]);
}
