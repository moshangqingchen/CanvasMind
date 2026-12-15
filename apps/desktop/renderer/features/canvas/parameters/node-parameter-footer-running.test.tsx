import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NodeParameterFooter } from "../../../components/node-parameter-footer";
import { createGenerationNodeRunAction } from "../../../lib/generation-node-actions";

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

it.each(["image-generation", "video-generation"] as const)("%s shows a busy indicator only on the running primary action", nodeType => {
  const onRun = vi.fn();
  const action = createGenerationNodeRunAction({ connectionAvailable: true, maskProblem: null, running: true, nodeType, onRun });
  const html = renderToStaticMarkup(<NodeParameterFooter label="测试节点" summary="" runAction={action}
    beforeRun={vi.fn()} reasonId="reason" imageLayout={nodeType === "image-generation"} running hasResult />);
  expect(html).toContain('aria-busy="true"');
  expect(html).toMatch(/class="node-config-run"[^>]*disabled=""/u);
  expect(html).toContain("lucide-loader-circle");
  expect(html).not.toContain("lucide-play");
  expect(html).toContain(">生成中</span>");
  expect(html).not.toContain("再生成");
  expect(html).toMatch(/class="node-config-run-secondary"[^>]*aria-label="为 测试节点 另建独立任务"/u);
  expect(html).not.toMatch(/class="node-config-run-secondary"[^>]*disabled=/u);
  action.run();
  expect(onRun).toHaveBeenCalledOnce();
});

it("keeps the ordinary play action when no task is running", () => {
  const action = createGenerationNodeRunAction({ connectionAvailable: true, maskProblem: null, running: false, nodeType: "image-generation" });
  const html = renderToStaticMarkup(<NodeParameterFooter label="图片" summary="" runAction={action}
    beforeRun={vi.fn()} reasonId="reason" imageLayout />);
  expect(html).toContain("lucide-play");
  expect(html).not.toContain("lucide-loader-circle");
  expect(html).not.toContain("aria-busy");
  expect(html).not.toContain("disabled=");
});
