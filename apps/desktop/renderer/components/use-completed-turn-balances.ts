"use client";
import { useEffect, useRef } from "react";
import type { ProviderConnectionView } from "../lib/client-api";
import type { CreativeThread } from "../lib/creative-thread";
import { requestSupplierBalance } from "../lib/client-supplier-billing";
import { activeStatus } from "../lib/creative-thread-client";

// Only observe transitions that took place on screen. Reopening a long
// conversation or paging through history must never refresh old accounts.
export function useCompletedTurnBalances(thread?: CreativeThread, connections?: readonly ProviderConnectionView[]) {
  const previous = useRef<CreativeThread | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    if (!connections && thread) return;
    previous.current = thread;
    if (!thread || !before || thread.id !== before.id || thread === before) return;
    const active = new Set(before.turns.filter(t => activeStatus(t.snapshot.run.status)).map(t => t.snapshot.run.id));
    const tail = before.turns.at(-1)?.snapshot.run.id;
    const lastKnown = tail ? thread.turns.findIndex(turn => turn.snapshot.run.id === tail) : -1;
    for (const [index, turn] of thread.turns.entries()) {
      const appended = before.revision > 0 && index > lastKnown && (lastKnown >= 0 || before.turns.length === 0);
      if ((!appended && !active.has(turn.snapshot.run.id)) || activeStatus(turn.snapshot.run.status)) continue;
      const owner = connections?.find(connection => connection.id === turn.draft.connectionId)?.config.supplierId;
      if (typeof owner === "string") requestSupplierBalance(owner);
    }
  }, [thread, connections]);
}
