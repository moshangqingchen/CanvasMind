"use client";
import { memo, useCallback, useRef } from "react";
import { PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { CanvasParameterDock } from "./canvas-parameter-dock";
import type { CanvasNodeData } from "../../../components/types";
import { SelectionIndicator } from "../../../ui/SelectionIndicator";
import "./canvas-parameter-deck.css";

type Card = { id: string; data: CanvasNodeData };
type Actions = { onClose: (id: string) => void; onFocus: (id: string) => void; register: (id: string, element: HTMLElement | null) => void };
const ParameterCard = memo(function ParameterCard({ card, active, hidden, onClose, onFocus, register }: Actions & { card: Card; active: boolean; hidden: boolean }) {
  const close = useCallback(() => onClose(card.id), [card.id, onClose]);
  const focus = useCallback(() => onFocus(card.id), [card.id, onFocus]);
  const element = useCallback((value: HTMLElement | null) => register(card.id, value), [card.id, register]);
  return <CanvasParameterDock nodeId={card.id} data={card.data} active={active} hidden={hidden}
    onRequestClose={close} onRequestFocus={focus} registerPanelElement={element} />;
});

/** All keyed cards stay mounted; only one card may own focus, scroll and menus. */
export const CanvasParameterDeck = memo(function CanvasParameterDeck({ cards, activeId, collapsed, onCollapsedChange, onClose, onFocus, register }: Actions & {
  cards: Card[]; activeId: string | null; collapsed: boolean; onCollapsedChange: (collapsed: boolean) => void;
}) {
  const tabsRef = useRef<HTMLElement>(null);
  return <aside className="canvas-parameter-deck" hidden={cards.length === 0} data-collapsed={collapsed} aria-label="节点参数工作区">
    <button className="canvas-dock-handle" type="button" hidden={!collapsed} aria-label="展开参数停靠区" title="展开参数停靠区"
      aria-expanded={!collapsed} onClick={() => onCollapsedChange(false)}><PanelRightOpen size={16} /><span>参数</span></button>
    <div className="canvas-parameter-deck-heading" hidden={collapsed}>
    <nav ref={tabsRef} className="canvas-parameter-tabs" aria-label="已打开的节点参数" role="tablist" onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
      const offset = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[event.key];
      if (!offset && event.key !== "Home" && event.key !== "End") return;
      const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
      if (current < 0 || !tabs.length) return;
      event.preventDefault();
      const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + offset + tabs.length) % tabs.length;
      tabs[index]?.focus(); tabs[index]?.click();
    }}>
      <SelectionIndicator containerRef={tabsRef} activeKey={`${activeId}:${cards.length}`} selector='.canvas-parameter-tab:has([aria-selected="true"])' />
      {cards.map(card => <div key={card.id} className="canvas-parameter-tab">
        <button type="button" role="tab" aria-selected={activeId === card.id} tabIndex={activeId === card.id ? 0 : -1} title={card.data.label}
          aria-controls={`canvas-parameters-${card.id}`} onClick={() => onFocus(card.id)}>{card.data.label}</button>
        <button type="button" title={`关闭 ${card.data.label} 参数`} aria-label={`关闭 ${card.data.label} 参数`} onClick={() => onClose(card.id)}><X size={12} /></button>
      </div>)}
    </nav>
      <button type="button" aria-label="收起参数停靠区" title="收起参数停靠区" onClick={() => onCollapsedChange(true)}><PanelRightClose size={16} /></button>
    </div>
    <div className="canvas-parameter-cards" hidden={collapsed}>{cards.map(card => <ParameterCard key={card.id} card={card}
      active={!collapsed && activeId === card.id} hidden={collapsed || activeId !== card.id} onClose={onClose} onFocus={onFocus} register={register} />)}</div>
  </aside>;
});
