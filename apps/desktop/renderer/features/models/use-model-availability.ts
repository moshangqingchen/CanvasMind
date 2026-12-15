"use client";
import { useEffect, useState } from "react";
import { fetchCangyuanAvailability, getCachedCangyuanAvailability } from "../../lib/client-api";
import { receiveModelAvailabilitySnapshot, type ModelAvailabilitySnapshot } from "../../lib/cangyuan-availability-ui";
import { watchModelAvailability } from "./availability-polling";

/** Card activation controls polling; connection scope prevents old badges crossing identities. */
export function useModelAvailability(connectionId: string, active: boolean, identity = connectionId): ModelAvailabilitySnapshot {
  const [observation, setObservation] = useState<{ identity: string; snapshot: ModelAvailabilitySnapshot }>();
  useEffect(() => {
    if (!active || !connectionId) return;
    const empty: ModelAvailabilitySnapshot = { connectionId, items: [], state: "idle" };
    const cached = getCachedCangyuanAvailability(connectionId);
    return watchModelAvailability(connectionId, () => fetchCangyuanAvailability(connectionId),
      snapshot => setObservation({ identity, snapshot }), cached ? receiveModelAvailabilitySnapshot(empty, connectionId, cached) : empty);
  }, [connectionId, active, identity]);
  return active && observation?.identity === identity ? observation.snapshot : { connectionId, items: [], state: "idle" };
}
