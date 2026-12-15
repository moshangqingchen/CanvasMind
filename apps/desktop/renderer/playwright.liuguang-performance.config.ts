import base from "./playwright.neural.config";

/** The existing isolated production server and loopback guard, without traces. */
const config = {
  ...base,
  testMatch: "canvas-liuguang-performance.spec.ts",
  timeout: 180_000,
  use: { ...base.use, viewport: { width: 1600, height: 1000 }, trace: "off" as const, video: "off" as const },
};
export default config;
