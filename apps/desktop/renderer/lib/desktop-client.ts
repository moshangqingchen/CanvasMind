import type { AppUpdateView } from "./client-api";
import type { DesktopExitProgress } from "../../src/exit-policy.mjs";
export type { DesktopExitProgress } from "../../src/exit-policy.mjs";

export interface ReferenceChannelView { enabled: boolean; baseUrl: string; tokenConfigured: boolean; phase: string; message: string; port: number }
export interface DesktopAssetDownloadReceipt {
  id: string;
  filename: string;
  state: "unconfirmed" | "progressing" | "completed" | "cancelled" | "interrupted";
  receivedBytes: number;
}
export interface DesktopBridgeApi {
  registerAssetDownload?(request: { id: string; url: string }): Promise<void>;
  onAssetDownload?(callback: (receipt: DesktopAssetDownloadReceipt) => void): () => void;
  revealAssetDownload?(id: string): Promise<void>;
  setThemeSource?(source: "system" | "light" | "dark"): Promise<void>;
  getReferenceChannel(): Promise<ReferenceChannelView>;
  saveReferenceChannel(settings: { enabled: boolean; baseUrl: string; tunnelToken?: string }): Promise<ReferenceChannelView>;
  onReferenceChannel(callback: (state: ReferenceChannelView) => void): () => void;
  getUpdate(): Promise<AppUpdateView>;
  update(action: "check" | "download" | "apply" | "defer"): Promise<void>;
  onPrepareExit(callback: (id: string) => void): () => void;
  completePrepareExit(id: string, error?: string): void;
  onOpenUpdate(callback: () => void): () => void;
  onUpdate(callback: (status: AppUpdateView) => void): () => void;
  onDraining(callback: (draining: boolean) => void): () => void;
  onExitProgress?(callback: (progress: DesktopExitProgress) => void): () => void;
  cancelExit(): Promise<void>;
}
declare global { interface Window { superCanvasDesktop?: DesktopBridgeApi } }

const saveHandlers = new Set<() => Promise<void>>();
export function registerDesktopSave(handler: () => Promise<void>): () => void {
  saveHandlers.add(handler);
  return () => { saveHandlers.delete(handler); };
}
export async function saveBeforeDesktopExit(): Promise<void> {
  // Saving may render a panel and replace its registered handler. A live Set
  // iterator would visit those replacements repeatedly during this same exit.
  for (const save of [...saveHandlers]) await save();
}
