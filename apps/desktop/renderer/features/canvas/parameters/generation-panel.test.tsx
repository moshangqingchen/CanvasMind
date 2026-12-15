import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GenerationPanel } from "./generation-panel";
import { NodeParameterFooter } from "../../../components/node-parameter-footer";
import { createGenerationNodeRunAction } from "../../../lib/generation-node-actions";
beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());
it("reserves no idle content and announces task changes without a character", () => {
  const panel = (feedback: React.ComponentProps<typeof GenerationPanel>["feedback"]) =>
    renderToStaticMarkup(<GenerationPanel docked identity="model" routes={null} footer="footer"
      feedback={feedback} onClose={vi.fn()}>fields</GenerationPanel>);
  expect(panel(undefined)).not.toContain("node-config-feedback");
  expect(panel(null)).toContain('class="node-config-feedback"></div>');
  const active = panel({ phase: "running", message: "任务已排队，等待开始" });
  expect(active).toContain('role="status"');
  expect(active).toContain('data-phase="running"');
  expect(active).toContain("任务已排队，等待开始");
  expect(active).not.toMatch(/<svg|<canvas|data-character/u);
});
it("uses the deck's only title and links the disabled run to its one existing operation fact", () => {
  const fact = "接入参考图后需要图片编辑；当前目录只声明图片生成。";
  const action = createGenerationNodeRunAction({ connectionAvailable: true, maskProblem: null,
    operationProblem: fact, running: false, nodeType: "image-generation" });
  const footer = createElement(NodeParameterFooter, { label: "图片", summary: "4K · 3 张", runAction: action,
    beforeRun: vi.fn(), reasonId: "footer-reason", noticeId: "operation-notice" });
  const html = renderToStaticMarkup(<GenerationPanel docked identity="full-model-id" routes="exact-route"
    notice={<div id="operation-notice">{fact}</div>} footer={footer} onClose={vi.fn()}>fields</GenerationPanel>);
  expect(html).not.toContain("node-config-header");
  expect(html).not.toContain('id="footer-reason"');
  expect(html).toContain('aria-describedby="operation-notice"');
  expect(html.match(/>接入参考图后需要图片编辑；当前目录只声明图片生成。</gu)).toHaveLength(1);
});
it("keeps the standalone close control and an otherwise undisplayed disabled reason", () => {
  const action = createGenerationNodeRunAction({ connectionAvailable: false, maskProblem: null, running: false, nodeType: "image-generation" });
  const footer = createElement(NodeParameterFooter, { label: "图片", summary: "", runAction: action, beforeRun: vi.fn(), reasonId: "reason" });
  const html = renderToStaticMarkup(<GenerationPanel identity="full-model-id" routes={null} footer={footer} onClose={vi.fn()}>fields</GenerationPanel>);
  expect(html).toContain('aria-label="关闭模型与参数面板"');
  expect(html).toContain('id="reason"');
  expect(html).toContain("当前 API 连接不可用");
});
it("shows indeterminate generation on the primary button and keeps independent submission secondary", () => {
  const onRun = vi.fn();
  const action = createGenerationNodeRunAction({ connectionAvailable: true, maskProblem: null, running: true, nodeType: "image-generation", onRun });
  const html = renderToStaticMarkup(createElement(NodeParameterFooter, { label: "图片", summary: "", runAction: action,
    beforeRun: vi.fn(), reasonId: "reason", imageLayout: true, running: true }));
  expect(html).toContain('data-layout="image"');
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain("生成中");
  expect(html).toMatch(/class="node-config-run"[^>]*disabled=""/u);
  expect(html).toMatch(/class="node-config-run-secondary"[^>]*aria-label="为 图片 另建独立任务"/u);
  expect(html).not.toMatch(/class="node-config-run-secondary"[^>]*disabled=/u);
  expect(html).not.toContain("aria-valuenow");
  action.run();
  expect(onRun).toHaveBeenCalledOnce();
});
it.each([[false, "运行"], [true, "再生成一张"]] as const)("uses archived result fact %s for the completed image primary label", (hasResult, expected) => {
  const action = createGenerationNodeRunAction({ connectionAvailable: true, maskProblem: null, running: false, nodeType: "image-generation" });
  const html = renderToStaticMarkup(createElement(NodeParameterFooter, { label: "图片", summary: "", runAction: action,
    beforeRun: vi.fn(), reasonId: "reason", imageLayout: true, hasResult }));
  expect(html).toContain(`<span>${expected}</span>`);
  expect(html).not.toContain("node-config-run-secondary");
  expect(html).not.toContain("disabled=");
});
