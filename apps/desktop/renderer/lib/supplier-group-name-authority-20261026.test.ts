import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderConnectionRecord, SupplierRecord } from "@super-canvas/db";
import { discoverSupplierCatalog } from "@super-canvas/providers";
import { preserveKnownAccountGroupNames, reconcileSupplierGroupNames } from "./supplier-group-reconciliation";

const wire = JSON.parse(readFileSync(new URL("../../../../packages/providers/src/fixtures/secure-catalog-wire-20261026.json", import.meta.url), "utf8")) as {
  siteUrl: string; reads: Array<{ url: string; payload: unknown }>;
};
const groupUrl = `${wire.siteUrl}/api/v1/groups/available`;
const read = (account: "captured" | "empty" | "unavailable") => discoverSupplierCatalog({ siteUrl: wire.siteUrl, apiUrl: wire.siteUrl, kind: "sub2api" }, async input => {
  const url = String(input);
  if (url === groupUrl && account !== "captured") return account === "empty" ? Response.json({ code: 0, data: [] }) : Response.json({}, { status: 503 });
  const row = wire.reads.find(row => row.url === url);
  return row ? Response.json(row.payload) : Response.json({}, { status: 404 });
});
afterEach(() => vi.unstubAllGlobals());

describe("account group name authority after price-channel fallback", () => {
  it.each(["empty", "unavailable"] as const)("retains exact known names, membership and price when account groups are %s", async mode => {
    const implicit = vi.fn(() => { throw Error("Ambient network forbidden"); });vi.stubGlobal("fetch", implicit);
    const previous = await read("captured"), fallback = await read(mode), original = structuredClone(fallback.groups);
    const normalized = preserveKnownAccountGroupNames(previous.groups, fallback.groups);
    for (const id of ["33", "36", "53", "54", "55", "61"]) {
      const known = previous.groups.find(group => group.supplierGroupId === id)!;
      const current = normalized.find(group => group.supplierGroupId === id)!;
      const raw = fallback.groups.find(group => group.supplierGroupId === id)!;
      if (mode === "empty") expect(current.id).toBe(`public-group:${id}`);
      else { expect(current.id).toBe(known.id);expect(current.label).toBe(known.label); }
      expect(current.models).toEqual(raw.models);expect(current.models.length).toBeGreaterThan(0);
      expect(current.details?.source).toBe("model-plaza"); // Remembering a name is not a fresh account read.
    }
    expect(normalized.find(group => group.supplierGroupId === "4")?.models[0]?.metadata?.secureSkillCatalogPricing).toMatchObject({ tiers: [{ price: .07 }, { price: .07 }, { price: .07 }] });
    expect(normalized.find(group => group.supplierGroupId === "65")?.models.map(model => model.id)).toEqual(["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]);
    const supplier = { id: "secure", state: { sourceId: "source" } } as SupplierRecord;
    const connection: ProviderConnectionRecord = { id: "unchanged-key", name: "User title", provider: "rest", encryptedSecret: "unchanged-ciphertext",
      createdAt: "before", updatedAt: "before", config: { supplierId: "secure", supplierSourceId: "source", accountKeyId: "key-id",
        accountKeyGroupId: "33", accountKeyGroup: "banana-全系列", modelGroup: "banana-全系列", usage: "canvas" } };
    expect(reconcileSupplierGroupNames(supplier, [connection], fallback.groups)[0]).toBe(connection);
    expect(reconcileSupplierGroupNames(supplier, [connection], normalized)[0]).toBe(connection);
    expect(fallback.groups).toEqual(original);expect(implicit).not.toHaveBeenCalled();
    if (mode === "unavailable") {
      const repeated = preserveKnownAccountGroupNames(structuredClone(normalized), original);
      for (const id of ["33", "36", "53", "54", "55", "61"]) expect(repeated.find(group => group.supplierGroupId === id)?.id)
        .toBe(previous.groups.find(group => group.supplierGroupId === id)?.id);
      const actual = { ...repeated.find(group => group.supplierGroupId === "33")!, id: "banana-官方新名", label: "banana-官方新名",
        details: { source: "key-groups" as const } };
      const renamed = preserveKnownAccountGroupNames(repeated, [actual]);
      expect(renamed[0]).toBe(actual);
      expect(reconcileSupplierGroupNames(supplier, [connection], renamed)[0]?.config).toMatchObject({
        accountKeyGroupId: "33", accountKeyGroup: "banana-官方新名", modelGroup: "banana-官方新名" });
    }
  });

  it("allows a fresh stable-ID account rename but never guesses between historical names or public placeholders", () => {
    const old = { id: "old", label: "old", source: "catalog" as const, supplierGroupId: "33", models: [], details: { source: "key-groups" as const } };
    const actual = { ...old, id: "official-new-name", label: "Official new name" };
    expect(preserveKnownAccountGroupNames([old], [actual])[0]).toBe(actual);
    const category = { ...actual, id: "图片模型", details: { source: "model-plaza" as const } };
    expect(preserveKnownAccountGroupNames([old, { ...old, id: "ambiguous" }], [category])[0]).toBe(category);
    expect(preserveKnownAccountGroupNames([], [category])[0]).toBe(category);
    const differentId = { ...category, supplierGroupId: "34" };
    expect(preserveKnownAccountGroupNames([old], [differentId])[0]).toBe(differentId);
    const placeholder = { ...category, id: "public-group:33" };
    expect(preserveKnownAccountGroupNames([old], [placeholder])[0]).toBe(placeholder);
    expect(preserveKnownAccountGroupNames([{ ...old, status: "missing" as const, details: { ...old.details, stale: true } }], [category])[0]?.id).toBe("old");
  });
});
