import { expect, type Locator } from "@playwright/test";

/** The single deck has a designed 352px column (a smaller mobile column only
 * below 700px). Its inner card excludes the actual two border widths. */
export async function expectParameterDockWidth(panel: Locator) {
  await expect.poll(() => panel.evaluate(element => {
    const deck = element.closest<HTMLElement>(".canvas-parameter-deck");
    if (!deck) return Infinity;
    const expected = window.innerWidth <= 700 ? Math.min(352, window.innerWidth - 88) : 352;
    const style = getComputedStyle(deck);
    const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
    return Math.max(Math.abs(deck.getBoundingClientRect().width - expected),
      Math.abs(element.getBoundingClientRect().width - (expected - borders)));
  })).toBeLessThanOrEqual(1);
}

/** Measure the current root-owned surface, independently of node zoom. Docked
 * cards occupy their own workspace column; they are not world-space overlays. */
export function floatingPanelGeometry(panel: Locator) {
  return panel.evaluate(element => {
    const nodeId = (element as HTMLElement).dataset.configNodeId;
    const node = nodeId ? document.querySelector(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`) : null;
    const card = node?.querySelector(".node-card")?.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    const deck = element.closest<HTMLElement>(".canvas-parameter-deck");
    const dock = element.closest<HTMLElement>(".canvas-parameter-dock");
    const deckBounds = deck?.getBoundingClientRect();
    const dockBounds = dock?.getBoundingClientRect();
    const canvasElement = element.closest(".canvas-wrap") ?? document.querySelector(".canvas-wrap")!;
    const canvas = canvasElement.getBoundingClientRect();
    const rail = document.querySelector(".editor-rail")!.getBoundingClientRect();
    const left = dockBounds?.left ?? Math.max(canvas.left + 8, rail.width > 0 && rail.height > 0 ? rail.right + 8 : 0);
    const right = dockBounds?.right ?? Math.min(canvas.right, window.innerWidth) - 8;
    const top = dockBounds?.top ?? Math.max(canvas.top, 0) + 8;
    const bottom = dockBounds?.bottom ?? Math.min(canvas.bottom, window.innerHeight) - 8;
    const overlapDepth = (other: DOMRect, padding = 0) => Math.max(0, Math.min(
      bounds.right - other.left + padding, other.right + padding - bounds.left,
      bounds.bottom - other.top + padding, other.bottom + padding - bounds.top,
    ));
    const tools = [...document.querySelectorAll(".canvas-toolbar, .react-flow__controls, .react-flow__minimap, .canvas-parameter-dock .node-config-docked")]
      .filter(tool => tool !== element)
      .map(tool => tool.getBoundingClientRect()).filter(tool => tool.width > 0 && tool.height > 0);
    const viewport = document.querySelector(".react-flow__viewport")!;
    const zoom = new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a;
    const panelStyle = getComputedStyle(element);
    const activeCards = deck ? [...deck.querySelectorAll<HTMLElement>('.canvas-parameter-dock[data-active="true"]')]
      .filter(card => card.getClientRects().length > 0) : [];
    const tab = deck?.querySelector(`[role="tab"][aria-controls="${CSS.escape(element.id)}"]`);
    const close = deck ? tab?.parentElement?.querySelector<HTMLButtonElement>('button:not([role="tab"])')
      : element.querySelector<HTMLButtonElement>('[aria-label="关闭模型与参数面板"]');
    if (!close) throw new Error("The visible parameter surface must have its own close action");
    const closeBounds = close.getBoundingClientRect();
    const closeStyle = getComputedStyle(close);
    const expectedHeight = Number.parseFloat(panelStyle.height);
    // Nodes are allowed behind a screen overlay; their geometry is diagnostic.
    const nodeOverlap = card ? overlapDepth(card) : 0;
    const toolOverlap = Math.max(0, ...tools.map(tool => overlapDepth(tool, 8)));
    const scaleError = Math.max(
      Math.abs(bounds.width - Number.parseFloat(panelStyle.width)),
      Math.abs(bounds.height - expectedHeight),
      Math.abs(closeBounds.width - Number.parseFloat(closeStyle.width)),
      Math.abs(closeBounds.height - Number.parseFloat(closeStyle.height)),
    );
    const dockError = deck && deckBounds ? Math.max(0,
      canvas.right - deckBounds.left, 8 - deckBounds.left, deckBounds.right - window.innerWidth + 8,
      8 - deckBounds.top, deckBounds.bottom - window.innerHeight + 8,
      activeCards.length === 1 && activeCards[0] === dock && tab?.getAttribute("aria-selected") === "true" ? 0 : Infinity,
    ) : 0;
    return {
      zoom, x: bounds.x, width: bounds.width, y: bounds.y, height: bounds.height,
      ownerPresent: Boolean(card), cardTop: card?.top ?? null, cardBottom: card?.bottom ?? null,
      expectedHeight, availableHeight: bottom - top,
      nodeOverlap, toolOverlap, scaleError, dockError, docked: Boolean(deck), activeCardCount: activeCards.length,
      floatingError: Math.max(0,
        toolOverlap, scaleError, dockError,
        left - bounds.left, bounds.right - right, top - bounds.top, bounds.bottom - bottom,
      ),
    };
  });
}
