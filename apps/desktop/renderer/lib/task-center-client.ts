import type { RunSnapshot } from "../components/types";
import { mergeTaskSummaries, TASK_ACTIVE_STATUSES, taskSummaryRevision, type TaskHistoryFilter, type TaskHistoryPage, type TaskSummary } from "./task-center-data";

export interface TaskCenterQuery { canvasId: string; filter?: TaskHistoryFilter; query?: string; cursor?: string; runIds?: readonly string[] }
async function readJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "无法读取任务");
  return body as T;
}
export function fetchTaskHistoryPage(query: TaskCenterQuery, signal: AbortSignal): Promise<TaskHistoryPage> {
  const params = new URLSearchParams({ canvasId: query.canvasId, limit: "30", filter: query.filter ?? "all" });
  if (query.query) params.set("q", query.query);
  if (query.cursor) params.set("cursor", query.cursor);
  if (query.runIds) params.set("runIds", query.runIds.join(","));
  return readJson<TaskHistoryPage>(`/api/runs/history?${params}`, signal).then(page => {
    if (!Array.isArray(page?.items) || !Array.isArray(page.activeRunIds) || !page.activeRunIds.every(id => typeof id === "string") ||
      !page.counts || ![page.counts.all, page.counts.active, page.counts.attention, page.counts.succeeded].every(Number.isFinite) ||
      !(page.nextCursor === null || typeof page.nextCursor === "string") || !page.items.every(item => item?.run?.id && typeof item.revision === "string"))
      throw new Error("任务历史响应无效，请重新读取");
    return page;
  });
}
export const fetchTaskDetails = (id: string, signal: AbortSignal): Promise<RunSnapshot> => readJson(`/api/runs/${encodeURIComponent(id)}`, signal);

export interface TaskCenterState {
  items: TaskSummary[]; counts: TaskHistoryPage["counts"]; nextCursor: string | null;
  loaded: boolean; busy: boolean; loadingMore: boolean; loadError: string | null;
  details: Record<string, RunSnapshot>; detailErrors: Record<string, string>; pendingDetails: string[];
}
export const emptyTaskCenterState = (): TaskCenterState => ({ items: [], counts: { all: 0, active: 0, attention: 0, succeeded: 0 },
  nextCursor: null, loaded: false, busy: false, loadingMore: false, loadError: null, details: {}, detailErrors: {}, pendingDetails: [] });
const matches = (item: TaskSummary, filter: TaskHistoryFilter = "all") => filter === "all" || filter === "active" && TASK_ACTIVE_STATUSES.has(item.run.status) ||
  filter === "attention" && ["failed", "needs_attention"].includes(item.run.status) || filter === "succeeded" && item.run.status === "succeeded";

/** One modal session owns cancellable page reads, lazy details and active-only polling. */
export class TaskCenterReader {
  state = emptyTaskCenterState();
  private visible = true;
  private disposed = false;
  private epoch = 0;
  private sequence = 0;
  private accepted = new Map<string, number>();
  private activeIds: string[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private reads = new Set<AbortController>();
  private detailReads = new Map<string, Promise<RunSnapshot | undefined>>();
  private detailRevisions = new Map<string, string>();
  private expanded = new Set<string>();
  constructor(private query: TaskCenterQuery, private changed: (state: TaskCenterState) => void,
    private transport = { page: fetchTaskHistoryPage, details: fetchTaskDetails }) {}
  private publish(patch: Partial<TaskCenterState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch }; this.changed(this.state);
  }
  private controller() { const value = new AbortController(); this.reads.add(value); return value; }
  private stopReads() { clearTimeout(this.timer); for (const read of this.reads) read.abort(); this.reads.clear(); }
  dispose() { this.disposed = true; this.epoch++; this.stopReads(); }
  setVisible(value: boolean) {
    if (value === this.visible || this.disposed) return;
    this.visible = value; this.epoch++; this.stopReads(); this.detailReads.clear();
    this.publish({ busy: false, loadingMore: false, pendingDetails: [] });
    if (value) void this.refresh();
  }
  private merge(items: TaskSummary[], sequence: number, removeIds: readonly string[] = []) {
    const previous = this.state.items.filter(item => !removeIds.includes(item.run.id) || (this.accepted.get(item.run.id) ?? 0) > sequence);
    const incoming = items.filter(item => (this.accepted.get(item.run.id) ?? 0) <= sequence);
    const details = { ...this.state.details };
    for (const item of incoming) {
      this.accepted.set(item.run.id, sequence);
      if (this.detailRevisions.get(item.run.id) !== taskSummaryRevision(item)) delete details[item.run.id];
    }
    this.publish({ items: mergeTaskSummaries(previous, incoming).filter(item => matches(item, this.query.filter)), details });
    for (const id of this.expanded) void this.ensureDetails(id);
  }
  private schedule() {
    clearTimeout(this.timer);
    if (!this.disposed && this.visible && this.activeIds.length) this.timer = setTimeout(() => { void this.pollActive(); }, 4000);
  }
  async refresh() {
    if (this.disposed || !this.visible) return;
    const epoch = ++this.epoch, sequence = ++this.sequence;
    this.stopReads(); this.detailReads.clear();
    const controller = this.controller();
    this.publish({ busy: true, loadingMore: false, loadError: null, pendingDetails: [] });
    try {
      const page = await this.transport.page(this.query, controller.signal);
      if (this.disposed || !this.visible || epoch !== this.epoch) return;
      this.activeIds = page.activeRunIds;
      // A manual refresh starts from the newest page; older records stay on disk.
      this.publish({ items: [], counts: page.counts, nextCursor: page.nextCursor, loaded: true });
      this.merge(page.items, sequence);
    } catch (error) {
      if (!controller.signal.aborted && epoch === this.epoch) this.publish({ loadError: error instanceof Error ? error.message : "无法读取任务历史" });
    } finally {
      this.reads.delete(controller);
      if (!this.disposed && epoch === this.epoch) { this.publish({ busy: false }); this.schedule(); }
    }
  }
  async loadMore() {
    if (!this.visible || this.disposed || this.state.busy || this.state.loadingMore || !this.state.nextCursor) return;
    const epoch = this.epoch, sequence = ++this.sequence, controller = this.controller();
    this.publish({ loadingMore: true, loadError: null });
    try {
      const page = await this.transport.page({ ...this.query, cursor: this.state.nextCursor }, controller.signal);
      if (this.disposed || !this.visible || epoch !== this.epoch) return;
      this.publish({ nextCursor: page.nextCursor }); this.merge(page.items, sequence);
    } catch (error) {
      if (!controller.signal.aborted && epoch === this.epoch) this.publish({ loadError: error instanceof Error ? error.message : "无法读取更多任务" });
    } finally { this.reads.delete(controller); if (epoch === this.epoch) this.publish({ loadingMore: false }); }
  }
  private async pollActive() {
    if (this.disposed || !this.visible || !this.activeIds.length) return;
    const epoch = this.epoch, sequence = ++this.sequence, controller = this.controller(), ids = [...this.activeIds];
    try {
      let latest: TaskHistoryPage | undefined;
      const items: TaskSummary[] = [];
      for (let n = 0; n < ids.length; n += 50) {
        latest = await this.transport.page({ canvasId: this.query.canvasId, query: this.query.query, runIds: ids.slice(n, n + 50) }, controller.signal);
        items.push(...latest.items);
      }
      if (this.disposed || !this.visible || epoch !== this.epoch || !latest) return;
      this.activeIds = latest.activeRunIds;
      this.publish({ counts: latest.counts, loadError: null }); this.merge(items, sequence, ids);
    } catch (error) {
      if (!controller.signal.aborted && epoch === this.epoch) this.publish({ loadError: error instanceof Error ? error.message : "任务状态更新失败" });
    } finally { this.reads.delete(controller); if (epoch === this.epoch) this.schedule(); }
  }
  watchDetails(ids: readonly string[]) { this.expanded = new Set(ids); for (const id of ids) void this.ensureDetails(id); }
  async ensureDetails(id: string): Promise<RunSnapshot | undefined> {
    if (this.disposed || !this.visible) return;
    const item = this.state.items.find(item => item.run.id === id); if (!item) return;
    const revision = taskSummaryRevision(item);
    if (this.state.details[id] && this.detailRevisions.get(id) === revision) return this.state.details[id];
    const pending = this.detailReads.get(id); if (pending) return pending;
    const epoch = this.epoch, controller = this.controller();
    this.publish({ pendingDetails: [...this.state.pendingDetails.filter(value => value !== id), id], detailErrors: { ...this.state.detailErrors, [id]: "" } });
    const request: Promise<RunSnapshot | undefined> = this.transport.details(id, controller.signal).then(snapshot => {
      if (!snapshot?.run || !Array.isArray(snapshot.nodes)) throw new Error("任务详情响应无效，请重新读取");
      if (snapshot.run.id !== id || snapshot.run.canvasId !== this.query.canvasId) throw new Error("任务详情身份已改变，请重新读取");
      if (this.disposed || !this.visible || epoch !== this.epoch || taskSummaryRevision(this.state.items.find(item => item.run.id === id) ?? item) !== revision) return;
      this.detailRevisions.set(id, revision); this.publish({ details: { ...this.state.details, [id]: snapshot } }); return snapshot;
    }).catch((error: unknown) => {
      if (!controller.signal.aborted && epoch === this.epoch) this.publish({ detailErrors: { ...this.state.detailErrors, [id]: error instanceof Error ? error.message : "无法读取任务详情" } });
      return undefined;
    }).finally(() => {
      this.reads.delete(controller);
      if (this.detailReads.get(id) === request) { this.detailReads.delete(id); this.publish({ pendingDetails: this.state.pendingDetails.filter(value => value !== id) }); }
      if (!this.disposed && this.visible && epoch === this.epoch && this.expanded.has(id) &&
        taskSummaryRevision(this.state.items.find(item => item.run.id === id) ?? item) !== revision) queueMicrotask(() => { void this.ensureDetails(id); });
    });
    this.detailReads.set(id, request); return request;
  }
}
