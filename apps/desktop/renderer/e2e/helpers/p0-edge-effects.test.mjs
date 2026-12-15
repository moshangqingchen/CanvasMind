import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "../../node_modules/typescript/lib/typescript.js";

const source = await readFile(new URL("./p0-edge-effects.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const moduleContext = { exports: {} };
runInNewContext(compiled, moduleContext);
const { sampleEdgeEffects } = moduleContext.exports;

test("shared canvas census retains scalar metrics and no animation or DOM objects", async () => {
  const canvas = { getLiuguangMetrics: () => ({ registeredEdges: 40, visibleEdges: 12, drawnComets: 24, drawP95Ms: .8 }) };
  const animations = [{ playState: "running", pending: false }, { playState: "paused", pending: true }];
  const document = { querySelectorAll: selector => selector === "canvas.liuguang-overlay" ? [canvas] : Array(40).fill({}),
    getAnimations: () => animations };
  const page = { evaluate: callback => runInNewContext(`(${callback.toString()})()`, { document }) };
  const result = await sampleEdgeEffects(page);
  const scalars = value => {
    if (value === null || ["string", "boolean", "number"].includes(typeof value)) return;
    assert.equal(typeof value, "object");
    assert.notEqual(value, canvas); assert.ok(!animations.includes(value));
    for (const child of Object.values(value)) scalars(child);
  };
  scalars(result);
  const snapshot = JSON.parse(JSON.stringify(result));
  assert.equal(snapshot.layers, 1); assert.equal(snapshot.feedbackFamily, "liuguang");
  assert.equal(snapshot.metrics[0].drawP95Ms, .8); assert.equal(snapshot.normalPaths, 40);
  assert.deepEqual(snapshot.animations, { count: 2, running: 1, paused: 1, finished: 0, idle: 0, pending: 1 });
});
