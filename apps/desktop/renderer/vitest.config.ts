import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Each of these suites loads the full canvas module graph in a beforeAll hook.
const canvasImportSuites = [
  "lib/canvas-native-drop.test.ts", "lib/canvas-save-reliability.test.ts", "lib/image-request-parameters.test.ts",
  "lib/model-parameters.test.ts", "lib/new-image-generation-default.test.ts",
];

export default defineConfig({
  resolve: {
    // Tests run on the server; keep Next's client-boundary marker inert here.
    alias: { "server-only": fileURLToPath(new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url)) },
  },
  test: {
    // Finish parallel units before measuring layout and disk latency; keep every assertion
    // and collect the complete scale suite in the normal pnpm test command.
    projects: [
      { extends: true, test: { name: "unit", sequence: { groupOrder: 0 },
        include: ["app/api/**/*.test.ts", "lib/**/*.test.ts", "features/**/*.test.{ts,tsx}", "ui/**/*.test.{ts,tsx}", "proxy.test.ts"],
        exclude: ["lib/canvas-layout.test.ts", "lib/catalog-pipeline-scale.test.ts", ...canvasImportSuites] } },
      // These cases import the canvas module graph during beforeAll. Bound that
      // cold import separately without weakening normal test/body deadlines.
      { extends: true, test: { name: "canvas-cold-import-serial", sequence: { groupOrder: 1 },
        include: canvasImportSuites, hookTimeout: 30_000,
        fileParallelism: false, maxWorkers: 1 } },
      { extends: true, test: { name: "layout-performance-serial", sequence: { groupOrder: 2 },
        include: ["lib/canvas-layout.test.ts"], fileParallelism: false, maxWorkers: 1 } },
      { extends: true, test: { name: "catalog-save-serial", sequence: { groupOrder: 3 },
        include: ["lib/catalog-pipeline-scale.test.ts"], fileParallelism: false, maxWorkers: 1 } },
    ],
  },
});
