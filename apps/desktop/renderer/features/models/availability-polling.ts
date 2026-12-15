import { CANGYUAN_AVAILABILITY_REFRESH_MS, receiveModelAvailabilitySnapshot,
  type ModelAvailabilitySnapshot } from "../../lib/cangyuan-availability-ui";
import type { CangyuanAvailabilitySnapshot } from "../../lib/cangyuan-availability-types";

/** An active card owns this independent read loop. Menu events never restart it. */
export function watchModelAvailability(connectionId: string,
  read: () => Promise<CangyuanAvailabilitySnapshot & { source?: "live" | "cache" | "stale" }>,
  publish: (snapshot: ModelAvailabilitySnapshot) => void,
  initial: ModelAvailabilitySnapshot = { connectionId, items: [], state: "idle" }) {
  let stopped = false;
  let snapshot = initial;
  let nextRead: ReturnType<typeof setTimeout> | undefined;
  const emit = (next: ModelAvailabilitySnapshot) => { if (!stopped) { snapshot = next; publish(next); } };
  const refresh = async () => {
    if (stopped) return;
    emit({ ...snapshot, state: snapshot.items.length ? snapshot.state : "loading" });
    try {
      const incoming = await read();
      if (!stopped) emit(receiveModelAvailabilitySnapshot(snapshot, connectionId, incoming));
    } catch {
      emit({ ...snapshot, state: "error" });
    } finally {
      if (!stopped) nextRead = setTimeout(() => { void refresh(); }, CANGYUAN_AVAILABILITY_REFRESH_MS);
    }
  };
  // Expire a healthy badge even when a read is hanging. This clock does no IO.
  const clock = setInterval(() => emit({ ...snapshot }), CANGYUAN_AVAILABILITY_REFRESH_MS);
  void Promise.resolve().then(refresh);
  return () => { stopped = true; clearInterval(clock); if (nextRead) clearTimeout(nextRead); };
}
