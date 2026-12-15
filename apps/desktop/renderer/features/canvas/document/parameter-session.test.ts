import { describe, expect, it } from "vitest";
import { ownsParameterPortal, parameterFocus, sameParameterFocus } from "./parameter-session";

// Only the ownership predicate is tested here; native focus ordering is covered
// by the existing offline Playwright canvas fixture, without a new DOM package.
function target(options: { field?: Element; ownerId?: string; portalId?: string; control?: boolean } = {}): Element {
  const owner = { getAttribute: () => options.ownerId ?? "a" } as unknown as HTMLElement;
  const portal = { getAttribute: () => options.portalId } as unknown as HTMLElement;
  return {
    closest: (selector: string) => selector === ".parameter-field" ? options.field ?? null
      : selector === ".node-config-popover[data-config-node-id]" ? options.portalId ? null : owner
        : selector === "[data-node-config-owner-id]" ? options.portalId ? portal : null
          : options.control ? {} : null,
    ownerDocument: { querySelectorAll: () => [owner] },
  } as unknown as Element;
}
describe("parameter focus boundaries", () => {
  it("does not start sessions for run, close, model-search or detail buttons", () => {
    const field = {} as Element;
    expect(parameterFocus(target({ control: true }))).toBeNull();
    expect(parameterFocus(target({ field }))).toBeNull();
    const input = target({ field, control: true }), choice = target({ field, control: true });
    expect(parameterFocus(input)?.nodeId).toBe("a");
    expect(sameParameterFocus(parameterFocus(input), parameterFocus(choice))).toBe(true);
  });
  it("recognizes only this node's owned portal without treating portal search as a new parameter", () => {
    const focus = parameterFocus(target({ field: {} as Element, control: true }));
    expect(ownsParameterPortal(focus, target({ portalId: "a" }))).toBe(true);
    expect(ownsParameterPortal(focus, target({ ownerId: "b", portalId: "b" }))).toBe(false);
    expect(parameterFocus(target({ portalId: "a", control: true }))).toBeNull();
  });
});
