import { nodeConfigOwnerElement } from "../../../lib/node-config-interaction";

export interface ParameterFocus { nodeId: string; field: Element }
export const CANCEL_PARAMETER_EDIT = "supercanvas:cancel-parameter-edit";
/** Window-level Escape owners ask the editor before dismissing its containing card. */
export function requestParameterEditCancellation(target: Element | null): boolean {
  if (!target) return false;
  return !target.dispatchEvent(new CustomEvent(CANCEL_PARAMETER_EDIT, { bubbles: true, cancelable: true }));
}
/** Search, close, run, source-details and model-menu buttons are not parameter edit sessions. */
export function parameterFocus(target: Element | null): ParameterFocus | null {
  const field = target?.closest(".parameter-field");
  const owner = nodeConfigOwnerElement(target);
  const nodeId = owner?.getAttribute("data-config-node-id");
  return field && nodeId && target?.closest("input,textarea,select,button,[role=slider],[contenteditable=true]")
    ? { nodeId, field } : null;
}
export function sameParameterFocus(left: ParameterFocus | null, right: ParameterFocus | null): boolean {
  return Boolean(left && right && left.nodeId === right.nodeId && left.field === right.field);
}
export function ownsParameterPortal(focus: ParameterFocus | null, target: Element | null): boolean {
  return Boolean(focus && target?.closest("[data-node-config-owner-id]") &&
    nodeConfigOwnerElement(target)?.getAttribute("data-config-node-id") === focus.nodeId);
}
