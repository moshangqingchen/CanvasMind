import base from "./playwright.neural.config";
const config = { ...base, testMatch: "canvas-s6-interaction.spec.ts", workers: 1, timeout: 900_000,
  use: { ...base.use, viewport: { width: 1600, height: 1000 }, trace: "off" as const, video: "off" as const } };
export default config;
