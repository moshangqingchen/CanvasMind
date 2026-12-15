import { writeFile } from "node:fs/promises";

// Self-contained because the same code runs through WebContents after a
// renderer recovery, when Playwright's old Page remains marked as crashed.
async function prepareInDocument() {
  const bounded = async (promise, milliseconds, message) => {
    let timer;
    try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds); })]); }
    finally { clearTimeout(timer); }
  };
  const wait = async (predicate, message) => {
    const deadline = Date.now() + 8000;
    while (!predicate()) {
      if (Date.now() >= deadline) throw new Error(message);
      await new Promise(resolve => setTimeout(resolve, 16));
    }
  };
  await bounded(document.fonts.ready, 8000, "Smoke fonts did not settle");
  await wait(() => document.getAnimations().every(animation => ["finished", "idle"].includes(animation.playState) ||
    animation.effect?.getComputedTiming().endTime === Infinity), "Finite smoke animations did not finish");
  const infinite = document.getAnimations().filter(animation => !["finished", "idle"].includes(animation.playState) &&
    animation.effect?.getComputedTiming().endTime === Infinity).map(animation => ({
      name: animation instanceof CSSAnimation ? animation.animationName : animation.id, playState: animation.playState,
    }));
  if (document.getElementById("supercanvas-smoke-still-freeze")) throw new Error("Nested smoke screenshot freeze");
  const style = document.createElement("style"); style.id = "supercanvas-smoke-still-freeze";
  style.textContent = "*,*::before,*::after{animation:none!important;transition:none!important}";
  document.head.append(style);
  try {
    await wait(() => document.getAnimations().every(animation => animation.playState === "finished"),
      "Smoke screenshot contains an active animation after CSS-only freeze");
    await bounded(new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))), 3000, "Smoke screenshot did not receive a painted frame");
    return { finiteAnimationsFinished: true, allDocumentAnimationsFinished: true, temporarilySuppressedInfiniteAnimations: infinite,
      temporaryStillImageFreeze: true, preferencesModified: false, businessAndCanvasAnimationLoopsPaused: false };
  } catch (error) { style.remove(); throw error; }
}
function restoreInDocument() { document.getElementById("supercanvas-smoke-still-freeze")?.remove(); }

async function nativeEvaluate(application, url, operation) {
  return application.evaluate(({ BrowserWindow }, { url, script }) => {
    const window = BrowserWindow.getAllWindows().find(candidate => candidate.webContents.getURL() === url);
    if (!window) throw new Error("Owned smoke WebContents was not found");
    return window.webContents.executeJavaScript(script);
  }, { url, script: `(${operation.toString()})()` });
}

export async function beginSettledSmokeCapture(application, page, url = page?.url()) {
  const evaluate = operation => page ? page.evaluate(operation) : nativeEvaluate(application, url, operation);
  const motion = await evaluate(prepareInDocument);
  return { motion, restore: () => evaluate(restoreInDocument) };
}

export async function settledSmokeScreenshot(page, options) {
  const state = await beginSettledSmokeCapture(null, page);
  try {
    await page.screenshot({ ...options, animations: "allow" });
    if (options.path) await writeFile(`${options.path}.motion.json`, JSON.stringify(state.motion, null, 2), "utf8");
    return state.motion;
  } finally { await state.restore(); }
}
