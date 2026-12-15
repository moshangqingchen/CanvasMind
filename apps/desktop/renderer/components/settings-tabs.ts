import type { KeyboardEvent } from "react";

/** Manual activation keeps exploring categories separate from leaving a draft. */
export function focusSettingsTab(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      event.nativeEvent.isComposing || event.keyCode === 229) return;
  const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const current = tabs.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  let next = current;
  switch (event.key) {
    case "Home": next = 0; break;
    case "End": next = tabs.length - 1; break;
    case "ArrowLeft":
    case "ArrowUp": next = (current + tabs.length - 1) % tabs.length; break;
    case "ArrowRight":
    case "ArrowDown": next = (current + 1) % tabs.length; break;
    default: return;
  }
  event.preventDefault();
  tabs[next]?.focus();
}
