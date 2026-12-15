import { afterEach, describe, expect, it, vi } from "vitest";
import { startChangedTextAnimation } from "./changed-text-motion";

function fixture() {
  const browser = new EventTarget();
  const page = Object.assign(new EventTarget(), { hidden: false, hasFocus: vi.fn(() => true) });
  const preference = Object.assign(new EventTarget(), { matches: false });
  const animation = Object.assign(new EventTarget(), { cancel: vi.fn() });
  const target = { getClientRects: vi.fn(() => [{}]), closest: vi.fn(() => null), animate: vi.fn(() => animation) };
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", Object.assign(browser, { matchMedia: vi.fn(() => preference) }));
  return { browser, page, preference, animation, target, start: () => startChangedTextAnimation(target as unknown as HTMLElement) };
}
afterEach(() => vi.unstubAllGlobals());

describe("changed text animation lifecycle", () => {
  it.each(["hidden", "blurred", "reduced", "collapsed", "disabled"])("does not animate a %s change", state => {
    const f = fixture();
    if (state === "hidden") f.page.hidden = true;
    if (state === "blurred") f.page.hasFocus.mockReturnValue(false);
    if (state === "reduced") f.preference.matches = true;
    if (state === "collapsed") f.target.getClientRects.mockReturnValue([]);
    if (state === "disabled") f.target.closest.mockReturnValue({} as never);
    expect(f.start()).toBeUndefined();
    expect(f.target.animate).not.toHaveBeenCalled();
  });
  it.each(["blur", "visibility", "reduced"])("cancels active motion on %s without replay on return", state => {
    const f = fixture(); f.start();
    if (state === "blur") f.browser.dispatchEvent(new Event("blur"));
    if (state === "visibility") { f.page.hidden = true; f.page.dispatchEvent(new Event("visibilitychange")); }
    if (state === "reduced") { f.preference.matches = true; f.preference.dispatchEvent(new Event("change")); }
    expect(f.animation.cancel).toHaveBeenCalledOnce();
    f.page.hidden = false; f.preference.matches = false;
    f.page.dispatchEvent(new Event("visibilitychange")); f.browser.dispatchEvent(new Event("focus"));
    f.preference.dispatchEvent(new Event("change")); f.browser.dispatchEvent(new Event("blur"));
    expect(f.animation.cancel).toHaveBeenCalledOnce();
    expect(f.target.animate).toHaveBeenCalledOnce();
  });
  it("releases foreground listeners when motion finishes naturally", () => {
    const f = fixture(); f.start();
    f.animation.dispatchEvent(new Event("finish"));
    f.browser.dispatchEvent(new Event("blur"));
    f.page.hidden = true; f.page.dispatchEvent(new Event("visibilitychange"));
    expect(f.animation.cancel).not.toHaveBeenCalled();
  });
  it("cancels and releases listeners when the component replaces text or unmounts", () => {
    const f = fixture(); const cleanup = f.start(); cleanup?.();
    f.browser.dispatchEvent(new Event("blur")); f.preference.matches = true;
    f.preference.dispatchEvent(new Event("change"));
    expect(f.animation.cancel).toHaveBeenCalledOnce();
  });
  it("stops an active transition when the canvas motion switch is turned off", () => {
    const f = fixture();
    let changed!: () => void;
    let disabled = false;
    const shell = { classList: { contains: () => disabled } };
    const disconnect = vi.fn(), observe = vi.fn();
    vi.stubGlobal("MutationObserver", class {
      constructor(callback: () => void) { changed = callback; }
      observe = observe;
      disconnect = disconnect;
    });
    f.target.closest.mockImplementation((...args: unknown[]) => args[0] === ".canvas-shell-layout" ? shell as never : null);
    f.start();
    expect(observe).toHaveBeenCalledWith(shell, { attributes: true, attributeFilter: ["class"] });
    disabled = true; changed();
    expect(f.animation.cancel).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(f.target.animate).toHaveBeenCalledOnce();
  });
});
