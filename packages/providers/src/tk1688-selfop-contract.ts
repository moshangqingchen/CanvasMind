import type { ModelDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";
import type { RestModelConnectorOverride } from "./rest.js";

// Exact first-party SKUs from /api/selfop/catalog and /docs, sampled 2026-11-11.
const videos: Readonly<Record<string, { resolution: string; min: number; max: number; images: number; videos: number; audios: number; unit: string; upscaled: boolean }>> = {
  "doubao-seedance-2-5-260628": {
    "resolution": "480p",
    "min": 15,
    "max": 15,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "request",
    "upscaled": false
  },
  "doubao-seedance-2-5-260628-sec": {
    "resolution": "720p",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-5-260628-sec-480p": {
    "resolution": "480p",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-5-260628-sec-720p": {
    "resolution": "720p",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-5-260628-sec-1080p": {
    "resolution": "1080p",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-5-260628-sec-2k": {
    "resolution": "2k",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": true
  },
  "doubao-seedance-2-5-260628-sec-4k": {
    "resolution": "4k",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": true
  },
  "doubao-seedance-2-0-260128-sec": {
    "resolution": "720p",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-0-260128-sec-1080p": {
    "resolution": "1080p",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-0-260128-sec-4k": {
    "resolution": "4k",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-0-mini-260615": {
    "resolution": "720p",
    "min": 15,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "request",
    "upscaled": false
  },
  "doubao-seedance-2-0-mini-260615-sec": {
    "resolution": "720p",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-0-mini-260615-sec-2k": {
    "resolution": "2k",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": true
  },
  "doubao-seedance-2-0-mini-260615-sec-4k": {
    "resolution": "4k",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": true
  },
  "doubao-seedance-2-0-fast-260128-sec": {
    "resolution": "720p",
    "min": 4,
    "max": 15,
    "images": 9,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-2-5-draft-260628-sec": {
    "resolution": "480p",
    "min": 4,
    "max": 30,
    "images": 30,
    "videos": 3,
    "audios": 3,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-1-0-fast-260128-sec": {
    "resolution": "720p",
    "min": 5,
    "max": 10,
    "images": 2,
    "videos": 0,
    "audios": 0,
    "unit": "second",
    "upscaled": false
  },
  "doubao-seedance-1-0-fast-260128-sec-1080p": {
    "resolution": "1080p",
    "min": 5,
    "max": 10,
    "images": 2,
    "videos": 0,
    "audios": 0,
    "unit": "second",
    "upscaled": false
  }
};
export const TK1688_SELFOP_VIDEO_IDS = Object.freeze(Object.keys(videos));
export const isTk1688SelfopVideoModel = (id: string): boolean => Object.hasOwn(videos, id);
export const isTk1688SelfopImageModel = (id: string): boolean => /^dreamina-(?:gpt-image-2-5-(?:flare|sunburst)|gpt-image-2|nano-banana-(?:pro|2\.1))-(?:1k|2k|4k)$/u.test(id);
export function tk1688SelfopImageTier(id: string): string | undefined { return isTk1688SelfopImageModel(id) ? id.split("-").at(-1)!.toUpperCase() : undefined; }
export function tk1688SelfopVideoModel(id: string, current?: ModelDescriptor): ModelDescriptor | undefined {
 const c=videos[id];if(!c)return undefined;
 return { ...current,id,name:current?.name??id,operations:["video.generate","video.image-to-video"],inputKinds:["text","image",...(c.videos?["video" as const]:[]),...(c.audios?["audio" as const]:[])],outputKinds:["video"],
 parameters:[{key:"duration",label:"视频时长",control:c.min===c.max?"select":"number",valueType:"integer",min:c.min,max:c.max,step:1,...(c.min===c.max?{default:c.min,options:[{value:c.min,label:c.min+" 秒"}]}:{})},
 {key:"resolution",label:"分辨率",control:"select",valueType:"string",default:c.resolution,options:[{value:c.resolution,label:c.resolution+(c.upscaled?"（放大交付）":"")}]},
 {key:"ratio",label:"画面比例",control:"select",valueType:"string",default:"16:9",options:[{value:"16:9",label:"16:9"},{value:"9:16",label:"9:16"}]},
 {key:"mode",label:"生成模式",control:"select",valueType:"string",options:[{value:"t2v",label:"文生视频"},{value:"first_last_frame",label:"首尾帧"},...(c.videos?[{value:"m2v",label:"多参考"}]:[])]},
 {key:"count",label:"输出数量",control:"number",valueType:"integer",min:1,step:1,description:"按实际输出条数计费；供应商未公布此型号最大条数。"}],
 limits:{maxInputImages:c.images,maxInputVideos:c.videos,maxInputAudios:c.audios},
 metadata:{...current?.metadata,supplier:"tk1688",tk1688SelfopVideo:true,parameterSource:"supplier-documented-contract",protocolEvidence:"supplier-documentation",generationVerified:false,documentationUrl:"https://tk1688.com/docs#doc-video",videoContractCheckedAt:"2026-11-11",protocol:"openai-videos",endpointPath:"/v1/videos",endpointMethod:"POST",remoteMediaUrlsOnly:true,videoMediaTransport:"json-urls",videoSupportedResolutions:[c.resolution],videoMinDuration:c.min,videoMaxDuration:c.max,videoReferenceImageLimit:c.images,videoReferenceVideoLimit:c.videos,videoReferenceAudioLimit:c.audios,videoSupportsFirstLastFrames:true,supportsFirstLastFrames:true,videoOutputUpscaled:c.upscaled,videoParameterAliases:{duration:["seconds"],ratio:["aspect_ratio"]},billingUnit:c.unit,videoContractNote:"JSON原始HTTPS素材URL；首尾帧与多参考模式按文档发送。原生档与放大交付分别保留，未收费验证。"}};
}
const list=(v:unknown):unknown[]=>v===undefined||v===""?[]:Array.isArray(v)?v:[v];
const ref=(v:unknown):unknown=>v&&typeof v==="object"&&!Array.isArray(v)?(v as Record<string,unknown>).url:v;
export function normalizeTk1688SelfopVideoParameters(r:NormalizedRequest):Record<string,unknown>{
 const p=r.parameters??{},c=videos[r.model??""]!;const next:Record<string,unknown>={seconds:p.duration??p.seconds??(c.unit==="request"?15:undefined),resolution:p.resolution??p.size??c.resolution,ratio:p.ratio??p.aspect_ratio??"16:9"};
 for(const key of ["mode","count"])if(p[key]!==undefined&&p[key]!=="")next[key]=p[key];
 for(const [kind,field]of [["image","images"],["video","videos"],["audio","audios"]]as const){let assets=(r.assets??[]).filter(a=>a.kind===kind);if(kind==="image"&&assets.some(a=>a.role==="firstFrame"||a.role==="lastFrame")){assets=[...assets].sort((a,b)=>(a.role==="firstFrame"?0:a.role==="lastFrame"?2:1)-(b.role==="firstFrame"?0:b.role==="lastFrame"?2:1));next.mode=p.mode??"first_last_frame";}const values=[...list(p[field]).map(ref),...assets.map(a=>a.url)];if(values.length)next[field]=values;}
 return next;
}
export function tk1688SelfopVideoRequestIssues(r:NormalizedRequest):ValidationIssue[]{
 const c=videos[r.model??""];if(!c)return[];const p=r.parameters??{},n=normalizeTk1688SelfopVideoParameters(r),issues:ValidationIssue[]=[];const add=(path:string,message:string)=>issues.push({path,code:"invalid_parameter",message});
 if(typeof n.seconds!=="number"||!Number.isSafeInteger(n.seconds)||n.seconds<c.min||n.seconds>c.max)add("parameters.duration",c.min===c.max?"此按条SKU固定15秒；原值保留，请选择按秒SKU使用其它时长。":"此完整型号时长必须为 "+c.min+"–"+c.max+" 的整数秒。");
 if(p.duration!==undefined&&p.seconds!==undefined&&p.duration!==p.seconds)add("parameters.duration","duration与seconds不能冲突。");
 if(n.resolution!==c.resolution||p.size!==undefined&&p.resolution!==undefined&&p.size!==p.resolution)add("parameters.resolution","分辨率必须与当前完整SKU一致，不能静默换档。");
 if(!["16:9","9:16"].includes(String(n.ratio))||p.ratio!==undefined&&p.aspect_ratio!==undefined&&p.ratio!==p.aspect_ratio)add("parameters.ratio","当前接口只公布16:9或9:16；比例别名不能冲突。");
 if(n.count!==undefined&&(typeof n.count!=="number"||!Number.isSafeInteger(n.count)||n.count<1))add("parameters.count","count必须为正整数，按条数计费。");
 if(n.mode!==undefined&&!["t2v","first_last_frame",...(c.videos?["m2v"]:[])].includes(String(n.mode)))add("parameters.mode","当前完整型号没有声明此模式。");
 for(const [field,max]of [["images",c.images],["videos",c.videos],["audios",c.audios]]as const){const values=list(n[field]);if(values.length>max)add("assets","当前完整型号最多"+max+"个"+field+"素材。");if(values.some(v=>{try{const u=new URL(String(v));return u.protocol!=="https:"||!!u.username||!!u.password}catch{return true}}))add("assets","素材准备失败，尚未提交生成：此接口要求原文件HTTPS链接。");}
 if(n.mode==="t2v"&&["images","videos","audios"].some(k=>list(n[k]).length))add("parameters.mode","文生视频模式不能附带参考素材；原素材保留。");
 if(n.mode==="first_last_frame"&&(list(n.images).length<1||list(n.images).length>2||list(n.videos).length||list(n.audios).length))add("assets","首尾帧模式需1–2张图片，不能混入视频或音频。");
 const frames=(r.assets??[]).filter(a=>a.role==="firstFrame"||a.role==="lastFrame");
 if(frames.length&&(frames.filter(a=>a.role==="firstFrame").length!==1||frames.filter(a=>a.role==="lastFrame").length>1||list(p.images).length||(r.assets??[]).some(a=>a.kind==="image"&&!frames.includes(a))))add("assets","独立首尾帧需要一张首帧、最多一张尾帧，不能混入其它参考图片；原素材角色保留。");
 for(const field of ["images","videos","audios"])if(list(p[field]).some(v=>typeof v!=="string"))add("parameters."+field,"当前自营视频素材字段只声明HTTPS字符串数组；不能静默丢弃对象中的额外内容。");
 if((r.assets??[]).some(a=>a.role==="mask"||a.kind!=="image"&&a.role&&a.role!=="reference"))add("assets","此视频协议不接受当前素材角色。");
 const known=new Set(["duration","seconds","resolution","size","ratio","aspect_ratio","mode","count","images","videos","audios"]);for(const[k,v]of Object.entries(p))if(v!==undefined&&v!==""&&!known.has(k))add("parameters."+k,"当前协议未声明此字段；原值保留。");
 return issues;
}
export function tk1688SelfopVideoTransport():RestModelConnectorOverride{
 const response={taskIdPath:"$.id",statusPath:"$.status",progressPath:"$.progress",errorPath:"$.error.message"};
 return {auth:{type:"bearer"},submit:{path:"/v1/videos",method:"POST",bodyMode:"json",idempotent:false,mappings:[{target:"/model",source:{kind:"request",path:"$.model"}},{target:"/prompt",source:{kind:"request",path:"$.prompt"}},...["seconds","resolution","ratio","mode","count","images","videos","audios"].map(field=>({target:"/"+field,source:{kind:"request" as const,path:"$.parameters."+field},omitIfUndefined:true,omitIfEmpty:true}))],response},poll:{path:"/v1/videos/{taskId}",method:"GET",bodyMode:"none",response},pollIntervalMs:4000,statusMap:{queued:"queued",in_progress:"running",completed:"succeeded",failed:"failed"},output:{path:"$.urls",fallbackPaths:["$.url"],kind:"video",defaultMimeType:"video/mp4",contentFallback:{path:"/v1/videos/{taskId}/content"}}};
}
