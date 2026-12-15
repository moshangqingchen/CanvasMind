import { describe, expect, it } from "vitest";
import type { CreativeDraft, CreativeReference } from "../components/creative-composer";
import type { AssetView, RunSnapshot } from "../components/types";
import type { CreativeThread, CreativeTurn } from "./creative-thread";
import { creativeIntentDigest, possibleDuplicate, unaccountedSubmission } from "./creative-duplicate";

const original: CreativeDraft = {
  mode:"image", connectionId:"first-key", modelId:"gpt-image-2.6-sunburst", prompt:"第一轮",
  parameters:{ quality:"max", size:"auto" }, references:[], assets:[], files:[],
};
const next = { ...original, connectionId:"second-key", modelId:"gpt-image-2.6" };
function turn(draft:CreativeDraft,status:RunSnapshot["run"]["status"]="needs_attention"):CreativeTurn {
  return { draft, outputs:[], snapshot:{run:{id:"r",canvasId:"c",status,scope:"all",clientRequestId:"known",createdAt:"2026-12-12T00:07:08Z"},nodes:[]} };
}
function thread(...turns: CreativeTurn[]):CreativeThread {
  return { id:"c",revision:1,title:"创作",turns };
}
function asset(id:string):CreativeReference {
  return { kind:"asset", key:id, asset:{id} as AssetView };
}

describe("创作台重复提交核对",()=>{
  it("同一段对话里有 502 和两轮成功记录，仅提示可能重复的那一轮",()=>{
    const originalTurn=turn(original);
    const history=thread(originalTurn,turn(next,"succeeded"),turn({...next,prompt:"第三轮"},"succeeded"));
    expect(possibleDuplicate(history, next)).toBeUndefined();
    expect(possibleDuplicate(history, {...next,prompt:"另一轮"})).toBeUndefined();
    expect(possibleDuplicate(history, {...original,parameters:{size:"auto",quality:"max"}})).toBe(originalTurn);
  });
  it.each([{mode:"video" as const},{modelId:"other"},{connectionId:"other"},{prompt:"不同内容"},{parameters:{quality:"low"}}])(
    "改变输入后不阻断新任务 %o",change=>{
      expect(possibleDuplicate(thread(turn(original)),{...original,...change})).toBeUndefined();
    });
  it("按参考素材身份和顺序区分，重选本地原件按归档身份匹配",()=>{
    const draft={...original,references:[asset("a"),asset("b")]};
    const history=thread(turn(draft));
    const file:CreativeReference={kind:"file",key:"original",file:{} as File};
    expect(possibleDuplicate(history,{...draft,references:[asset("b"),asset("a")]})).toBeUndefined();
    expect(possibleDuplicate(history,{...draft,references:[file,asset("b")]},()=>"a")).toBeDefined();
    expect(possibleDuplicate(history,{...draft,references:[file,asset("b")]},()=>"c")).toBeUndefined();
    expect(possibleDuplicate(history,{...draft,references:[file,asset("b")]})).toBeDefined();
  });
  it("只有更晚的相同输入已成功时才结束旧提醒；新风险独立判断",()=>{
    const old=turn(original), success=turn(original,"succeeded"), recent=turn(original);
    expect(possibleDuplicate(thread(old,success),original)).toBeUndefined();
    expect(possibleDuplicate(thread(old,success,recent),original)).toBe(recent);
    expect(possibleDuplicate(thread(old,turn(next,"succeeded")), original)).toBe(old);
    expect(possibleDuplicate(thread({...old,outputs:[{} as AssetView]}),original)).toBeUndefined();
  });
  it("提交日志凭原请求号核销；新日志只保留摘要，旧日志保守提示",async()=>{
    const digest=await creativeIntentDigest(original);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    const record={requestId:"unknown",createdAt:"2026-12-12T00:07:08Z",nodes:[],creativeIntent:digest};
    const history=thread(turn(original));
    expect(await unaccountedSubmission(history,original,[record])).toBe(true);
    expect(await unaccountedSubmission(history,next,[record])).toBe(false);
    expect(await unaccountedSubmission(history,next,[{...record,creativeIntent:undefined}])).toBe(true);
    expect(await unaccountedSubmission(history,original,[{...record,requestId:"known"}])).toBe(false);
  });
});
