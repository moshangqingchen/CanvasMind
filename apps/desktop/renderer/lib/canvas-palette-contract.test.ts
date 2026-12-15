import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../app/theme-tokens.css", import.meta.url), "utf8");
const rules = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({ selector: match[1]!.replace(/\/\*[\s\S]*?\*\//g, "").trim(), declarations: match[2]! }));
const declarations = (selector: string) => rules.find(rule => rule.selector.split(",").some(value => value.trim() === selector))?.declarations ?? "";
const tokens = (selector: string) => Object.fromEntries([...declarations(selector).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
  .map(match => [match[1], match[2]!.trim()]));

describe("canvas palette and detail regression", () => {
  it("bridges legacy canvas roles to scoped Liuguang tokens while leaving shared pages unchanged", () => {
    const canonical = readFileSync(new URL("../ui/canvas-tokens.css", import.meta.url), "utf8");
    const aliases = readFileSync(new URL("../ui/canvas-theme-aliases.css", import.meta.url), "utf8");
    const selectors = [...canonical.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*\}/g)]
      .map(match => match[1]!.trim());
    expect(selectors).toEqual([".canvas-design", ':root[data-theme="light"] .canvas-design']);
    for (const role of ["--bg", "--surface-1", "--text", "--accent", "--gradient-flow"])
      expect(canonical).toContain(`${role}:`);
    expect(aliases).toContain("--surface-canvas:var(--bg)");
    expect(aliases).toContain("--node-surface:var(--surface-1)");
    expect(aliases).toContain("--node-title-ink:var(--text)");
    expect(tokens(':root[data-theme="dark"] .canvas-editor')["--surface-canvas"]).toBeUndefined();
    // Shared home/settings pages retain their palettes; canvas roles opt in.
    expect(tokens(':root[data-theme="dark"]')["--surface-canvas"]).toBe("#0E0F12");
    expect(source).toContain("--surface-canvas:#F3F5F7; --node-surface:#FFFFFF");
    expect(aliases).toContain("--surface-node:var(--surface-1)");
    expect(aliases).toContain("--panel:var(--surface-1)");
  });

  it("keeps compact media and measured bodies painted, clipping text instead of hiding the body", () => {
    const compactRules = rules.filter(rule => rule.selector.includes(".canvas-lod-compact"));
    for (const { selector, declarations: body } of compactRules) {
      if (!/visibility\s*:\s*hidden|display\s*:\s*none/.test(body)) continue;
      expect(selector).not.toMatch(/\.node-body\b|\.node-preview\b|\.generated-result-viewport\b|\bimg\b|\bvideo\b/);
    }
    for (const type of ["prompt-overview", "tiptap-prompt"]) {
      const text = declarations(`.canvas-editor .canvas-lod-compact .node-card .${type}`);
      expect(text).toContain("max-height:1lh");
      expect(text).toContain("min-height:0");
      expect(text).toContain("overflow:hidden");
      expect(text).not.toContain("clip-path");
    }
    expect(source).not.toMatch(/\.react-flow__node(?:\.selected|\.dragging)[^{]*\{[^}]*will-change/);
  });

  it("places transient labels entirely outside the card beside each handle", () => {
    expect(declarations(".canvas-editor .port-label.left")).toContain("transform:translate(-100%,-50%)");
    expect(declarations(".canvas-editor .port-label.right")).toContain("transform:translate(100%,-50%)");
    expect(source).not.toContain(".node-card:focus-within .port-label");
    expect(source).toContain('.node-card[data-connection-active="true"] .port-label');
    expect(source).toContain("background:var(--surface-floating)");
  });
});
