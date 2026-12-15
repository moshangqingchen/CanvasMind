const CAPACITY = 1200;
export function createLiuguangTelemetry() {
  const draw = new Float64Array(CAPACITY), intervals = new Float64Array(CAPACITY);
  let count = 0, total = 0, maximum = 0, start = performance.now(), last = 0;
  const percentile = (values: Float64Array, p: number) => {
    const sorted = [...values.subarray(0, Math.min(count, CAPACITY))].sort((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? 0;
  };
  return {
    record(duration: number, now: number) {
      const index = count % CAPACITY; draw[index] = duration; intervals[index] = last ? now - last : 0;
      last = now; count++; total += duration; maximum = Math.max(maximum, duration);
    },
    reset() { count = 0; total = 0; maximum = 0; start = performance.now(); last = 0; draw.fill(0); intervals.fill(0); },
    snapshot() { return { drawCount: count, sampleCount: Math.min(count, CAPACITY), drawP95Ms: percentile(draw, .95),
      drawP99Ms: percentile(draw, .99), drawMaxMs: maximum, totalDrawMs: total,
      drawMsPerSecond: total / Math.max(.001, (performance.now() - start) / 1000),
      drawIntervalP95Ms: percentile(intervals, .95), drawIntervalP99Ms: percentile(intervals, .99) }; },
  };
}
