import type { ModelParameterDescriptor, NormalizedRequest, ValidationIssue } from "./contracts.js";

type Preset = { id: string; name: string; images: number; seconds?: number; size?: string };
const presets: Preset[] = [
  { id: "reference", name: "基础参考", images: 8 }, { id: "tail_frame", name: "首尾过渡", images: 2 },
  { id: "easy_15", name: "15 秒横屏", images: 7, seconds: 15, size: "1344x768" },
  { id: "easy_15_portrait", name: "15 秒竖屏", images: 7, seconds: 15, size: "768x1344" },
  { id: "dmad_20", name: "20 秒横屏", images: 9, seconds: 20, size: "1184x672" },
  { id: "dmad_20_portrait", name: "20 秒竖屏", images: 9, seconds: 20, size: "672x1184" },
  { id: "dmad_30", name: "30 秒横屏", images: 9, seconds: 30, size: "1184x672" },
  { id: "dmad_30_portrait", name: "30 秒竖屏", images: 9, seconds: 30, size: "672x1184" },
  { id: "martial_arts", name: "武打动作", images: 8 }, { id: "dialogue_scene", name: "文戏对白", images: 3 },
  { id: "mood_film", name: "氛围短片", images: 8 },
];
const basic = ["reference", "tail_frame"];
const optionalSeconds = [4, 6, 8];
const choices = (values: number[]) => values.map(value => ({ value, label: String(value) }));
const whenPreset = (values: string[]) => [{ parameter: "preset", values }];
export const chentuH3Parameters: ModelParameterDescriptor[] = [
  { key: "preset", label: "出片方式", control: "select", default: "reference", valueType: "string",
    options: presets.map(preset => ({ label: preset.name, value: preset.id })) },
  { key: "duration", label: "视频时长", control: "number", valueType: "integer", min: 2, max: 30, step: 1,
    constraints: [{ when: whenPreset(basic), options: choices(optionalSeconds), min: 4, max: 8 },
      { when: whenPreset(["martial_arts", "dialogue_scene", "mood_film"]), min: 2, max: 15 },
      ...presets.filter(p => p.seconds).map(p => ({ when: whenPreset([p.id]), min: p.seconds!, max: p.seconds!, options: choices([p.seconds!]) }))] },
  { key: "sampler_steps", label: "采样步数", control: "select", valueType: "integer", options: choices([8,20]), visibleWhen: whenPreset(basic) },
  { key: "size", label: "画幅尺寸", control: "dimensions", valueType: "string", description: "固定时长模板按出片方式使用对应画幅。留空时按模板提交。", constraints:
    presets.filter(p => p.size).map(p => ({ when: whenPreset([p.id]), options: [{ value: p.size!, label: p.size! }], allowCustomValue: false })) },
];

const list = (value: unknown): unknown[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const presetFor = (value: unknown) => presets.find(p => p.id === (value ?? "reference"));
export function normalizeChentuH3(request: NormalizedRequest): Record<string, unknown> {
  const p = request.parameters ?? {}, preset = presetFor(p.preset), assets = request.assets ?? [];
  let references = assets.length ? [...assets] : undefined;
  if (preset?.id === "tail_frame" && assets.length === 2 && assets.some(a => a.role === "firstFrame" || a.role === "lastFrame"))
    references = [...assets].sort((a,b) => Number(b.role === "firstFrame" || a.role === "lastFrame") - Number(a.role === "firstFrame" || b.role === "lastFrame"));
  return { preset: p.preset ?? "reference", seconds: p.duration ?? p.seconds ?? preset?.seconds,
    size: p.size ?? preset?.size, sampler_steps: p.sampler_steps, input_reference: references ?? p.input_reference };
}

export function chentuH3Issues(request: NormalizedRequest): ValidationIssue[] {
  const p = request.parameters ?? {}, preset = presetFor(p.preset);
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, code: "invalid_parameter", message });
  if (!preset) { add("parameters.preset", "没有此出片方式。"); return issues; }
  const seconds = p.duration ?? p.seconds;
  if (p.duration !== undefined && p.seconds !== undefined && p.duration !== p.seconds) add("parameters.duration", "时长字段 duration 与 seconds 不一致。");
  if (seconds !== undefined && (typeof seconds !== "number" || !Number.isInteger(seconds) ||
      (preset.seconds ? seconds !== preset.seconds : basic.includes(preset.id) ? !optionalSeconds.includes(seconds) : seconds < 2 || seconds > 15)))
    add("parameters.duration", preset.seconds ? `该模板固定为 ${preset.seconds} 秒。` : basic.includes(preset.id) ? "基础参考与首尾过渡可选 4、6、8 秒。" : "该模板可选 2–15 秒。");
  if (p.sampler_steps !== undefined && (!basic.includes(preset.id) || ![8,20].includes(Number(p.sampler_steps)) || typeof p.sampler_steps !== "number"))
    add("parameters.sampler_steps", "基础参考和首尾过渡可选 8 或 20 步。");
  if (p.size !== undefined && (typeof p.size !== "string" || !/^[1-9]\d*x[1-9]\d*$/u.test(p.size) || preset.size && p.size !== preset.size))
    add("parameters.size", preset.size ? `该模板的画幅固定为 ${preset.size}。` : "画幅尺寸需要使用正整数宽x高。");
  for (const key of ["resolution","aspect_ratio","ratio"] as const) if (p[key] !== undefined)
    add(`parameters.${key}`, "此线路通过出片方式和 size 选择画幅。请清除与模板不同的旧字段。");
  const assets = request.assets ?? [], native = list(p.input_reference);
  if (assets.length && native.length) add("parameters.input_reference", "请选择画布原文件或已上传素材 ID/data URL 中的一种。");
  const kinds = assets.map(a => a.kind);
  for (const value of native) {
    if (typeof value !== "string" || !value.trim() || /^(?:[a-z]+:|[\/\\])/iu.test(value) && !/^data:(image|video|audio)\/[^;,]+;base64,[A-Za-z0-9+/]+=*$/u.test(value)) {
      add("parameters.input_reference", "JSON 素材需要本线路已上传的素材 ID 或原文件 data URL。");
      continue;
    }
    const media = /^data:(image|video|audio)\//u.exec(value)?.[1];
    if (media === "image" || media === "video" || media === "audio") kinds.push(media);
  }
  if (kinds.filter(k => k === "image").length > preset.images) add("assets", `本模板最多接受 ${preset.images} 张图片。`);
  if (preset.id === "reference" && (kinds.filter(k => k === "video").length > 3 || kinds.filter(k => k === "audio").length > 3))
    add("assets", "基础参考最多接受 3 段视频及 3 段音频。");
  if (preset.id !== "reference" && kinds.some(k => k !== "image")) add("assets", "当前模板仅列出图片素材，请使用图片。");
  if (preset.id === "tail_frame") {
    if (assets.length + native.length !== 2 || ["firstFrame","lastFrame"].some(role => assets.filter(a => a.role === role).length > 1))
      add("assets", "首尾过渡需要依次提供一张首帧和一张尾帧。");
  } else if (assets.some(a => a.role === "firstFrame" || a.role === "lastFrame")) add("assets", "指定首尾帧时请选择首尾过渡。");
  return issues;
}
