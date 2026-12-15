/** A live measurement of decoded HTTP response bytes, never a billing record. */
export interface ProviderTransfer {
  receivedBytes: number;
  totalBytes?: number;
  bytesPerSecond: number;
  startedAt: string;
  lastByteAt?: string;
  sampledAt: string;
}

interface Meter {
  start: number;
  total: number | undefined;
  received: number;
  last?: number;
  history: { at: number; bytes: number }[];
}

// Different desktop route bundles share this process. Don't serialize measurements,
// URLs, credentials or partial output in the project/database on every chunk.
const host = globalThis as typeof globalThis & { __superCanvasTransfers?: Map<string, Meter> };
const active = host.__superCanvasTransfers ??= new Map<string, Meter>();
const windowMs = 5_000;

export function beginProviderTransfer(id: string, total?: number) {
  const meter: Meter = { start: Date.now(), total, received: 0, history: [] };
  active.set(id, meter);
  return {
    update(bytes: number) {
      if (bytes <= meter.received) return;
      const at = Date.now();
      const bin = meter.history.at(-1);
      const delta = bytes - meter.received;
      if (bin && at >= bin.at && at - bin.at < 250) bin.bytes += delta;
      else meter.history.push({ at, bytes: delta });
      while (meter.history.length > 21 || meter.history[0]!.at < at - windowMs) meter.history.shift();
      meter.last = at;
      meter.received = bytes;
    },
    finish() {
      if (active.get(id) === meter) active.delete(id);
    },
  };
}

export function getProviderTransfer(id: string): ProviderTransfer | undefined {
  const meter = active.get(id);
  if (!meter) return;
  const now = Date.now();
  const recent = meter.history.reduce((sum, bin) => bin.at > now - windowMs ? sum + bin.bytes : sum, 0);
  return {
    receivedBytes: meter.received,
    ...(meter.total && meter.total >= meter.received ? { totalBytes: meter.total } : {}),
    bytesPerSecond: Math.round(recent * 1_000 / Math.max(250, Math.min(windowMs, now - meter.start))),
    startedAt: new Date(meter.start).toISOString(),
    ...(meter.last !== undefined ? { lastByteAt: new Date(meter.last).toISOString() } : {}),
    sampledAt: new Date(now).toISOString(),
  };
}

