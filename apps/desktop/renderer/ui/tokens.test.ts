import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sharedSource = readFileSync(new URL("../app/theme-tokens.css", import.meta.url), "utf8");
const tokensSource = readFileSync(new URL("./canvas-tokens.css", import.meta.url), "utf8");
const aliasesSource = readFileSync(new URL("./canvas-theme-aliases.css", import.meta.url), "utf8");
const entrySource = readFileSync(new URL("./canvas-theme.css", import.meta.url), "utf8");
const controlsSource = readFileSync(new URL("./controls.module.css", import.meta.url), "utf8");
type Color = { channels: [number, number, number]; alpha: number };

function rules(source: string) {
  return [...source.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .map(match => ({ selector: match[1]!.trim(), declarations: Object.fromEntries(
      [...match[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu)].map(item => [item[1]!, item[2]!.trim()])) }));
}

function theme(name: "light" | "dark") {
  const definitions: Record<string, string> = {};
  for (const { selector, declarations } of rules(sharedSource)) {
    if (selector !== ":root" && selector !== ':root[data-theme="' + name + '"]') continue;
    for (const [key, value] of Object.entries(declarations)) {
      if (key.startsWith("--studio-") || key.startsWith("--radius-")) definitions[key] = value;
    }
  }
  for (const rule of [...rules(tokensSource), ...rules(aliasesSource)])
    if (rule.selector === ".canvas-design" || rule.selector === `:root[data-theme="${name}"] .canvas-design`)
      Object.assign(definitions, rule.declarations);
  const color = (role: string, ancestors: string[] = []): Color => {
    if (ancestors.includes(role)) throw new Error(`Cyclic token: ${[...ancestors, role].join(" -> ")}`);
    const source = definitions[role];
    const pair = source?.match(/^light-dark\((#[\da-f]{6,8}),\s*(#[\da-f]{6,8})\)$/iu);
    const value = pair ? pair[name === "light" ? 1 : 2] : source;
    if (!value) throw new Error(`Undefined ${name} token: ${role}`);
    const alias = /^var\((--[\w-]+)\)$/u.exec(value);
    if (alias) return color(alias[1]!, [...ancestors, role]);
    const mixed = /^color-mix\(in srgb,\s*var\((--[\w-]+)\)\s+([\d.]+)%,\s*transparent\)$/u.exec(value);
    if (mixed) {
      const original = color(mixed[1]!, [...ancestors, role]);
      return { channels: original.channels, alpha: original.alpha * Number(mixed[2]) / 100 };
    }
    const opaqueMix = /^color-mix\(in srgb,\s*var\((--[\w-]+)\)\s+([\d.]+)%,\s*var\((--[\w-]+)\)\)$/u.exec(value);
    if (opaqueMix) {
      const original = color(opaqueMix[1]!, [...ancestors, role]);
      return over({ channels: original.channels, alpha: original.alpha * Number(opaqueMix[2]) / 100 },
        color(opaqueMix[3]!, [...ancestors, role]));
    }
    if (/^#[\da-f]{6}(?:[\da-f]{2})?$/iu.test(value)) return {
      channels: [1, 3, 5].map(offset => Number.parseInt(value.slice(offset, offset + 2), 16)) as Color["channels"],
      alpha: value.length === 9 ? Number.parseInt(value.slice(7),16)/255 : 1,
    };
    const rgba = /^rgba\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)\)$/u.exec(value);
    if (rgba) return { channels: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: Number(rgba[4]) };
    throw new Error(`Unsupported color expression ${role}: ${value}`);
  };
  return { definitions, color };
}

function over(foreground: Color, background: Color): Color {
  const alpha = foreground.alpha + background.alpha * (1 - foreground.alpha);
  return { alpha, channels: foreground.channels.map((channel, index) =>
    (channel * foreground.alpha + background.channels[index]! * background.alpha * (1 - foreground.alpha)) / alpha) as Color["channels"] };
}

function luminance(color: Color) {
  const linear = color.channels.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return linear[0]! * .2126 + linear[1]! * .7152 + linear[2]! * .0722;
}

function contrast(foreground: Color, background: Color) {
  const first = luminance(over(foreground, background)), second = luminance(background);
  return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
}

const surfaces = ["--bg", "--surface-1", "--surface-2", "--surface-3"];
const statuses = ["--success", "--warning", "--danger", "--info"];

describe("canvas Liuguang roles", () => {
  it("suspends only floating surface properties during gestures without invalidating inherited canvas tokens", () => {
    const gesture = [...entrySource.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
      .map(match => ({ selector: match[1]!.trim(), body: match[2]! }))
      .filter(rule => rule.selector.includes("data-liuguang-gesture"));
    expect(gesture).toHaveLength(1);
    const { selector, body } = gesture[0]!;
    expect(selector).not.toContain(":has(");
    const [scope, targets] = selector.split(/\s+:is\(/u);
    expect(scope).toBe('.canvas-design.canvas-shell-layout[data-liuguang-gesture="true"]');
    expect(targets!.replace(/\)\s*$/u, "").split(",").map(target => target.trim()).sort()).toEqual([
      '[data-canvas-island="project"]', '[data-canvas-island="actions"]',
      ".editor-rail", ".canvas-toolbar", ".react-flow__controls", ".canvas-parameter-deck",
    ].sort());
    expect(body).not.toMatch(/--[\w-]+\s*:/u);
    const properties = Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/gu)]
      .map(match => [match[1]!, match[2]!.trim()]));
    expect(properties).toEqual({ "backdrop-filter": "none", background: "var(--surface-1)" });
    expect(entrySource).not.toMatch(/--(?:floating-filter|surface-glass)\s*:/u);
    // All floating owners must use the shared filter, including siblings of
    // ReactFlow. Their idle appearance remains separate from the local override.
    for (const file of ["canvas-chrome.module.css", "canvas-shell.css", "canvas-parameter-deck.css"]) {
      const source = readFileSync(new URL(`../features/canvas/shell/${file}`, import.meta.url), "utf8");
      const filters = [...source.matchAll(/backdrop-filter\s*:\s*([^;]+);/gu)].map(match => match[1]!.trim());
      expect(filters.length, `missing floating consumer in ${file}`).toBeGreaterThan(0);
      expect(filters.every(filter => filter === "var(--floating-filter)"), file).toBe(true);
    }
    for (const name of ["dark", "light"] as const) {
      const { definitions, color } = theme(name);
      expect(definitions["--floating-filter"]).toContain("blur(");
      expect(color("--surface-glass").alpha).toBeLessThan(1);
      expect(color("--surface-1").alpha).toBe(1);
      for (const text of ["--text", "--text-2", "--text-3"])
        expect(contrast(color(text), color("--surface-1")), `${name}: static island ${text}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps compact and gesture shadows static regardless of CSS chunk order, without flattening normal nodes", () => {
    const nodeSource = readFileSync(new URL("../features/canvas/nodes/nodes.css", import.meta.url), "utf8");
    const shadows = (source: string) => [...source.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
      .flatMap(rule => {
        const shadow = /(?:^|;)\s*box-shadow\s*:\s*([^;]+);/u.exec(rule[2]!);
        return shadow ? [{ selector: rule[1]!.trim(), value: shadow[1]!.trim(), body: rule[2]! }] : [];
      });
    // A parallel positive shadow owner caused the real LOD/selection regression.
    expect(shadows(entrySource).every(rule => /^none\b/u.test(rule.value))).toBe(true);
    expect(shadows(nodeSource).some(rule => rule.value.includes("var(--shadow-node)") && !/is-interacting|canvas-lod-compact/u.test(rule.selector))).toBe(true);
    for (const state of ["canvas-lod-compact", "is-interacting"]) {
      const terminals = shadows(entrySource).filter(rule => rule.selector.includes(`.${state}`));
      expect(terminals.length, `missing ${state} paint policy`).toBeGreaterThan(0);
      for (const rule of terminals) {
        expect(rule.value).toBe("none !important");
        expect(rule.body).toMatch(/transition\s*:\s*none\s*!important/u);
        for (const selector of rule.selector.split(",")) expect(selector.trim()).toMatch(/^\.canvas-design\.canvas-editor \.(?:canvas-lod-compact|is-interacting) /u);
      }
    }
  });

  it.each(["dark", "light"] as const)("keeps every %s body role at 4.5:1 on every base surface", name => {
    const { color } = theme(name);
    for (const text of ["--text", "--text-2", "--text-3"])
      for (const surface of surfaces)
        expect(contrast(color(text), color(surface)), `${name}: ${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["dark", "light"] as const)("keeps %s icons, ports, focus and interactive borders at 3:1", name => {
    const { color } = theme(name);
    // Floating-panel/node dividers are decorative. Only control boundaries
    // carry the interactive 3:1 requirement from the approved Liuguang brief.
    for (const role of [...statuses, "--accent", "--focus", "--control-border",
      "--port-text", "--port-image", "--port-video", "--port-audio"])
      for (const surface of surfaces)
        expect(contrast(color(role), color(surface)), `${name}: ${role} on ${surface}`).toBeGreaterThanOrEqual(3);
  });

  it.each(["dark", "light"] as const)("keeps %s primary-button text readable in normal and hover states", name => {
    const { color } = theme(name);
    for (const fill of ["--accent", "--accent-hover"])
      expect(contrast(color("--on-accent"), color(fill)), `${name}: on-accent on ${fill}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["dark", "light"] as const)("keeps %s action-gradient text readable across its entire ramp", name => {
    const { color } = theme(name);
    const start = color("--action-start"), end = color("--action-end");
    for (let sample = 0; sample <= 20; sample++) {
      const background: Color = { alpha: 1, channels: start.channels.map((channel, i) =>
        channel + (end.channels[i]! - channel) * sample / 20) as Color["channels"] };
      expect(contrast(color("--on-accent"), background), `${name}: gradient ${sample}/20`).toBeGreaterThanOrEqual(4.5);
    }
    for (const surface of surfaces) for (const text of ["--text", "--text-2", "--text-3"])
      expect(contrast(color(text), over(color("--surface-glass"), color(surface))), `${name}: glass ${text}`).toBeGreaterThanOrEqual(4.5);
    for (const text of ["--isle-text", "--isle-muted"])
      expect(contrast(color(text), color("--isle-bg")), `${name}: island ${text}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["dark", "light"] as const)("checks %s banner compositing instead of treating a translucent wash as an opaque hex", name => {
    const { color } = theme(name);
    for (const status of statuses) for (const surface of surfaces) {
      const background = over(color(`${status}-subtle`), color(surface));
      for (const text of ["--text", "--text-2"])
        expect(contrast(color(text), background), `${name}: ${text} on ${status}-subtle / ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color(status), background), `${name}: ${status} icon on own wash / ${surface}`).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(["dark", "light"] as const)("resolves %s legacy aliases toward the canonical roles without cycles", name => {
    const { color, definitions } = theme(name);
    const expected = { "--surface-canvas": "--bg", "--node-surface": "--surface-1", "--panel-2": "--surface-2",
      "--panel-3": "--surface-3", "--line": "--border", "--line-strong": "--border-strong",
      "--body": "--text-2", "--text-secondary": "--text-2", "--text-tertiary": "--text-3",
      "--primary-fill": "--accent", "--focus-ring": "--focus", "--checker-base": "--surface-2", "--checker-tile": "--surface-3" };
    for (const [alias, canonical] of Object.entries(expected)) expect(color(alias)).toEqual(color(canonical));
    expect(definitions["--island-filter"]).toBe("var(--floating-filter)");
    expect(definitions["--shadow-e1"]).toBe("var(--shadow-node)");
  });

  it.each(["dark", "light"] as const)("keeps %s pre-S5 result status words readable on their opaque badge surfaces", name => {
    const { color } = theme(name);
    for (const state of ["running", "success", "fail", "warn"]) {
      const background = color(`--result-status-${state}-surface`);
      expect(background.alpha).toBe(1);
      expect(contrast(color("--text-2"), background), `${name}: result ${state} text`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color(`--status-${state}`), background), `${name}: result ${state} icon`).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps theme declarations local and colors in one value source", () => {
    for (const rule of [...rules(tokensSource), ...rules(aliasesSource)]) {
      expect(rule.selector).toMatch(/^(?:\.canvas-design|:root\[data-theme="light"\] \.canvas-design)$/u);
      expect(rule.selector).not.toMatch(/neural|settings|home/u);
    }
    for (const source of [aliasesSource, entrySource, controlsSource]) expect(source).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(/iu);
    // Only the scoped action/flow roles own gradients; no ambient background blobs.
    expect(tokensSource).not.toContain("radial-gradient(");
    expect(readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8")).not.toMatch(/ui\/canvas-(?:theme|tokens)/u);
  });

  it("keeps the agreed size, radius and critical-panel timing scales", () => {
    const { definitions } = theme("dark");
    expect(["--radius-control", "--radius-card", "--radius-panel"].map(key => definitions[key])).toEqual(["14px", "18px", "24px"]);
    expect(["--font-xs", "--font-body", "--font-md", "--font-title", "--font-display"].map(key => definitions[key]))
      .toEqual(["12px", "13px", "14px", "16px", "20px"]);
    expect(definitions["--motion-panel"]).toBe("120ms");
    expect(entrySource).toContain("prefers-reduced-motion:reduce");
  });
});
