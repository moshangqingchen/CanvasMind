import type { AppUpdateView } from "./client-api";
import type { DesktopBridgeApi } from "./desktop-client";

type Bridge = Pick<DesktopBridgeApi, "onOpenUpdate" | "onUpdate" | "getUpdate" | "update">;
type Action = Parameters<Bridge["update"]>[0];
type Canvas = {
  save: () => Promise<void>;
  notify: (message: string, tone?: "success" | "error") => void;
};
type State = { open: boolean; busy: boolean; reloadReady: boolean; status: AppUpdateView | null };
const initial: State = { open: false, busy: false, reloadReady: false, status: null };
const active = new Set(["downloading", "ready", "waiting_for_idle", "applying"]);
const notices: Record<Action, string> = {
  check: "正在检查 GitHub Release", defer: "已延后此版本更新",
  download: "更新包开始后台下载", apply: "更新已提交，服务将在空闲后切换",
};

/** One IPC owner per renderer. Switching pages only changes the canvas save/notification target. */
export function createAppUpdateSession() {
  let state = initial;
  const listeners = new Set<() => void>();
  function publish(patch: Partial<State>) {
    state = { ...state, ...patch };
    listeners.forEach(fn => fn());
  }

  let api: Bridge | undefined;
  let canvas: Canvas | undefined;
  let noticed: string | undefined;
  let poll: ReturnType<typeof setTimeout> | undefined;
  let readId = 0;
  let lifetime = 0;

  function schedule() {
    clearTimeout(poll);
    if (!api || !canvas) return;
    const status = state.status;
    const delay = status && active.has(status.phase) ? 2_000 : Math.max(60, status?.intervalSeconds ?? 600) * 1000;
    poll = setTimeout(() => void refresh(), delay);
  }

  function accept(status: AppUpdateView, announce: boolean) {
    const current = state.status?.currentVersion;
    const changed = Boolean(canvas && current && current !== status.currentVersion && status.phase === "idle");
    const version = status.latest?.version;
    const found = announce && status.phase === "available" && version && version !== noticed;
    if (found) noticed = version;
    publish({ status, open: state.open || changed || Boolean(found), reloadReady: state.reloadReady || changed });
    schedule();
  }

  async function refresh(announce = true, explicit = false) {
    if (!api) return;
    const id = ++readId;
    try {
      const next = await api.getUpdate();
      // A pushed event or a later read wins over this promise, including after unmount.
      if (id === readId) accept(next, announce);
    } catch (error) {
      if (id !== readId) return;
      schedule();
      if (explicit) throw error;
    }
  }

  function open() {
    publish({ open: true });
    void refresh(false);
  }

  function connect(bridge: Bridge) {
    api = bridge;
    const offOpen = bridge.onOpenUpdate(open);
    const offStatus = bridge.onUpdate(status => { ++readId; accept(status, true); });
    void refresh();
    return () => {
      ++lifetime;
      ++readId;
      offOpen();
      offStatus();
      api = undefined;
      clearTimeout(poll);
      state = initial;
      noticed = undefined;
    };
  }

  function attachCanvas(current: Canvas) {
    canvas = current;
    schedule();
    return () => {
      if (canvas === current) {
        canvas = undefined;
        clearTimeout(poll);
      }
    };
  }

  async function run(action: Action, report: (message: string) => void) {
    if (state.busy) return;
    const owner = lifetime;
    ++readId;
    const previous = state.status?.lastCheckedAt;
    const target = canvas;
    publish({ busy: true });
    try {
      if (!api) throw new Error("请在桌面 App 中更新");
      if (action === "apply" && target) {
        await target.save();
        if (owner !== lifetime) return;
        if (target !== canvas) throw new Error("画布已切换，请重新确认更新");
      }
      await api.update(action);
      if (owner !== lifetime) return;
      if (action === "defer") publish({ open: false });
      if (target && target === canvas)
        target.notify(notices[action], action === "apply" || action === "download" ? "success" : undefined);
      if (target && action !== "check") await new Promise(resolve => setTimeout(resolve, 700));
      if (owner !== lifetime) return;
      await refresh(false, true);
      if (target && action === "check") {
        const deadline = Date.now() + 12_000;
        while (owner === lifetime && target === canvas && Date.now() < deadline) {
          const status = state.status;
          if (status?.phase === "available" || status?.phase === "failed" ||
              (status?.phase === "idle" && status.lastCheckedAt !== previous)) break;
          await new Promise(resolve => setTimeout(resolve, 500));
          if (owner === lifetime && target === canvas) await refresh(false, true);
        }
      }
    } catch (error) {
      if (owner === lifetime) {
        const message = error instanceof Error ? error.message : "更新操作失败";
        if (canvas) canvas.notify(message, "error");
        else report(message);
      }
    } finally {
      if (owner === lifetime) { publish({ busy: false }); schedule(); }
    }
  }

  return {
    connect, attachCanvas, run, open,
    close: () => publish({ open: false }),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => state,
    getServerSnapshot: () => initial,
    getLatestVersion: () => state.status?.latest?.version,
  };
}

export const appUpdates = createAppUpdateSession();
