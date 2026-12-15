import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Position, type EdgeProps } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { StudioEdge } from "../components/studio-edge";

function markup(extra: Partial<EdgeProps> = {}) {
  const props: EdgeProps = {
    id: "a-b", source: "a", target: "b", sourceX: 100, sourceY: 200, targetX: 700, targetY: 380,
    sourcePosition: Position.Right, targetPosition: Position.Left, ...extra,
  };
  return renderToStaticMarkup(React.createElement("svg", null, React.createElement(StudioEdge, props)));
}

describe("studio connection light", () => {
  it.each(["text", "image", "video", "audio", "asset", "result"])("keeps idle %s connections neutral and free of animated children", kind => {
    const html = markup({ data: { studio: { kind, targetKind: "video", running: true } } });
    expect(html).toContain("var(--edge-idle, #62656d)");
    expect(html).not.toMatch(/studio-edge-(?:motion|light|beam|dash)|<linearGradient|<ellipse|<circle/u);
    expect(html).not.toContain("--edge-port");
  });

  it("retains transfer state on the static hit surface without per-edge animated DOM", () => {
    const html = markup({ data: { studio: { kind: "image", running: true, transferring: true } } });
    expect(html).toContain("is-running is-flowing");
    expect(html).toContain("var(--edge-idle, #62656d)");
    expect(html).not.toContain("<linearGradient");
    expect(markup({ data: { studio: { transferring: true, failed: true } } })).not.toContain("studio-edge-motion");
    expect(markup({ data: { studio: { transferring: true, preview: true } } })).not.toContain("studio-edge-motion");
  });

  it.each([
    ["horizontal", 700, 200, Position.Right, Position.Left],
    ["vertical", 100, 800, Position.Bottom, Position.Top],
    ["backward", -300, -100, Position.Right, Position.Left],
  ] as const)("keeps the source-to-target gradient defined for %s connections", (_, targetX, targetY, sourcePosition, targetPosition) => {
    const html = markup({ selected: true, targetX, targetY, sourcePosition, targetPosition });
    expect(html).toContain(`gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${targetX - 100}" y2="${targetY - 200}"`);
    expect(html).toContain('stop-color="var(--edge-focus-start, #1684dd)"');
    expect(html).toContain('stop-color="var(--edge-focus-end, #55dff3)"');
    expect(html).toContain('class="react-flow__edge-interaction"');
    expect(html).not.toContain("offset-path");
  });

  it("keeps selection geometry and accessible hit width with no per-edge light layer", () => {
    const html = markup({ data: { studio: { related: true, kind: "image" } } });
    expect(html).toContain("is-focused");
    expect(html).toContain('stroke-width="24"');
    expect(html).toContain("var(--liuguang-edge-paint, var(--edge-paint))");
    expect(html).not.toMatch(/<(?:filter|mask)\b|stroke-dasharray|studio-edge-dash/u);
    expect(html).not.toMatch(/<ellipse|<circle|studio-edge-motion/u);
  });

  it.each([{ failed: true }, { preview: true }])("keeps selected %j connections free of moving light", state => {
    expect(markup({ selected: true, data: { studio: { related: true, ...state } } })).not.toContain("studio-edge-motion");
  });
});
