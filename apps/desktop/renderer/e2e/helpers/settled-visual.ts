import { expect, type Page, type TestInfo } from "@playwright/test";

/** Wait for finite UI transitions, keeping real indeterminate/ambient effects live. */
async function waitForFiniteAnimations(page: Page) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(animation =>
    !["finished", "idle"].includes(animation.playState) && animation.effect?.getComputedTiming().endTime !== Infinity,
  ).length), { timeout: 8000, message: "Finite UI transitions must finish before an atlas screenshot" }).toBe(0);
  return page.evaluate(() => ({
    finiteAnimationsFinished: true,
    temporarilySuppressedInfiniteAnimations: document.getAnimations().filter(animation =>
      !["finished", "idle"].includes(animation.playState) && animation.effect?.getComputedTiming().endTime === Infinity,
    ).map(animation => ({ name: animation instanceof CSSAnimation ? animation.animationName : animation.id,
      playState: animation.playState })),
    businessAndCanvasAnimationLoopsPaused: false,
  }));
}

/** Still images only. First-paint assertions run before this; recordings never use it. */
export async function settledScreenshot(page: Page, options: Parameters<Page["screenshot"]>[0], info?: TestInfo, name = "screenshot") {
  await page.evaluate(() => document.fonts.ready);
  const motion = await waitForFiniteAnimations(page);
  const freeze = await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important}" });
  try {
    await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState === "finished"),
      undefined, { timeout: 3000 });
    await info?.attach(`${name}-motion`, { body: JSON.stringify({ ...motion, allDocumentAnimationsFinished: true,
      temporaryStillImageFreeze: true, preferencesModified: false }), contentType: "application/json" });
    return await page.screenshot({ ...options, animations: "allow" });
  } finally { await freeze.evaluate(element => element.parentNode?.removeChild(element)); }
}
