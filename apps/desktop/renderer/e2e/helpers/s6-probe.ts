import type { Locator, Page } from "@playwright/test";

type Fiber = { tag: number; flags: number; type?: unknown; child?: Fiber; sibling?: Fiber; return?: Fiber;
  memoizedProps?: { id?: string; nodeId?: string; presentation?: string; data?: Record<string, unknown>; quote?: CommittedQuote } };
type CommittedQuote = { model?: { id: string; pricing?: { unitAmount?: number; currency?: string } } | null;
  parameters: Record<string, unknown>; displayCost: string };
type CommittedPanel = { data: Record<string, unknown>; quote?: CommittedQuote };
type Identity = { connectionId: string; model: string; parameters: Record<string, unknown> };
export type ReadyContract = { nodeId: string; identity: Identity; kind: "parameters" | "model-menu" | "route-switch" | "route-menu";
  surface: string; controls: string[]; price: string; priceAmount: string; totalPriceAmount: string; routeId: string;
  quoteParameters: Record<string, unknown>;
  domValues: { selector: string; expected: string; kind: "value" | "text" | "data-value" }[];
  modelMenu?: string; routeMenu?: string; expectedMenuModelId?: string };
type Row = { started: number; firstFrameMs?: number; fullyExpandedMs?: number; sourceEvent?: string; trusted?: boolean;
  nodeCommits: Record<string, number>; workflowCommits: Record<string, number>; rootCommits: number; hookMs: number;
  firstFrameNodeCommits?: Record<string, number>; priceOpacity?: number; invalid?: string; identity?: Identity; readiness?: Record<string, unknown>;
  readinessTransitions?: Array<{ reason: string; milliseconds: number }>;
  startedEpochMilliseconds?: number; commitDetails?: Array<Record<string, unknown>>;
  quoteIdentity?: { connectionId: string; model: string; parameters: Record<string, unknown>; unitAmount: number; currency: string; displayCost: string } };
type Probe = { bind(): string[]; arm(trigger: Element, contract: ReadyContract): void; result(): Promise<Row>;
  ownerData(id: string): Record<string, unknown> | undefined; diagnostics(): unknown;
  beginCommitObservation(): void; endCommitObservation(): Row };
type ProbeWindow = Window & { __s6?: Probe; __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown };

/** Genuine React commit observation. No DOM-mutation render counter. */
export async function installS6Probe(page: Page, diagnosticCommits = false) {
  await page.addInitScript((diagnosticCommits: boolean) => {
    const w = window as ProbeWindow, componentTags = new Set([0, 1, 2, 11, 14, 15]);
    if (w.__REACT_DEVTOOLS_GLOBAL_HOOK__) throw new Error("S6 requires sole ownership of its isolated DevTools hook");
    const roots = new Set<{ current: Fiber }>(), previous = new WeakMap<object, WeakSet<Fiber>>();
    const ownerTypes = new Set<unknown>(), owners = new Map<string, Record<string, unknown>>();
    const ownerProps = new Map<string, Record<string, unknown>>();
    const panelsByRoot = new WeakMap<object, Map<string, CommittedPanel>>();
    const renderers = new Map<number, unknown>();
    let commitsSeen = 0, active: Row | null = null, pending: Promise<Row> | null = null;
    const hookErrors: string[] = [];
    let release: ((row: Row) => void) | null = null, cleanup: (() => void) | null = null;
    const walkRoot = (root: { current: Fiber }, capture: Row | null) => {
      const before = performance.now(), old = previous.get(root), current = new WeakSet<Fiber>();
      const panels = new Map<string, CommittedPanel>();
      const renderedNodes = new Set<string>(), renderedOwners = new Set<string>();
      const walk = (fiber: Fiber | undefined, inherited?: string, inheritedPanel?: string) => {
        if (!fiber) return;
        current.add(fiber);
        const isOwner = ownerTypes.has(fiber.type) && typeof fiber.memoizedProps?.id === "string";
        const id = isOwner ? fiber.memoizedProps!.id : inherited;
        const previousProps = isOwner ? ownerProps.get(id!) : undefined;
        if (isOwner && fiber.memoizedProps?.data) {
          owners.set(id!, fiber.memoizedProps.data);
          ownerProps.set(id!, fiber.memoizedProps as Record<string, unknown>);
        }
        // The retained dock is mounted outside WorkflowNode. Read its actual
        // committed nodeId/data/quote independently; never count it as a node
        // card commit or substitute expected identity for observed panel props.
        const props = fiber.memoizedProps;
        const isPanel = componentTags.has(fiber.tag) && props?.presentation === "parameters" &&
          typeof props.nodeId === "string" && !!props.data;
        const panelId = isPanel ? props!.nodeId : inheritedPanel;
        if (isPanel) panels.set(panelId!, { data: props!.data! });
        if (panelId && props?.quote?.model && props.quote.parameters && panels.has(panelId)) panels.get(panelId)!.quote = props.quote;
        // A bailout may reuse a subtree with old PerformedWork flags. Both
        // newly committed fiber identity and PerformedWork must be present.
        if (capture && id && !old?.has(fiber) && (fiber.flags & 1) !== 0 && componentTags.has(fiber.tag)) {
          renderedNodes.add(id); if (isOwner) renderedOwners.add(id);
          if (diagnosticCommits) {
            const changed = (a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined) =>
              [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter(key => !Object.is(a?.[key], b?.[key]));
            const describe = (value: unknown): unknown => value === null || typeof value === "boolean" || typeof value === "number" ? value
              : typeof value === "string" ? { kind: "string", length: value.length }
                : Array.isArray(value) ? { kind: "array", length: value.length } : { kind: typeof value, keys: value && typeof value === "object" ? Object.keys(value) : undefined };
            const dataKeys = isOwner ? changed(previousProps?.data as Record<string, unknown> | undefined, props?.data) : [];
            (capture.commitDetails ??= []).push({ nodeId: id, owner: isOwner, milliseconds: performance.now() - capture.started,
              component: typeof fiber.type === "function" ? fiber.type.name : String(fiber.type),
              domExists: !!document.querySelector(`.react-flow__node[data-id="${id}"] .node-card`),
              propsKeys: isOwner ? changed(previousProps, props as Record<string, unknown> | undefined) : undefined, dataKeys,
              dataChanges: Object.fromEntries(dataKeys.map(key => [key, { before: describe((previousProps?.data as Record<string, unknown> | undefined)?.[key]), after: describe(props?.data?.[key]) }])) });
          }
        }
        walk(fiber.child, id, panelId); walk(fiber.sibling, inherited, inheritedPanel);
      };
      walk(root.current); previous.set(root, current); panelsByRoot.set(root, panels);
      if (capture) {
        capture.rootCommits++;
        for (const id of renderedNodes) capture.nodeCommits[id] = (capture.nodeCommits[id] ?? 0) + 1;
        for (const id of renderedOwners) capture.workflowCommits[id] = (capture.workflowCommits[id] ?? 0) + 1;
        capture.hookMs += performance.now() - before;
      }
    };
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers,
      inject(renderer: unknown) { const id = renderers.size + 1; renderers.set(id, renderer); return id; },
      onCommitFiberRoot(_id: number, root: { current: Fiber }) {
        commitsSeen++; roots.add(root);
        try { walkRoot(root, active); } catch (error) { hookErrors.push(error instanceof Error ? error.message : String(error)); }
      },
      onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    };
    const visible = (element: Element | null): element is HTMLElement => {
      if (!(element instanceof HTMLElement) || !element.isConnected) return false;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) return false;
      for (let p: HTMLElement | null = element; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0 || p.inert) return false;
      }
      return true;
    };
    const usable = (element: Element | null) => {
      if (!visible(element) || element.matches(":disabled,[aria-disabled=true]")) return false;
      const r = element.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit === element || element.contains(hit);
    };
    const same = (data: Record<string, unknown> | undefined, expected: Identity) => !!data &&
      data.connectionId === expected.connectionId && data.model === expected.model &&
      Object.entries(expected.parameters).every(([key, value]) => (data.parameters as Record<string, unknown> | undefined)?.[key] === value);
    w.__s6 = {
      bind() {
        for (const card of document.querySelectorAll<HTMLElement>(".react-flow__node .node-card")) {
          const id = card.closest(".react-flow__node")?.getAttribute("data-id");
          const key = Object.keys(card).find(k => k.startsWith("__reactFiber$"));
          let fiber = key ? (card as unknown as Record<string, Fiber>)[key] : undefined;
          while (fiber) {
            if (fiber.memoizedProps?.id === id && fiber.memoizedProps?.data && componentTags.has(fiber.tag)) { ownerTypes.add(fiber.type); break; }
            fiber = fiber.return;
          }
        }
        for (const root of roots) walkRoot(root, null);
        if (!renderers.size || !commitsSeen || owners.size !== 3) throw new Error("Invalid S6 React probe: renderer/root/three owners were not observed");
        return [...owners.keys()];
      },
      ownerData(id) { return owners.get(id); },
      diagnostics() { return { renderers: renderers.size, commitsSeen, owners: [...owners.keys()], hookErrors,
        counters: "React commit + PerformedWork + new fiber, by logical WorkflowNode subtree; separately mounted dock components are not node-card commits" }; },
      beginCommitObservation() {
        if (active || cleanup) throw new Error("S6 capture already active");
        active = { started: performance.now(), nodeCommits: {}, workflowCommits: {}, rootCommits: 0, hookMs: 0 };
      },
      endCommitObservation() {
        if (!active || cleanup) throw new Error("No standalone commit observation active");
        const row = active;
        active = null;
        if (hookErrors.length) row.invalid = `React commit hook failed: ${hookErrors.join("; ")}`;
        return row;
      },
      arm(trigger, contract) {
        if (cleanup || active) throw new Error("S6 capture already active");
        const row: Row = { started: 0, nodeCommits: {}, workflowCommits: {}, rootCommits: 0, hookMs: 0 };
        pending = new Promise(resolve => { release = resolve; });
        let raf = 0, candidate = false, started = false, lastBounds = "", stableBounds = 0;
        const finish = (invalid?: string) => {
          if (invalid || hookErrors.length) row.invalid = invalid ?? `React commit hook failed: ${hookErrors.join("; ")}`;
          active = null; cleanup?.(); cleanup = null; release?.(row); release = null;
        };
        const read = () => {
          const recordReadiness = (reason: string, observed?: unknown) => {
            if (row.readiness?.reason !== reason) (row.readinessTransitions ??= []).push({ reason, milliseconds: performance.now() - row.started });
            row.readiness = { reason, observed };
          };
          const notReady = (reason: string, observed?: unknown) => { recordReadiness(reason, observed); return false; };
          const identityOf = (value: Record<string, unknown> | undefined) => value && ({
            connectionId: value.connectionId, model: value.model, parameters: value.parameters,
          });
          const surface = document.querySelector(contract.surface), data = owners.get(contract.nodeId);
          if (!same(data, contract.identity)) return notReady("owner identity", identityOf(data));
          if (!visible(surface) || surface.querySelector("[data-panel-loading=true]")) return notReady("surface unavailable");
          // This is the actual quote passed in the committed React tree. The
          // production quote has no connection field; pair it with this same
          // node's committed connection and verify real model/inputs/price.
          const committedPanel = [...roots].map(root => panelsByRoot.get(root)?.get(contract.nodeId)).find(Boolean);
          if (!same(committedPanel?.data, contract.identity) || !same(committedPanel?.data, {
            connectionId: String(data!.connectionId), model: String(data!.model), parameters: data!.parameters as Record<string, unknown>,
          })) return notReady("committed panel identity", identityOf(committedPanel?.data));
          const committedQuote = committedPanel?.quote;
          if (committedQuote?.model?.id !== contract.identity.model || committedQuote.model.pricing?.currency !== "CNY" ||
            committedQuote.model.pricing.unitAmount !== Number(contract.priceAmount) ||
            !Object.entries(contract.quoteParameters).every(([key, value]) => committedQuote.parameters[key] === value) ||
            !committedQuote.displayCost.includes(contract.totalPriceAmount)) return notReady("committed quote", committedQuote && {
              model: committedQuote.model?.id, pricing: committedQuote.model?.pricing, parameters: committedQuote.parameters, displayCost: committedQuote.displayCost,
            });
          const route = surface.querySelector('[aria-label="当前线路"] [title]');
          const model = surface.querySelector(".node-model-select-trigger");
          const descriptions = model?.getAttribute("aria-describedby")?.split(/\s+/u).map(id => document.getElementById(id)?.textContent ?? "").join(" ") ?? "";
          const quote = surface.querySelector(contract.price);
          if (!route?.getAttribute("title")?.includes(contract.routeId) || !descriptions.includes(contract.identity.model) || !visible(quote) ||
            !quote.textContent?.includes(contract.priceAmount) || !quote.textContent.includes("CNY")) return notReady("DOM identity or unit quote", {
              route: route?.getAttribute("title"), descriptions, quote: quote?.textContent,
            });
          if (!contract.controls.every(selector => usable(surface.querySelector(selector)))) return notReady("required control unavailable",
            contract.controls.map(selector => ({ selector, usable: usable(surface.querySelector(selector)) })));
          const total = surface.querySelector('[data-testid="param-panel-total-price"]');
          if (!visible(total) || !total.textContent?.includes(contract.totalPriceAmount)) return notReady("total quote", total?.textContent);
          for (const expected of contract.domValues) {
            const element = surface.querySelector(expected.selector);
            if (!visible(element)) return notReady("parameter not visible", expected.selector);
            const actual = expected.kind === "value" ? (element as HTMLInputElement).value
              : expected.kind === "data-value" ? element.getAttribute("data-value") : element.textContent;
            if (expected.kind === "text" ? !actual?.includes(expected.expected) : actual !== expected.expected) return notReady("parameter value", { ...expected, actual });
          }
          if (contract.kind === "model-menu") {
            const menu = document.querySelector(contract.modelMenu!);
            const selected = menu?.querySelector('[role=option][aria-selected=true]');
            const ids = selected?.getAttribute("aria-describedby")?.split(/\s+/u).map(id => document.getElementById(id)?.textContent ?? "").join(" ") ?? "";
            if (!visible(menu) || !usable(menu.querySelector('[aria-label="搜索模型名称或 ID"]')) || !ids.includes(contract.expectedMenuModelId!)) return notReady("model menu", { visible: visible(menu), ids });
          }
          if (contract.kind === "route-menu") {
            const menu = document.querySelector(contract.routeMenu!);
            if (!visible(menu) || !usable(menu.querySelector("button[data-route-choice]")) ||
              menu.querySelector('[aria-label="报价比对型号"]')?.getAttribute("title") !== contract.identity.model) return notReady("route menu", { visible: visible(menu) });
          }
          row.identity = { connectionId: String(data!.connectionId), model: String(data!.model), parameters:
            Object.fromEntries(Object.keys(contract.identity.parameters).map(key => [key, (data!.parameters as Record<string, unknown>)[key]])) };
          row.quoteIdentity = { connectionId: String(data!.connectionId), model: committedQuote.model.id,
            parameters: Object.fromEntries(Object.keys(contract.quoteParameters).map(key => [key, committedQuote.parameters[key]])),
            unitAmount: Number(committedQuote.model.pricing.unitAmount), currency: committedQuote.model.pricing.currency,
            displayCost: committedQuote.displayCost };
          row.priceOpacity = Number(getComputedStyle(quote).opacity);
          recordReadiness("ready");
          return true;
        };
        const frame = (now: number) => {
          if (now - row.started > 10_000) { finish("Correct identity and interactive content did not settle within 10s"); return; }
          const correct = read();
          if (correct && candidate && row.firstFrameMs === undefined) {
            // Correct content survived the preceding paint, not only a DOM write.
            row.firstFrameMs = now - row.started; row.firstFrameNodeCommits = { ...row.nodeCommits };
            performance.mark(`s6:${contract.kind}:content-frame`);
          }
          candidate = correct;
          const surface = document.querySelector(contract.surface);
          const topSurface = contract.kind === "model-menu" ? document.querySelector(contract.modelMenu!)
            : contract.kind === "route-menu" ? document.querySelector(contract.routeMenu!) : surface;
          const finiteActive = [...(surface?.getAnimations({ subtree: true }) ?? []), ...(topSurface?.getAnimations({ subtree: true }) ?? [])]
            .some(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().iterations)) && (animation.playState === "running" || animation.pending));
          const r = topSurface?.getBoundingClientRect(), bounds = r ? [r.x, r.y, r.width, r.height].join(":") : "";
          stableBounds = bounds === lastBounds ? stableBounds + 1 : 0; lastBounds = bounds;
          if (correct && row.firstFrameMs !== undefined && !finiteActive && stableBounds >= 2) { row.fullyExpandedMs = now - row.started; finish(); return; }
          raf = requestAnimationFrame(frame);
        };
        const begin = (event: Event) => {
          if (started || !(event.target instanceof Node) || !trigger.contains(event.target)) return;
          if (event instanceof KeyboardEvent && !["Enter", " "].includes(event.key)) return;
          started = true; row.started = performance.now(); row.sourceEvent = event.type; row.trusted = event.isTrusted;
          row.startedEpochMilliseconds = performance.timeOrigin + row.started;
          performance.mark(`s6:${contract.kind}:pointerdown`);
          if (!event.isTrusted) { finish("Untrusted synthetic event cannot establish the latency sample"); return; }
          active = row; raf = requestAnimationFrame(frame);
        };
        document.addEventListener("pointerdown", begin, true); document.addEventListener("keydown", begin, true);
        cleanup = () => { cancelAnimationFrame(raf); document.removeEventListener("pointerdown", begin, true); document.removeEventListener("keydown", begin, true); };
      },
      result() { if (!pending) throw new Error("S6 capture not armed"); return pending; },
    };
  }, diagnosticCommits);
}

export async function measureS6(page: Page, trigger: Locator, contract: ReadyContract) {
  await trigger.evaluate((element, value) => (window as ProbeWindow).__s6!.arm(element, value), contract);
  await trigger.click();
  return page.evaluate(() => (window as ProbeWindow).__s6!.result());
}

export const beginS6CommitObservation = (page: Page) => page.evaluate(() => (window as ProbeWindow).__s6!.beginCommitObservation());
export const endS6CommitObservation = (page: Page) => page.evaluate(() => (window as ProbeWindow).__s6!.endCommitObservation());
