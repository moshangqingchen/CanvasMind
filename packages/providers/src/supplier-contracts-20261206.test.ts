import { describe, expect, it, vi } from "vitest";
import { AutoInterfaceAdapter } from "./auto-interface-adapter.js";
import { StaticConnectionResolver } from "./credentials.js";
import type { NormalizedRequest, ProviderAdapter, ProviderAssetInput } from "./contracts.js";
import { cangyuanCatalogVideoPricing } from "./cangyuan-catalog-video-pricing.js";
import { validateCangyuanVideoRequest } from "./cangyuan-video-contract.js";
import { CANGYUAN_IMAGE_DOCUMENTS } from "./cangyuan-image-documents.js";
import { chentuDecemberOfferContract, parseSupplierCatalog } from "./supplier-catalog.js";
import { remainingVideoModel, remainingVideoRequestIssues, normalizeRemainingVideoParameters } from "./remaining-video-contracts.js";

const chentu = "https://tu.988236.xyz";
const group = "视频模型";
const context = { group, baseUrl: chentu };
const request = (model: string, parameters: Record<string,unknown>, assets?: ProviderAssetInput[]): NormalizedRequest =>
  ({ connectionId: "offline", operation: "video.generate", model, prompt: "原始提示", parameters, idempotencyKey: "offline", ...(assets ? { assets } : {}) });
const asset = (kind: "image" | "video" | "audio", id: string): ProviderAssetInput =>
  ({ kind, id, mimeType: kind === "image" ? "image/png" : kind === "video" ? "video/mp4" : "audio/mpeg", url: `https://assets.example/${id}` });
const issues = (id: string, p: Record<string,unknown>, assets?: ProviderAssetInput[]) => remainingVideoRequestIssues("chentu", request(id,p,assets), context).map(x => x.path);
const magiRow = { model_name: "MAGI-2-s", model_price: 0.35, enable_groups: ["VIDEO", "全模型-无claude/gpt"], billing_mode: "tiered_expr", billing_capability: "video",
  billing_expr: 'tier("1080p", (vs == 0 ? 5 : vs) * 0.35)' };
describe("12月6日供应商实际模型和分组", () => {
  it.each(["https://ai.cangyuansuanli.cn","https://direct-api.cangyuansuanli.cn"])("retains exact rates and conflicts from %s", origin => {
    const options = { supplierSiteUrl: origin, group: "VIDEO", multiplier: 1 };
    const conflict = cangyuanCatalogVideoPricing(magiRow, options);
    expect(conflict).toMatchObject({ priceLabel: "—", metadata: { supplierPriceConflict: true, cangyuanVideoPricingSource: origin + "/api/pricing" } });
    expect(conflict?.pricing).toBeUndefined();
    expect(cangyuanCatalogVideoPricing(magiRow,{...options,group:"IMAGE"})).toBeUndefined();
    const row = { ...magiRow, model_name: "seedance-2.5-TE", billing_expr: 'has(param("resolution"), "4K") || has(param("resolution"), "4k") ? tier("4k", n * 19.8) : has(param("resolution"), "1080") ? tier("1080p", n * 14.8) : tier("720p", n * 3.8)' };
    expect(cangyuanCatalogVideoPricing(row, options)?.pricing).toMatchObject({ billingUnit: "request", tiers: [{ value: "4K", price: 19.8 }, { value: "1080P", price: 14.8 }, { value: "720P", price: 3.8 }] });
    const input = { data: [{model_name:"doubao-seedream-5-5-x",enable_groups:["IMAGE"],quota_type:1,model_price:0.19,billing_mode:"tiered_expr",billing_capability:"image",billing_expr:'tier("default", n * 0.3)'}],group_ratio:{IMAGE:1} };
    expect(parseSupplierCatalog(input,{supplierSiteUrl:origin}).groups[0]?.models[0]).toMatchObject({priceLabel:"—",metadata:{supplierPriceConflict:true}});
  });
  it("checks resolution-dependent aspect ratios and image document identities", () => {
    const ratios = (resolution:string) => validateCangyuanVideoRequest(request("seedance-2.5-TE",{resolution,aspect_ratio:"4:3",duration:5})).map(i=>i.path);
    expect(ratios("4K")).toContain("parameters.aspect_ratio");
    expect(ratios("720P")).not.toContain("parameters.aspect_ratio");
    for (const model of ["gpt-image-2-1k","gpt-image-2.5-flare-4k","gpt-image-2.6-sunburst-2k"]) {
      expect(CANGYUAN_IMAGE_DOCUMENTS[model]?.ratios).toEqual(expect.arrayContaining(["1:2","2:1"]));
      expect(CANGYUAN_IMAGE_DOCUMENTS[model]?.fields).not.toHaveProperty("mask");
    }
  });
  it("uses route-specific references, fields, limits, scopes and the explicit upstream availability", () => {
    const ordered = [asset("video","v"),asset("image","i"),asset("audio","a")];
    const p=normalizeRemainingVideoParameters("chentu",request("seedance2.5-线路6",{duration:5},ordered),context);
    expect(p.references).toEqual(ordered.map(x=>({type:x.kind,role:"reference",source:x.url})));
    expect(p.reference_images).toBeUndefined();
    expect(issues("wan-3.0-线路2",{duration:11,resolution:"720p"})).toContain("parameters.duration");
    expect(issues("wan-3.0-线路2",{duration:20,resolution:"480p"})).toEqual([]);
    expect(issues("magi-2-线路4.2",{duration:13})).toContain("parameters.duration");
    expect(issues("magi-2-线路4.1",{duration:13})).toEqual([]);
    expect(issues("seedance-2.0-full-线路3",{input_reference:"http://local/a.jpg"})).toContain("assets");
    expect(issues("seedance-2.5-flash-线路4",{})).toContain("model");
    expect(chentuDecemberOfferContract(chentu,"default","seedance_v2.5-线路4")).toBeUndefined();
    expect(chentuDecemberOfferContract(chentu,group,"seedance_v2.5-线路4")?.protocol).toBe("openai-videos");
    expect(chentuDecemberOfferContract(chentu,group,"seedance-2.5-flash-线路4")?.metadata?.canvasRunnable).toBe(false);
  });
  it("exposes all eleven MiniMax presets and enforces their different file and timing rules", () => {
    const id = "minimax-h3-线路5";
    expect(remainingVideoModel("chentu",id,undefined,context)?.parameters?.find(p=>p.key==="preset")?.options).toHaveLength(11);
    expect(issues(id,{preset:"dmad_30_portrait",duration:15,size:"1184x672"})).toEqual(expect.arrayContaining(["parameters.duration","parameters.size"]));
    expect(issues(id,{preset:"reference",duration:8,sampler_steps:20})).toEqual([]);
    expect(issues(id,{preset:"dialogue_scene",duration:7},Array.from({length:4},(_,i)=>asset("image",String(i))))).toContain("assets");
    expect(issues(id,{preset:"reference",input_reference:"https://bad.example/image"})).toContain("parameters.input_reference");
    expect(issues(id,{preset:"tail_frame",input_reference:["file_1","file_2"]})).toEqual([]);
  });
  it("blocks a stale, runnable cached Flash before the adapter can submit", async () => {
    const id = "seedance-2.5-flash-线路4";
    const fallback = { submit: vi.fn() } as unknown as ProviderAdapter;
    const fetcher = vi.fn<typeof fetch>();
    const adapter = new AutoInterfaceAdapter(new StaticConnectionResolver([{ id:"offline",provider:"openai",baseUrl:chentu,apiKey:"offline",
      settings:{modelGroup:group,accountKeyGroup:group,modelScanStatus:"live",scannedModelIds:[id]} }]),fallback,{fetch:fetcher});
    await expect(adapter.submit(request(id,{}))).rejects.toThrow(/上游映射/u);
    expect(fetcher).not.toHaveBeenCalled();
    expect(fallback.submit).not.toHaveBeenCalled();
  });
  it("uploads original files with the same field in frame order through the normal entry point", async () => {
    const id = "minimax-h3-线路5", model = remainingVideoModel("chentu",id,undefined,context)!;
    const fallback = { validate: vi.fn(), submit:vi.fn() } as unknown as ProviderAdapter;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id:"offline-task",status:"queued" }));
    const adapter = new AutoInterfaceAdapter(new StaticConnectionResolver([{id:"offline",provider:"openai",baseUrl:chentu,apiKey:"offline",
      settings:{modelGroup:group,accountKeyGroup:group,modelScanStatus:"live",scannedModelIds:[id],modelCatalogModels:[model]}}]),fallback,{fetch:fetcher});
    const files: ProviderAssetInput[] = [
      {id:"last",kind:"image",role:"lastFrame",mimeType:"image/png",filename:"last.png",data:new Uint8Array([2])},
      {id:"first",kind:"image",role:"firstFrame",mimeType:"image/png",filename:"first.png",data:new Uint8Array([1])}
    ];
    await adapter.submit(request(id,{preset:"tail_frame",duration:4,sampler_steps:20},files));
    expect(fetcher).toHaveBeenCalledOnce();
    const body=fetcher.mock.calls[0]![1]?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("preset")).toBe("tail_frame");
    expect(body.get("sampler_steps")).toBe("20");
    const frames=body.getAll("input_reference") as File[];
    expect(frames.map(f=>f.name)).toEqual(["first.png","last.png"]);
    expect(await Promise.all(frames.map(async f=>Array.from(new Uint8Array(await f.arrayBuffer()))))).toEqual([[1],[2]]);
  });
});
