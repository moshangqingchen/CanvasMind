/** A single queue for all visible balance labels. Mounted models never own timers. */
export type BalanceRead = { retryAfterMs?: number; needsLogin?: boolean };
export const balanceInterval = 20_000;
export function createBalanceMonitor(read: (id: string, manual: boolean) => Promise<BalanceRead>) {
  type Watch = { count: number; next: number; blocked?: boolean; manual?: boolean; again?: boolean; busy?: boolean };
  const watches = new Map<string, Watch>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = 0;
  let listening = false;
  const visible = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
  function wake() {
    if (visible()) {
      for (const w of watches.values()) {
        // Restore quickly after a top-up without overriding rate limits.
        if (!w.busy && !w.blocked && w.next < Date.now() + balanceInterval - 3000) w.next = 0;
      }
    }
    schedule();
  }
  function schedule() {
    clearTimeout(timer);
    const mounted = [...watches.values()].some(w => w.count > 0);
    if (mounted !== listening) {
      listening = mounted;
      const method = mounted ? "addEventListener" : "removeEventListener";
      document[method]("visibilitychange", wake);
      window[method]("focus", wake);
      window[method]("online", wake);
      window[method]("offline", wake);
    }
    if (!mounted || !visible() || running >= 3) return;
    let due = Infinity;
    for (const w of watches.values()) if (w.count > 0 && !w.busy) due = Math.min(due, w.next);
    if (Number.isFinite(due)) timer = setTimeout(pump, Math.max(0, due - Date.now()));
  }
  function pump() {
    if (!visible()) return;
    for (const [id, w] of watches) {
      if (running >= 3) break;
      if (!w.count || w.busy || Date.now() < w.next) continue;
      const manual = Boolean(w.manual);
      w.manual = false;
      w.busy = true;
      running++;
      void read(id, manual).catch((): BalanceRead => ({ retryAfterMs: 60_000 })).then(result => {
        w.blocked = Boolean(result.retryAfterMs || result.needsLogin);
        w.next = result.needsLogin ? Infinity : Date.now() + (result.retryAfterMs ?? (w.again ? 1000 : balanceInterval));
        w.busy = false;
        w.again = false;
        running--;
        if (!w.count) watches.delete(id);
        schedule();
      });
    }
    schedule();
  }
  return {
    subscribe(id: string, next = 0, blocked = false) {
      const w = watches.get(id) ?? { count: 0, next, blocked };
      watches.set(id, w);
      w.count++;
      schedule();
      return () => {
        w.count--;
        if (!w.count && !w.busy) watches.delete(id);
        schedule();
      };
    },
    request(id: string, manual = false) {
      const w = watches.get(id);
      if (!w || !w.count || (!manual && w.blocked && w.next > Date.now())) return;
      if (w.busy) { w.again = true; return; }
      w.next = 0;
      w.manual = manual;
      schedule();
    },
  };
}
