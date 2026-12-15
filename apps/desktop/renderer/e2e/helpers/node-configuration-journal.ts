import type { Page } from "@playwright/test";
import type { PendingNodeConfiguration } from "../../lib/node-configuration-journal";

/** Inspect real durable records, including the legacy-array compatibility path. */
export async function readNodeConfigurationJournal(page: Page, canvasId: string): Promise<PendingNodeConfiguration[]> {
  return page.evaluate(id => {
    const key = "super-canvas:node-configuration-journal:v1";
    const legacy = JSON.parse(localStorage.getItem(key) ?? "[]") as PendingNodeConfiguration[];
    const entries = new Map(legacy.map(entry => [entry.token, entry]));
    for (let index = 0; index < localStorage.length; index++) {
      const candidate = localStorage.key(index);
      if (!candidate?.startsWith(`${key}:entry:`)) continue;
      const entry = JSON.parse(localStorage.getItem(candidate)!) as PendingNodeConfiguration;
      entries.set(entry.token, entry);
    }
    return [...entries.values()].filter(entry => entry.canvasId === id && localStorage.getItem(`${key}:discarded:${entry.token}`) !== "1");
  }, canvasId);
}
