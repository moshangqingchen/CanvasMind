import { describe, expect, it } from "vitest";
import { catalogDetailReviewModelIds } from "./catalog-detail-scope";
import type { CatalogReadObservation } from "./catalog-read-contracts";

const context = { runId: "run", observationCycleId: "cycle", identityEpoch: "identity", dispatchSeq: 1 };
const scopes = {
  apply: { supplierId: "supplier", supplierSourceId: "source", connectionIds: ["connection"], groupIdentity: "site-id:7" },
  key: { kind: "connection-key" as const, principalRef: "connection", credentialEpoch: "current-key" },
  anonymous: { kind: "anonymous" as const, principalRef: "source", credentialEpoch: "current-public" },
  account: { kind: "site-account" as const, principalRef: "supplier", credentialEpoch: "current-account" },
};
const media = { id: "same-id", name: "Image", operations: ["image.generate" as const], outputKinds: ["image" as const],
  metadata: { outputKindsSource: "declared" } };
function receipt(): CatalogReadObservation {
  return { receipt: { context: { ...context }, status: "succeeded", complete: true, freshness: "live", checkedAt: "now",
    spec: { sourceKey: "receipt", entryId: "native", sourceUrl: "https://supplier.test/v1/models", parserVersion: "fixture",
      applyScope: structuredClone(scopes.apply), authScope: { ...scopes.key }, role: "key-membership", requiredForMembership: true } },
    facts: { models: [structuredClone(media)] } };
}

describe("same-identity detail review", () => {
  it("retains current same-Key media evidence without changing raw contradictory output or adding membership", () => {
    const image = receipt(), text = receipt();
    text.facts.models = [{ id: "same-id", name: "Text", operations: [], outputKinds: ["text"], metadata: { outputKindsSource: "declared" } }];
    const rows = [image, text], before = JSON.stringify(rows);
    expect([...catalogDetailReviewModelIds(rows, scopes, context)]).toEqual(["same-id"]);
    expect(JSON.stringify(rows)).toBe(before);
    expect(text.facts.models[0]?.outputKinds).toEqual(["text"]);
  });

  it.each(["credential", "principal", "source", "group", "connection", "cycle", "epoch", "failed"])(
    "never borrows a media receipt from another %s", condition => {
      const row = receipt();
      if (condition === "credential") row.receipt.spec.authScope.credentialEpoch = "old-key";
      if (condition === "principal") row.receipt.spec.authScope.principalRef = "other";
      if (condition === "source") row.receipt.spec.applyScope.supplierSourceId = "old-source";
      if (condition === "group") row.receipt.spec.applyScope.groupIdentity = "site-id:8";
      if (condition === "connection") row.receipt.spec.applyScope.connectionIds = ["other"];
      if (condition === "cycle") row.receipt.context.observationCycleId = "old-cycle";
      if (condition === "epoch") row.receipt.context.identityEpoch = "old-identity";
      if (condition === "failed") row.receipt.status = "failed";
      expect([...catalogDetailReviewModelIds([row], scopes, context)]).toEqual([]);
    });

  it("uses exact public stable group declarations without borrowing the same model ID from another group", () => {
    const row = receipt();
    row.receipt.spec.role = "catalog-offer";
    row.receipt.spec.authScope = { ...scopes.anonymous };
    row.facts.models = [];
    row.facts.supplierGroups = [{ id: "same-name", supplierGroupId: "8", label: "Other", source: "catalog", models: [{ ...media, capability: "image" }] }];
    expect([...catalogDetailReviewModelIds([row], scopes, context)]).toEqual([]);
    row.facts.supplierGroups![0]!.supplierGroupId = "7";
    expect([...catalogDetailReviewModelIds([row], scopes, context)]).toEqual(["same-id"]);
  });
});
