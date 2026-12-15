import { describe, expect, it } from "vitest";
import captured from "./fixtures/cangyuan-managed-saved-projections-20261028.json";
import { canApplyCangyuanCurrentContract, cangyuanCurrentModel } from "./cangyuan-current-models.js";
import type { ModelDescriptor } from "./contracts.js";

const fixture = () => structuredClone(captured.cases[0]!.settings);
const modelId = "gpt-image-2";
const applies = (settings: unknown) => canApplyCangyuanCurrentContract(settings as Record<string, unknown>, "https://ai.cangyuansuanli.cn", modelId);

describe("persisted own Cangyuan transport decorations", () => {
  for (const row of captured.cases) for (const model of row.models) it(`${row.group}/${model.id} updates its exact document after default transport expansion`, () => {
    const settings = structuredClone(row.settings), before = JSON.stringify(settings);
    expect(canApplyCangyuanCurrentContract(settings, settings.baseUrl, model.id)).toBe(true);
    const updated = cangyuanCurrentModel(model as unknown as ModelDescriptor);
    expect(updated.parameters?.find(p => p.key === "aspect_ratio")?.options?.map(o => o.value)).toContain("9:21");
    expect(updated.parameters?.find(p => p.key === "size")?.options?.map(o => o.value)).toContain("656x1536");
    expect(updated.metadata?.contractCheckedAt).toMatch(/^2026-12-14T/);
    expect(updated.parameters?.some(p => p.key === "output_format")).toBe(true);
    expect(updated.parameters?.some(p => p.key === "quality")).toBe(false);
    expect(updated.pricing).toEqual((model as unknown as ModelDescriptor).pricing);
    expect(JSON.stringify(settings)).toBe(before);
  });

  it("accepts object key ordering while retaining mapping-array order", () => {
    const s=fixture(),o=s.connector.modelOverrides[modelId];
    o.submit={...o.submit,mappings:[...o.submit.mappings].reverse()};
    expect(applies(s)).toBe(false);
  });
  it.each(["path", "mapping", "auth", "status", "generation", "edit-output", "edit-interval"])("rejects a changed %s in the saved override", kind => {
    const s=fixture(),o=s.connector.modelOverrides[modelId];
    if(kind==="path")o.submit.path="/different/generate";
    if(kind==="mapping")o.submit.mappings[0]!.target="/different_model";
    if(kind==="auth")o.auth={type:"none"};
    if(kind==="status")o.statusMap.completed="failed";
    if(kind==="generation")o.operationOverrides["image.generate"].submit.path="/different/generate";
    if(kind==="edit-output")o.operationOverrides["image.edit"].output.urlPath="changed_url";
    if(kind==="edit-interval")o.operationOverrides["image.edit"].pollIntervalMs=1000;
    expect(applies(s)).toBe(false);
  });
  it("rejects an added custom Authorization header", () => {
    const s=fixture();Object.assign(s.connector.modelOverrides[modelId].submit,{headers:{Authorization:"offline-custom-header"}});expect(applies(s)).toBe(false);
  });
  it.each(["manualProtocol", "autoProtocol", "manualModels", "autoModelInterfaces"])("retains explicit %s ownership", ownership => {
    const s:Record<string,unknown>=fixture();s[ownership]=ownership==="manualProtocol"?true:ownership==="autoProtocol"?false:ownership==="manualModels"?[{id:modelId}]:{[modelId]:{source:"manual"}};
    expect(applies(s)).toBe(false);
  });
  it.each(["manual", "paid-test", "paid-protocol"])("does not replace %s model evidence", source => {
    const s=fixture(),m=s.connector.models.find(m=>m.id===modelId)!;
    Object.assign(m.metadata,source==="paid-protocol"?{protocolEvidence:"paid-test"}:{source});expect(applies(s)).toBe(false);
  });
  it("also retains protected evidence outside the connector model copy", () => {
    for(const field of["modelCatalogModels","modelProtocolTemplate"]){const s:Record<string,unknown>=fixture(),m={id:modelId,metadata:{protocolEvidence:"paid-test"}};s[field]=field==="modelCatalogModels"?[m]:{models:[m]};expect(applies(s)).toBe(false);}
  });
  it("rejects a changed supplier origin",()=>{
    const s=fixture();expect(canApplyCangyuanCurrentContract(s,"https://different.example",modelId)).toBe(false);
  });
});
