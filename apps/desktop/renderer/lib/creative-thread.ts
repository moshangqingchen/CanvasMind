import type { CreativeDraft } from "../components/creative-composer";
import type { AssetView, RunSnapshot } from "../components/types";

export interface CreativeTurn {
  snapshot: RunSnapshot;
  draft: CreativeDraft;
  outputs: AssetView[];
  missingReferenceCount?: number;
}

export interface CreativeThreadSummary {
  id: string;
  title: string;
  updatedAt: string;
  revision: number;
  coverAssetId?: string;
}

export interface CreativeThread {
  id: string;
  title: string;
  revision: number;
  turns: CreativeTurn[];
  /** Exclusive cursor of the oldest visible turn, omitted on the first historical page. */
  before?: string;
  hasEarlierAttention?: boolean;
}

export interface StudioTemplate {
  threadId: string;
  runId: string;
  createdAt: string;
  mode: CreativeDraft["mode"];
}
