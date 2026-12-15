/** Exact supplier model documents, each retaining its own checkedAt and SHA.
 *17 size descriptions updated18Oct; other rows retain their original sample.
 * Values and pixel examples remain model-specific; no generic K-to-pixel mapping. */
export interface CangyuanImageDocument { sizeValues?: string[]; omitCount?: boolean; fixedResultCount?: number; promptMinLength?: number; promptMaxLength?: number; outputKind?: "text"; sourceLastReviewed?: string; sizeSuggestionsOnly?: boolean; parameterRules?: Record<string,{type?: string; description?: string; required?: boolean; enum?: Array<string | number>; suggestions?: Array<string | number>; min?: number; max?: number; maxLength?: number; default?: string | number | boolean; suggestedDefault?: string | number | boolean}>; dimensionRules?: {step?:number;maxSide?:number;minLongestEdge?:number;maxAspectRatio?:number;minPixels?:number;maxPixels?:number}; sourceUrl: string; checkedAt: string; sha256: string; intro: string; fields: Record<string,string>; ratios: string[]; pixelOptions: string[]; customPixels: boolean; autoSize: boolean; omitSizeAutomatic: boolean; qualityOptions: string[]; maxReferences?: number; editing: boolean; referenceDimensions?: Array<{resolution:string;aspectRatio:string;width:number;height:number}>; }
export const CANGYUAN_IMAGE_DOCUMENTS: Readonly<Record<string,CangyuanImageDocument>> = {
  "ax-gpt-image-2": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/ax-gpt-image-2.json",
  "checkedAt": "2026-11-18T08:39:11.484Z",
  "sha256": "a8fa38581fe77dc4a9d972ce26e749e4f447e2085b962eb9c96d177ebb5ed1ca",
  "sourceLastReviewed": "2026-11-14",
  "intro": "文生图和改图。size 写 1K、2K、4K、auto 或自定义宽x高，比例另写 aspect_ratio。画质用 quality：low、medium、high，默认 medium。一次 1 张，最多 14 张参考图，可以带 1 张蒙版。按文本、参考图和出图 token 结算。",
  "fields": {
    "model": "固定传 ax-gpt-image-2。",
    "prompt": "画面描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "清晰度或像素。auto、1K、2K、4K，或宽x高。宽和高都是 16 的倍数，单边不超过 3840，总像素 655360 到 8294400，宽高比不超过 3:1。比例不要写在这里。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：auto / 1K / 2K / 4K / 1024x1024 / 1536x1024 / 1024x1536 / 2048x2048 / 2560x1440 / 1440x2560 / 3840x2160 / 2160x3840 / 2880x2880；推荐值不代表完整允许集合。",
    "quality": "画质。默认 medium。按实际 token 结算，画质会改变用量。支持值：medium / low / high / auto。无法识别的值按未传处理。",
    "background": "背景。auto 或 opaque。 这一型号没有透明底。支持值：opaque / auto。无法识别的值按未传处理。",
    "output_format": "png、jpeg、webp。 不出 GIF。支持值：png / jpeg / webp。无法识别的值按未传处理。",
    "output_compression": "只对 jpeg 和 webp 有效，0 到 100，不传是 100。最小 0。最大 100。",
    "moderation": "内容审核敏感度。auto 或 low。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 14 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "aspect_ratio": "画面比例，和 size 分开。可选 1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9。省略按 1:1。size 已是宽x高时可以不传。不计费。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
    "seed": "整数种子。不传则每次不同。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "3:2",
    "2:3",
    "21:9"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1024x1536",
    "2048x2048",
    "2560x1440",
    "1440x2560",
    "3840x2160",
    "2160x3840",
    "2880x2880"
  ],
  "sizeValues": [
    "1K",
    "2K",
    "4K"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "auto"
  ],
  "maxReferences": 14,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1K",
        "2K",
        "4K",
        "1024x1024",
        "1536x1024",
        "1024x1536",
        "2048x2048",
        "2560x1440",
        "1440x2560",
        "3840x2160",
        "2160x3840",
        "2880x2880"
      ],
      "default": "1K"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "auto"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "opaque",
        "auto"
      ],
      "default": "auto"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "default": "png"
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ],
      "default": "auto"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "aspect_ratio": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "3:2",
        "2:3",
        "21:9"
      ]
    },
    "seed": {
      "type": "string"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  },
  "promptMinLength": 1
},
  "ax-gpt-image-2.5-flare": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/ax-gpt-image-2.5-flare.json",
  "checkedAt": "2026-11-18T08:39:11.497Z",
  "sha256": "33a58446a929e517e38d993307e1e9848b32e085c3e2aa58847f54c1c4039315",
  "sourceLastReviewed": "2026-11-14",
  "intro": "GPT Image 2.5 的 flare，适合海报和商品图的版式。size 写 1K、2K、4K、auto 或自定义宽x高，比例另写 aspect_ratio。画质还可以选 xhigh 和 max，背景可以透明。一次 1 张，最多 16 张参考图，可以带 1 张蒙版。",
  "fields": {
    "model": "固定传 ax-gpt-image-2.5-flare。",
    "prompt": "画面描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "清晰度或像素。auto、1K、2K、4K，或宽x高。宽和高都是 16 的倍数，单边不超过 3840，总像素 655360 到 8294400，宽高比不超过 3:1。比例不要写在这里。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：auto / 1K / 2K / 4K / 1024x1024 / 1536x1024 / 1024x1536 / 2048x2048 / 2560x1440 / 1440x2560 / 3840x2160 / 2160x3840 / 2880x2880；推荐值不代表完整允许集合。",
    "quality": "画质。默认 medium。按实际 token 结算，画质会改变用量。支持值：medium / low / high / xhigh / max / auto。无法识别的值按未传处理。",
    "background": "背景。auto 或 opaque。 还可以 transparent，透明底请配 png 或 webp。支持值：transparent / opaque / auto。无法识别的值按未传处理。",
    "output_format": "png、jpeg、webp。 不出 GIF。支持值：png / jpeg / webp。无法识别的值按未传处理。",
    "output_compression": "只对 jpeg 和 webp 有效，0 到 100，不传是 100。最小 0。最大 100。",
    "moderation": "内容审核敏感度。auto 或 low。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "aspect_ratio": "画面比例，和 size 分开。可选 1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9。省略按 1:1。size 已是宽x高时可以不传。不计费。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
    "seed": "整数种子。不传则每次不同。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "3:2",
    "2:3",
    "21:9"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1024x1536",
    "2048x2048",
    "2560x1440",
    "1440x2560",
    "3840x2160",
    "2160x3840",
    "2880x2880"
  ],
  "sizeValues": [
    "1K",
    "2K",
    "4K"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max",
    "auto"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1K",
        "2K",
        "4K",
        "1024x1024",
        "1536x1024",
        "1024x1536",
        "2048x2048",
        "2560x1440",
        "1440x2560",
        "3840x2160",
        "2160x3840",
        "2880x2880"
      ],
      "default": "1K"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max",
        "auto"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "transparent",
        "opaque",
        "auto"
      ],
      "default": "auto"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "default": "png"
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ],
      "default": "auto"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "aspect_ratio": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "3:2",
        "2:3",
        "21:9"
      ]
    },
    "seed": {
      "type": "string"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  },
  "promptMinLength": 1
},
  "ax-gpt-image-2.5-sunburst": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/ax-gpt-image-2.5-sunburst.json",
  "checkedAt": "2026-11-18T08:39:11.498Z",
  "sha256": "ce8168e49992d45599a69da847d84132e248a9f62389ff728fdc2e18c9f01560",
  "sourceLastReviewed": "2026-11-14",
  "intro": "GPT Image 2.5 的 sunburst，适合按参考图做精确修改。size 写 1K、2K、4K、auto 或自定义宽x高，比例另写 aspect_ratio。画质还可以选 xhigh 和 max，背景可以透明。一次 1 张，最多 16 张参考图，可以带 1 张蒙版。",
  "fields": {
    "model": "固定传 ax-gpt-image-2.5-sunburst。",
    "prompt": "画面描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "清晰度或像素。auto、1K、2K、4K，或宽x高。宽和高都是 16 的倍数，单边不超过 3840，总像素 655360 到 8294400，宽高比不超过 3:1。比例不要写在这里。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：auto / 1K / 2K / 4K / 1024x1024 / 1536x1024 / 1024x1536 / 2048x2048 / 2560x1440 / 1440x2560 / 3840x2160 / 2160x3840 / 2880x2880；推荐值不代表完整允许集合。",
    "quality": "画质。默认 medium。按实际 token 结算，画质会改变用量。支持值：medium / low / high / xhigh / max / auto。无法识别的值按未传处理。",
    "background": "背景。auto 或 opaque。 还可以 transparent，透明底请配 png 或 webp。支持值：transparent / opaque / auto。无法识别的值按未传处理。",
    "output_format": "png、jpeg、webp。 不出 GIF。支持值：png / jpeg / webp。无法识别的值按未传处理。",
    "output_compression": "只对 jpeg 和 webp 有效，0 到 100，不传是 100。最小 0。最大 100。",
    "moderation": "内容审核敏感度。auto 或 low。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "aspect_ratio": "画面比例，和 size 分开。可选 1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9。省略按 1:1。size 已是宽x高时可以不传。不计费。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
    "seed": "整数种子。不传则每次不同。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "3:2",
    "2:3",
    "21:9"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1024x1536",
    "2048x2048",
    "2560x1440",
    "1440x2560",
    "3840x2160",
    "2160x3840",
    "2880x2880"
  ],
  "sizeValues": [
    "1K",
    "2K",
    "4K"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max",
    "auto"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1K",
        "2K",
        "4K",
        "1024x1024",
        "1536x1024",
        "1024x1536",
        "2048x2048",
        "2560x1440",
        "1440x2560",
        "3840x2160",
        "2160x3840",
        "2880x2880"
      ],
      "default": "1K"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max",
        "auto"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "transparent",
        "opaque",
        "auto"
      ],
      "default": "auto"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "default": "png"
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ],
      "default": "auto"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "aspect_ratio": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "3:2",
        "2:3",
        "21:9"
      ]
    },
    "seed": {
      "type": "string"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  },
  "promptMinLength": 1
},
  "ax-gpt-image-2.6-flare": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/ax-gpt-image-2.6-flare.json",
  "checkedAt": "2026-11-18T08:39:11.499Z",
  "sha256": "f3786f95fff3f3a5e97e475d12e48264d72b1da3795200f0c525e2c9e4cecdde",
  "sourceLastReviewed": "2026-11-14",
  "intro": "GPT Image 2.6 的 flare，适合海报和商品图的版式。size 写 1K、2K、4K、auto 或自定义宽x高，比例另写 aspect_ratio。画质还可以选 xhigh 和 max。可以出 PNG、JPEG、WebP 和 GIF。一次 1 张，最多 16 张参考图，可以带 1 张蒙版。",
  "fields": {
    "model": "固定传 ax-gpt-image-2.6-flare。",
    "prompt": "画面描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "清晰度或像素。auto、1K、2K、4K，或宽x高。宽和高都是 16 的倍数，单边不超过 3840，总像素 655360 到 8294400，宽高比不超过 3:1。比例不要写在这里。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：auto / 1K / 2K / 4K / 1024x1024 / 1536x1024 / 1024x1536 / 2048x2048 / 2560x1440 / 1440x2560 / 3840x2160 / 2160x3840 / 2880x2880；推荐值不代表完整允许集合。",
    "quality": "画质。默认 medium。按实际 token 结算，画质会改变用量。支持值：medium / low / high / xhigh / max / auto。无法识别的值按未传处理。",
    "background": "背景。auto 或 opaque。 还可以 transparent，透明底请配 png 或 webp。支持值：transparent / opaque / auto。无法识别的值按未传处理。",
    "output_format": "png、jpeg、webp。 2.6 还可以 gif。支持值：png / jpeg / webp / gif。无法识别的值按未传处理。",
    "output_compression": "只对 jpeg 和 webp 有效，0 到 100，不传是 100。最小 0。最大 100。",
    "moderation": "内容审核敏感度。auto 或 low。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "aspect_ratio": "画面比例，和 size 分开。可选 1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9。省略按 1:1。size 已是宽x高时可以不传。不计费。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
    "frame_count": "仅 gif。帧数 2 到 16，不传是 9。",
    "frame_duration_ms": "仅 gif。每帧毫秒，20 到 2000，按 10 毫秒取整，不传是 200。",
    "seed": "整数种子。不传则每次不同。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "3:2",
    "2:3",
    "21:9"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1024x1536",
    "2048x2048",
    "2560x1440",
    "1440x2560",
    "3840x2160",
    "2160x3840",
    "2880x2880"
  ],
  "sizeValues": [
    "1K",
    "2K",
    "4K"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max",
    "auto"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1K",
        "2K",
        "4K",
        "1024x1024",
        "1536x1024",
        "1024x1536",
        "2048x2048",
        "2560x1440",
        "1440x2560",
        "3840x2160",
        "2160x3840",
        "2880x2880"
      ],
      "default": "1K"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max",
        "auto"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "transparent",
        "opaque",
        "auto"
      ],
      "default": "auto"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "default": "png"
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ],
      "default": "auto"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "aspect_ratio": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "3:2",
        "2:3",
        "21:9"
      ]
    },
    "frame_count": {
      "type": "number",
      "min": 2,
      "max": 16
    },
    "frame_duration_ms": {
      "type": "number",
      "min": 20,
      "max": 2000
    },
    "seed": {
      "type": "string"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  },
  "promptMinLength": 1
},
  "ax-gpt-image-2.6-sunburst": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/ax-gpt-image-2.6-sunburst.json",
  "checkedAt": "2026-11-18T08:39:11.510Z",
  "sha256": "5ad3cb75b1c30915e500a6f0bb802746f551c4ffd8b596ac97099865a3349933",
  "sourceLastReviewed": "2026-11-14",
  "intro": "GPT Image 2.6 的 sunburst，适合按参考图做精确修改。size 写 1K、2K、4K、auto 或自定义宽x高，比例另写 aspect_ratio。画质还可以选 xhigh 和 max。可以出 PNG、JPEG、WebP 和 GIF。一次 1 张，最多 16 张参考图，可以带 1 张蒙版。",
  "fields": {
    "model": "固定传 ax-gpt-image-2.6-sunburst。",
    "prompt": "画面描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "清晰度或像素。auto、1K、2K、4K，或宽x高。宽和高都是 16 的倍数，单边不超过 3840，总像素 655360 到 8294400，宽高比不超过 3:1。比例不要写在这里。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：auto / 1K / 2K / 4K / 1024x1024 / 1536x1024 / 1024x1536 / 2048x2048 / 2560x1440 / 1440x2560 / 3840x2160 / 2160x3840 / 2880x2880；推荐值不代表完整允许集合。",
    "quality": "画质。默认 medium。按实际 token 结算，画质会改变用量。支持值：medium / low / high / xhigh / max / auto。无法识别的值按未传处理。",
    "background": "背景。auto 或 opaque。 还可以 transparent，透明底请配 png 或 webp。支持值：transparent / opaque / auto。无法识别的值按未传处理。",
    "output_format": "png、jpeg、webp。 2.6 还可以 gif。支持值：png / jpeg / webp / gif。无法识别的值按未传处理。",
    "output_compression": "只对 jpeg 和 webp 有效，0 到 100，不传是 100。最小 0。最大 100。",
    "moderation": "内容审核敏感度。auto 或 low。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "aspect_ratio": "画面比例，和 size 分开。可选 1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9。省略按 1:1。size 已是宽x高时可以不传。不计费。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
    "frame_count": "仅 gif。帧数 2 到 16，不传是 9。",
    "frame_duration_ms": "仅 gif。每帧毫秒，20 到 2000，按 10 毫秒取整，不传是 200。",
    "seed": "整数种子。不传则每次不同。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "3:2",
    "2:3",
    "21:9"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1024x1536",
    "2048x2048",
    "2560x1440",
    "1440x2560",
    "3840x2160",
    "2160x3840",
    "2880x2880"
  ],
  "sizeValues": [
    "1K",
    "2K",
    "4K"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max",
    "auto"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1K",
        "2K",
        "4K",
        "1024x1024",
        "1536x1024",
        "1024x1536",
        "2048x2048",
        "2560x1440",
        "1440x2560",
        "3840x2160",
        "2160x3840",
        "2880x2880"
      ],
      "default": "1K"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max",
        "auto"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "transparent",
        "opaque",
        "auto"
      ],
      "default": "auto"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "default": "png"
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ],
      "default": "auto"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "aspect_ratio": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "3:2",
        "2:3",
        "21:9"
      ]
    },
    "frame_count": {
      "type": "number",
      "min": 2,
      "max": 16
    },
    "frame_duration_ms": {
      "type": "number",
      "min": 20,
      "max": 2000
    },
    "seed": {
      "type": "string"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  },
  "promptMinLength": 1
},
  "doubao-seedream-5-5": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-5.json",
  "checkedAt": "2026-11-18T08:39:11.608Z",
  "sha256": "3ee6d29b04461e4fd69f8b9f9595894cad46c4e8398452fb1536d9fa711069d7",
  "sourceLastReviewed": "2026-11-11",
  "intro": "Seedream 5.5。分辨率 1k 或 2k，默认 1k。九种画幅，一次一张，按张计价。",
  "fields": {
    "model": "固定传 doubao-seedream-5-5。",
    "prompt": "画面描述或编辑指令。至少 1 个字符。最少 1 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "九种比例或 auto。省略或 auto 按 1:1。不收宽x高。推荐值：auto / 1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 16:9 / 9:16 / 21:9 / 9:21；推荐值不代表完整允许集合。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 10 个。",
    "resolution": "1k 或 2k，默认 1k。各档同价。支持值：1k / 2k。不在列表中的值会被拒绝。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "2:3",
    "4:3",
    "3:4",
    "16:9",
    "9:16",
    "21:9",
    "9:21"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": false,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": false,
  "qualityOptions": [],
  "maxReferences": 10,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1:1",
        "3:2",
        "2:3",
        "4:3",
        "3:4",
        "16:9",
        "9:16",
        "21:9",
        "9:21"
      ],
      "default": "auto"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "resolution": {
      "type": "string",
      "enum": [
        "1k",
        "2k"
      ],
      "default": "1k"
    }
  },
  "promptMinLength": 1
},
  "gpt-image-2.6-x": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-x.json",
  "checkedAt": "2026-11-18T08:39:11.511Z",
  "sha256": "13d9bf83058064bd246460c0afc3ec3e51bf08eab518dbd0d7531236dc0ce400",
  "sourceLastReviewed": "2026-11-12",
  "intro": "gpt-image-2.6-x",
  "fields": {
    "model": "固定传 gpt-image-2.6-x。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。",
    "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
    "tier": "选择生成档位。支持值：web / 1k / 2k / 4k。无法识别的值按未传处理。",
    "series": "选择生成档位。支持值：flare / sunburst。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 9 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "16:9",
    "4:3",
    "3:4",
    "5:4",
    "4:5",
    "21:9",
    "9:21",
    "2:3",
    "9:16"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1536x864",
    "1536x1152",
    "1152x1536",
    "1280x1024",
    "1024x1280",
    "1536x656",
    "656x1536",
    "1024x1536"
  ],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 9,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "1024x1024",
        "3:2",
        "1536x1024",
        "16:9",
        "1536x864",
        "4:3",
        "1536x1152",
        "3:4",
        "1152x1536",
        "5:4",
        "1280x1024",
        "4:5",
        "1024x1280",
        "21:9",
        "1536x656",
        "9:21",
        "656x1536",
        "2:3",
        "1024x1536",
        "auto",
        "9:16"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "tier": {
      "type": "string",
      "enum": [
        "web",
        "1k",
        "2k",
        "4k"
      ]
    },
    "series": {
      "type": "string",
      "required": true,
      "enum": [
        "flare",
        "sunburst"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    }
  }
},
  "nano-banana2.1": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana2.1.json",
  "checkedAt": "2026-11-18T08:39:11.537Z",
  "sha256": "e3a611e3ffe3426a5115201d5c590fa52baba5ee8c716b5b618d77ea11839382",
  "sourceLastReviewed": "2026-11-15",
  "intro": "nano-banana2.1",
  "fields": {
    "model": "固定传 nano-banana2.1。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 10。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 4:1 / 4:1 / 1:4 / 1:4 / 8:1 / 8:1 / 1:8 / 1:8 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / auto；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 7 个。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "3:2",
    "2:3",
    "4:1",
    "1:4",
    "8:1",
    "1:8",
    "5:4",
    "4:5",
    "21:9"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "1k",
    "2k",
    "4k"
  ],
  "maxReferences": 7,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 10
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "3:2",
        "2:3",
        "4:1",
        "1:4",
        "8:1",
        "1:8",
        "5:4",
        "4:5",
        "21:9",
        "auto"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "1k",
        "2k",
        "4k"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    }
  }
},
  "gpt-image-2.6-flare": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-flare.json",
    "checkedAt": "2026-12-14T23:27:23Z",
    "sha256": "328b2cc58604268769e910676439a4cef0ed4b580cba846d5e10de59203b58b9",
    "sourceLastReviewed": "2026-11-09",
    "intro": "gpt-image-2.6-flare",
    "fields": {
      "model": "固定传 gpt-image-2.6-flare。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16 / 1:3 / 3:1；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "output_format": "此线路为静图，输出 PNG、JPEG 或 WEBP。透明背景仅限 PNG 或 WEBP。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：自动（auto） / 低（low）。无法识别的值按未传处理。",
      "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：低（low） / 中（medium） / 高（high）。不在列表中的值会被拒绝。",
      "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
      "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16",
      "1:3",
      "3:1"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "sizeValues": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "sizeSuggestionsOnly": true,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16",
          "1:3",
          "3:1"
        ]
      },
      "background": {
        "type": "string",
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "response_format": {
        "type": "string",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean"
      },
      "output_compression": {
        "type": "integer",
        "min": 0,
        "max": 100
      },
      "moderation": {
        "type": "string",
        "enum": [
          "auto",
          "low"
        ]
      },
      "complexity": {
        "type": "string",
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "markup": {
        "type": "string"
      },
      "safety_identifier": {
        "type": "string",
        "maxLength": 128
      }
    }
  },
  "gpt-image-2.6-sunburst-4k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-sunburst-4k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "eee24d1e5db3b95a5794308a7a129e831823cd7c4d336654c245b0f15b1adc34",
  "sourceLastReviewed": "2026-11-07",
  "intro": "gpt-image-2.6-sunburst-4k",
  "fields": {
    "model": "固定传 gpt-image-2.6-sunburst-4k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
    "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1",
    "3:1",
    "1:3"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1",
        "3:1",
        "1:3"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 64,
      "default": 9,
      "description": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "suggestedDefault": 9
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 2000,
      "default": 200,
      "description": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。",
      "suggestedDefault": 200
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  }
},
  "gpt-image-2.6-sunburst": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-sunburst.json",
    "checkedAt": "2026-12-14T23:27:23Z",
    "sha256": "d5c0b9c28d6c7fa86c01347e758d9b3658e48cb09c3f108473e2f275d4fb43e2",
    "sourceLastReviewed": "2026-11-09",
    "intro": "gpt-image-2.6-sunburst",
    "fields": {
      "model": "固定传 gpt-image-2.6-sunburst。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16 / 1:3 / 3:1；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "output_format": "此线路为静图，输出 PNG、JPEG 或 WEBP。透明背景仅限 PNG 或 WEBP。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：自动（auto） / 低（low）。无法识别的值按未传处理。",
      "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：低（low） / 中（medium） / 高（high）。不在列表中的值会被拒绝。",
      "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
      "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16",
      "1:3",
      "3:1"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "sizeValues": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "sizeSuggestionsOnly": true,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16",
          "1:3",
          "3:1"
        ]
      },
      "background": {
        "type": "string",
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "response_format": {
        "type": "string",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean"
      },
      "output_compression": {
        "type": "integer",
        "min": 0,
        "max": 100
      },
      "moderation": {
        "type": "string",
        "enum": [
          "auto",
          "low"
        ]
      },
      "complexity": {
        "type": "string",
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "markup": {
        "type": "string"
      },
      "safety_identifier": {
        "type": "string",
        "maxLength": 128
      }
    }
  },
  "gpt-image-2.6-sunburst-2k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-sunburst-2k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "10cc31860670f041ad5e934f8a115161bfa58c350d81ff50de02e6ac25406c47",
  "sourceLastReviewed": "2026-11-07",
  "intro": "gpt-image-2.6-sunburst-2k",
  "fields": {
    "model": "固定传 gpt-image-2.6-sunburst-2k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
    "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1",
    "3:1",
    "1:3"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1",
        "3:1",
        "1:3"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 64,
      "default": 9,
      "description": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "suggestedDefault": 9
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 2000,
      "default": 200,
      "description": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。",
      "suggestedDefault": 200
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 4194304
  }
},
  "gpt-image-2.6-flare-4k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-flare-4k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "fffdf04efe50f387ae00032e3aca2ae7232e05ce8f6e80ebf85ec21015433dc6",
  "sourceLastReviewed": "2026-11-07",
  "intro": "gpt-image-2.6-flare-4k",
  "fields": {
    "model": "固定传 gpt-image-2.6-flare-4k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
    "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1",
    "3:1",
    "1:3"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1",
        "3:1",
        "1:3"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 64,
      "default": 9,
      "description": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "suggestedDefault": 9
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 2000,
      "default": 200,
      "description": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。",
      "suggestedDefault": 200
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  }
},
  "gpt-image-2.6-flare-2k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-flare-2k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "d9bcbb183db1c0907f0c3e9f6fe0665f56fd20db22e3e48419a0078a698e3dae",
  "sourceLastReviewed": "2026-11-07",
  "intro": "gpt-image-2.6-flare-2k",
  "fields": {
    "model": "固定传 gpt-image-2.6-flare-2k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
    "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1",
    "3:1",
    "1:3"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1",
        "3:1",
        "1:3"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 64,
      "default": 9,
      "description": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "suggestedDefault": 9
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 2000,
      "default": 200,
      "description": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。",
      "suggestedDefault": 200
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 4194304
  }
},
  "Midjourney-v8.1": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/Midjourney-v8.1.json",
  "checkedAt": "2026-11-11T08:45:42.887Z",
  "sha256": "e6c8c08b362f91e0109f310b75bef95041aa2f553e9567e2fab14b20f916849e",
  "sourceLastReviewed": "2026-11-09",
  "intro": "Midjourney-v8.1",
  "fields": {
    "model": "固定传 Midjourney-v8.1。",
    "prompt": "生成内容的描述。最少 1 字符。最多 1024 字符。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 2:3 / 3:2 / 21:9 / 9:21 / auto；推荐值不代表完整允许集合。",
    "quality": "质量档。1 或 4，不传是 1。支持值：1 / 4。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 8 个。",
    "chaos": "同一组图的变化幅度。最小 0。最大 100。",
    "exp": "实验性风格强度。最小 0。最大 100。",
    "hd": "原生 2K。true 开启，按 2K 档计费。false 关闭，按标准档计费。不传按开启，也按 2K 档计费。",
    "iw": "内容槽 image_1 到 image_4 的强度。0 到 3，步长 0.1，不传是 1。",
    "no": "希望排除的元素。最多 32000 字符。",
    "raw": "Raw 模式。开启后少做默认风格修饰。不传按开启。",
    "reference_slots": "按参考图顺序写槽位。内容是 image_1 到 image_4，风格是 sref_1 到 sref_4。超过 4 张时必填。",
    "seed": "随机种子。最小 0。最大 4294967295。",
    "stylize": "模型自己的艺术发挥，不指向某一张参考图。0 到 1000，步长 10，不传是 100。最小 0。最大 1000。",
    "sw": "风格槽 sref_1 到 sref_4 的强度。0 到 1000，步长 10，不传是 100。最小 0。最大 1000。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "2:3",
    "3:2",
    "21:9",
    "9:21"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": false,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": false,
  "qualityOptions": [
    "1",
    "4"
  ],
  "maxReferences": 8,
  "editing": true,
  "parameterRules": {
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "2:3",
        "3:2",
        "21:9",
        "9:21",
        "auto"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "1",
        "4"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "chaos": {
      "type": "integer",
      "min": 0,
      "max": 100,
      "default": 0
    },
    "exp": {
      "type": "integer",
      "min": 0,
      "max": 100,
      "default": 0
    },
    "hd": {
      "type": "boolean",
      "default": true
    },
    "iw": {
      "type": "number",
      "min": 0,
      "max": 3,
      "default": 1
    },
    "no": {
      "type": "string",
      "maxLength": 32000
    },
    "raw": {
      "type": "boolean",
      "default": true
    },
    "reference_slots": {
      "type": "number",
      "max": 8
    },
    "seed": {
      "type": "integer",
      "min": 0,
      "max": 4294967295,
      "default": 0
    },
    "stylize": {
      "type": "integer",
      "min": 0,
      "max": 1000,
      "default": 100
    },
    "sw": {
      "type": "integer",
      "min": 0,
      "max": 1000,
      "default": 100
    }
  },
  "omitCount": true,
  "fixedResultCount": 4,
  "promptMinLength": 1,
  "promptMaxLength": 1024
},
  "Midjourney-v8.2": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/Midjourney-v8.2.json",
  "checkedAt": "2026-11-11T08:45:42.996Z",
  "sha256": "2620b006675970fe8bd9084d7da5a6dfc2b49f43bee7ce7840ab13464ed94b63",
  "sourceLastReviewed": "2026-11-09",
  "intro": "Midjourney-v8.2",
  "fields": {
    "model": "固定传 Midjourney-v8.2。",
    "prompt": "生成内容的描述。最少 1 字符。最多 1024 字符。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 2:3 / 3:2 / 21:9 / 9:21 / auto；推荐值不代表完整允许集合。",
    "quality": "质量档。1 或 4，不传是 1。支持值：1 / 4。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 8 个。",
    "chaos": "同一组图的变化幅度。最小 0。最大 100。",
    "exp": "实验性风格强度。最小 0。最大 100。",
    "hd": "原生 2K。true 开启，按 2K 档计费。false 关闭，按标准档计费。不传按开启，也按 2K 档计费。",
    "iw": "内容槽 image_1 到 image_4 的强度。0 到 3，步长 0.1，不传是 1。",
    "no": "希望排除的元素。最多 32000 字符。",
    "raw": "Raw 模式。开启后少做默认风格修饰。不传按开启。",
    "reference_slots": "按参考图顺序写槽位。内容是 image_1 到 image_4，风格是 sref_1 到 sref_4。超过 4 张时必填。",
    "seed": "随机种子。最小 0。最大 4294967295。",
    "stylize": "模型自己的艺术发挥，不指向某一张参考图。0 到 1000，步长 10，不传是 100。最小 0。最大 1000。",
    "sw": "风格槽 sref_1 到 sref_4 的强度。0 到 1000，步长 10，不传是 100。最小 0。最大 1000。",
    "weird": "非常规风格强度。只在 v8.2。步长 50。最小 0。最大 3000。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "4:3",
    "3:4",
    "2:3",
    "3:2",
    "21:9",
    "9:21"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": false,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": false,
  "qualityOptions": [
    "1",
    "4"
  ],
  "maxReferences": 8,
  "editing": true,
  "parameterRules": {
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "2:3",
        "3:2",
        "21:9",
        "9:21",
        "auto"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "1",
        "4"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "chaos": {
      "type": "integer",
      "min": 0,
      "max": 100,
      "default": 0
    },
    "exp": {
      "type": "integer",
      "min": 0,
      "max": 100,
      "default": 0
    },
    "hd": {
      "type": "boolean",
      "default": true
    },
    "iw": {
      "type": "number",
      "min": 0,
      "max": 3,
      "default": 1
    },
    "no": {
      "type": "string",
      "maxLength": 32000
    },
    "raw": {
      "type": "boolean",
      "default": true
    },
    "reference_slots": {
      "type": "number",
      "max": 8
    },
    "seed": {
      "type": "integer",
      "min": 0,
      "max": 4294967295,
      "default": 0
    },
    "stylize": {
      "type": "integer",
      "min": 0,
      "max": 1000,
      "default": 100
    },
    "sw": {
      "type": "integer",
      "min": 0,
      "max": 1000,
      "default": 100
    },
    "weird": {
      "type": "integer",
      "min": 0,
      "max": 3000,
      "default": 0
    }
  },
  "omitCount": true,
  "fixedResultCount": 4,
  "promptMinLength": 1,
  "promptMaxLength": 1024
},
  "doubao-seedream-5-5-261028": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-5-261028.json",
  "checkedAt": "2026-11-18T08:26:31.585Z",
  "sha256": "1628cbfbb2d9e4f9f6dbedfa4a4d342f50c7297c418ef8c5912145ec295f43a1",
  "sourceLastReviewed": "2026-11-11",
  "intro": "Seedream 5.5。参数和同章其他型号不同。可以透明背景和拆图层。预扣按参考图和高像素张数，结束后按回包尺寸结算。",
  "fields": {
    "model": "固定传 doubao-seedream-5-5-261028。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "1K、1.5K、2K、auto，或宽x高。总像素 921600–4624220，长短边比不超过 16。图层拆分只用 1K、1.5K、2K、auto。像素尺寸最大宽高比 16。最少像素 921600。最多像素 4624220。推荐值：1K / 1.5K / 2K / auto；推荐值不代表完整允许集合。",
    "background": "auto、transparent、opaque。transparent 要配 png，并且不能和图层拆分一起用。支持值：auto / transparent / opaque。无法识别的值按未传处理。",
    "output_format": "png 或 jpeg。图层拆分结果固定 png。支持值：png / jpeg。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 10 个。",
    "layer_decomposition": "拆图层。为 true 时 images 只能有 1 张。不传则不送。",
    "layer_decomposition_options": "子字段都空则不送。max_images 为 2–100。text_recognition 为是否识别文字。",
    "optimize_prompt_options": "mode 只接受 standard。不传则不送。",
    "safety_identifier": "最多 64 个字符。最多 64 字符。",
    "watermark": "是否加水印。不传则不送该字段。"
  },
  "ratios": [],
  "pixelOptions": [],
  "sizeValues": [
    "1K",
    "1.5K",
    "2K"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [],
  "maxReferences": 10,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1K",
        "1.5K",
        "2K",
        "auto"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "transparent",
        "opaque"
      ]
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "layer_decomposition": {
      "type": "boolean"
    },
    "layer_decomposition_options": {
      "type": "object"
    },
    "optimize_prompt_options": {
      "type": "object"
    },
    "safety_identifier": {
      "type": "string",
      "maxLength": 64
    },
    "watermark": {
      "type": "boolean"
    }
  },
  "dimensionRules": {
    "maxAspectRatio": 16,
    "minPixels": 921600,
    "maxPixels": 4624220
  }
},
  "doubao-seedream-5-5-x": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-5-x.json",
  "checkedAt": "2026-11-11T08:45:43.016Z",
  "sha256": "4c171fa145f619ab52cef6d443a99fb8e42dae58be74765c8fe7c969355727d7",
  "sourceLastReviewed": "2026-11-11",
  "intro": "Seedream 5.5 图像生成与编辑。分辨率 1K、1.5K、2K，默认 1K。",
  "fields": {
    "model": "固定传 doubao-seedream-5-5-x。",
    "prompt": "画面描述或编辑指令。1 到 8000 个字符。最少 1 字符。最多 8000 字符。",
    "n": "一次只出 1 张。最小 1。最大 1。",
    "size": "画面比例。可选 auto、1:1、1:2、1:3、2:1、2:3、3:1、3:2、3:4、4:3、4:5、5:4、9:16、9:21、16:9、21:9。省略或 auto 按 1:1。不收宽x高。推荐值：auto / 1:1 / 1:2 / 1:3 / 2:1 / 2:3 / 3:1 / 3:2 / 3:4 / 4:3 / 4:5 / 5:4 / 9:16 / 9:21 / 16:9 / 21:9；推荐值不代表完整允许集合。",
    "background": "auto（默认）、transparent 或 opaque。transparent 要配 png。支持值：auto / transparent / opaque。无法识别的值按未传处理。",
    "output_format": "png（默认）或 jpeg。transparent 背景要配 png。支持值：png / jpeg。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 10 个。",
    "resolution": "输出分辨率。1K、1.5K 或 2K，默认 1K。各档同价。支持值：1K / 1.5K / 2K。不在列表中的值会被拒绝。"
  },
  "ratios": [
    "1:1",
    "1:2",
    "1:3",
    "2:1",
    "2:3",
    "3:1",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "9:21",
    "16:9",
    "21:9"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": false,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": false,
  "qualityOptions": [],
  "maxReferences": 10,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "auto",
        "1:1",
        "1:2",
        "1:3",
        "2:1",
        "2:3",
        "3:1",
        "3:2",
        "3:4",
        "4:3",
        "4:5",
        "5:4",
        "9:16",
        "9:21",
        "16:9",
        "21:9"
      ],
      "default": "auto"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "transparent",
        "opaque"
      ],
      "default": "auto"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg"
      ],
      "default": "png"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "resolution": {
      "type": "string",
      "enum": [
        "1K",
        "1.5K",
        "2K"
      ],
      "default": "1K"
    }
  },
  "promptMinLength": 1,
  "promptMaxLength": 8000
},
  "gpt-image-2.6-sunburst-1k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-sunburst-1k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "97981b7f25cbdf3cc2ee24fc6a9c566c7eac41af06bdffea52e6f075c0f21f2a",
  "sourceLastReviewed": "2026-11-07",
  "intro": "gpt-image-2.6-sunburst-1k",
  "fields": {
    "model": "固定传 gpt-image-2.6-sunburst-1k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
    "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1",
    "3:1",
    "1:3"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1",
        "3:1",
        "1:3"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 64,
      "default": 9,
      "description": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "suggestedDefault": 9
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 2000,
      "default": 200,
      "description": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。",
      "suggestedDefault": 200
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 1048576
  }
},
  "gpt-image-2.6-flare-1k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-flare-1k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "e70485434ac8266efe84d25c3b20fc94cb63993d5bb1ae65be8b6a375683df00",
  "sourceLastReviewed": "2026-11-07",
  "intro": "gpt-image-2.6-flare-1k",
  "fields": {
    "model": "固定传 gpt-image-2.6-flare-1k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
    "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1",
    "3:1",
    "1:3"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1",
        "3:1",
        "1:3"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 3:1 / 1:3；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp） / GIF（gif）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 64,
      "default": 9,
      "description": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "suggestedDefault": 9
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 2000,
      "default": 200,
      "description": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。",
      "suggestedDefault": 200
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 1048576
  }
},

  "gpt-image-2.6": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6.json",
    "checkedAt": "2026-11-07T01:59:33.083Z",
    "sha256": "9b4d36ee5f177fe6b57a9dd19573b3afc858296b88ceb295fc26786d028fca80",
    "sourceLastReviewed": "2026-11-05",
    "intro": "gpt-image-2.6",
    "fields": {
      "model": "固定传 gpt-image-2.6。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16 / 1:3 / 3:1；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：png / jpeg / webp / gif。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "frame_count": "GIF 帧数。2–64，省略为 9。只在 output_format 为 gif 时使用。最小 2。最大 64。",
      "frame_duration_ms": "GIF 每帧毫秒。20–2000，省略为 200。只在 output_format 为 gif 时使用。最小 20。最大 2000。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16",
      "1:3",
      "3:1"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "sizeSuggestionsOnly": true,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16",
          "1:3",
          "3:1"
        ]
      },
      "background": {
        "type": "string",
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp",
          "gif"
        ]
      },
      "response_format": {
        "type": "string",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean"
      },
      "frame_count": {
        "type": "integer",
        "min": 2,
        "max": 64
      },
      "frame_duration_ms": {
        "type": "integer",
        "min": 20,
        "max": 2000
      }
    }
  },
  "gpt-image-2.6-flare-o": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-flare-o.json",
  "checkedAt": "2026-11-18T08:26:29.751Z",
  "sha256": "eb5f46751e757586c2f0ee77670bd3db446d03c55b0619dbdaf21979a55d5eb6",
  "sourceLastReviewed": "2026-11-05",
  "intro": "gpt-image-2.6-flare-o",
  "fields": {
    "model": "固定传 gpt-image-2.6-flare-o。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 10。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：auto / low / medium / high / xhigh / max。无法识别的值按未传处理。",
    "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：png / jpeg / webp / gif / svg。无法识别的值按未传处理。",
    "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
    "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：low / medium / high。不在列表中的值会被拒绝。",
    "frame_count": "GIF 帧数。2–16，省略为 9。只在 output_format 为 gif 时送出。最小 2。最大 16。",
    "frame_duration_ms": "GIF 每帧毫秒。最小 20，编码上限 655350，按 10 毫秒取整，省略为 200。只在 output_format 为 gif 时送出。最小 20。最大 655350。",
    "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
    "partial_images": "流式时先返回的局部图张数，0–3。省略为 0。gif 与 svg 不支持，这两种格式不会送出。最小 0。最大 3。",
    "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。",
    "stream": "是否流式返回。gif 与 svg 不支持，这两种格式不会送出。",
    "svg": "output_format 为 svg 时可选。n 必须为 1。不支持编辑、流式、局部图和压缩。返回的 b64_json 是 SVG 文本的 base64，响应另有 svg_usage。",
    "user": "已废弃。请改用 safety_identifier。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "16:9",
    "4:3",
    "3:4",
    "5:4",
    "4:5",
    "21:9",
    "9:21",
    "2:3",
    "9:16"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1536x864",
    "1536x1152",
    "1152x1536",
    "1280x1024",
    "1024x1280",
    "1536x656",
    "656x1536",
    "1024x1536"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "auto",
    "low",
    "medium",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 10
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "1024x1024",
        "3:2",
        "1536x1024",
        "16:9",
        "1536x864",
        "4:3",
        "1536x1152",
        "3:4",
        "1152x1536",
        "5:4",
        "1280x1024",
        "4:5",
        "1024x1280",
        "21:9",
        "1536x656",
        "9:21",
        "656x1536",
        "2:3",
        "1024x1536",
        "auto",
        "9:16"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "auto",
        "low",
        "medium",
        "high",
        "xhigh",
        "max"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif",
        "svg"
      ]
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "complexity": {
      "type": "string",
      "enum": [
        "low",
        "medium",
        "high"
      ]
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 16
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 655350
    },
    "markup": {
      "type": "string"
    },
    "partial_images": {
      "type": "integer",
      "min": 0,
      "max": 3,
      "default": 0
    },
    "safety_identifier": {
      "type": "string",
      "maxLength": 128
    },
    "stream": {
      "type": "boolean"
    },
    "svg": {
      "type": "object"
    },
    "user": {
      "type": "string"
    }
  },
  "sizeValues": []
},
  "gpt-image-2.6-sunburst-o": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.6-sunburst-o.json",
  "checkedAt": "2026-11-18T08:26:29.742Z",
  "sha256": "797bbd35d283475839654c71df3f0fc28fb45052e69b327997825d48767c1f20",
  "sourceLastReviewed": "2026-11-05",
  "intro": "gpt-image-2.6-sunburst-o",
  "fields": {
    "model": "固定传 gpt-image-2.6-sunburst-o。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 10。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：auto / low / medium / high / xhigh / max。无法识别的值按未传处理。",
    "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：png / jpeg / webp / gif / svg。无法识别的值按未传处理。",
    "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
    "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：low / medium / high。不在列表中的值会被拒绝。",
    "frame_count": "GIF 帧数。2–16，省略为 9。只在 output_format 为 gif 时送出。最小 2。最大 16。",
    "frame_duration_ms": "GIF 每帧毫秒。最小 20，编码上限 655350，按 10 毫秒取整，省略为 200。只在 output_format 为 gif 时送出。最小 20。最大 655350。",
    "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
    "partial_images": "流式时先返回的局部图张数，0–3。省略为 0。gif 与 svg 不支持，这两种格式不会送出。最小 0。最大 3。",
    "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。",
    "stream": "是否流式返回。gif 与 svg 不支持，这两种格式不会送出。",
    "svg": "output_format 为 svg 时可选。n 必须为 1。不支持编辑、流式、局部图和压缩。返回的 b64_json 是 SVG 文本的 base64，响应另有 svg_usage。",
    "user": "已废弃。请改用 safety_identifier。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "16:9",
    "4:3",
    "3:4",
    "5:4",
    "4:5",
    "21:9",
    "9:21",
    "2:3",
    "9:16"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1536x864",
    "1536x1152",
    "1152x1536",
    "1280x1024",
    "1024x1280",
    "1536x656",
    "656x1536",
    "1024x1536"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "auto",
    "low",
    "medium",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 10
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "1024x1024",
        "3:2",
        "1536x1024",
        "16:9",
        "1536x864",
        "4:3",
        "1536x1152",
        "3:4",
        "1152x1536",
        "5:4",
        "1280x1024",
        "4:5",
        "1024x1280",
        "21:9",
        "1536x656",
        "9:21",
        "656x1536",
        "2:3",
        "1024x1536",
        "auto",
        "9:16"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "auto",
        "low",
        "medium",
        "high",
        "xhigh",
        "max"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif",
        "svg"
      ]
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "complexity": {
      "type": "string",
      "enum": [
        "low",
        "medium",
        "high"
      ]
    },
    "frame_count": {
      "type": "integer",
      "min": 2,
      "max": 16
    },
    "frame_duration_ms": {
      "type": "integer",
      "min": 20,
      "max": 655350
    },
    "markup": {
      "type": "string"
    },
    "partial_images": {
      "type": "integer",
      "min": 0,
      "max": 3,
      "default": 0
    },
    "safety_identifier": {
      "type": "string",
      "maxLength": 128
    },
    "stream": {
      "type": "boolean"
    },
    "svg": {
      "type": "object"
    },
    "user": {
      "type": "string"
    }
  },
  "sizeValues": []
},
  "doubao-seedream-5-0-lite-x": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-0-lite-x.json",
    "checkedAt": "2026-11-07T01:59:33.362Z",
    "sha256": "88821bb16552caa10931c7ce45689750336bab397d4fffa2d036fe2a851f1688",
    "sourceLastReviewed": "2026-11-03",
    "intro": "Seedream 5.0 Lite 图像生成与编辑，可选 2K、3K、4K。",
    "fields": {
      "model": "固定传 doubao-seedream-5-0-lite-x。",
      "prompt": "画面描述或编辑指令。1 到 32000 个字符。最少 1 字符。最多 32000 字符。",
      "n": "一次只出 1 张。最小 1。最大 1。",
      "size": "画面比例，或 WIDTHxHEIGHT。可选 auto、1:1、2:3、3:2、3:4、4:3、9:16、16:9、21:9。省略或 auto 按 1:1。像素会收成这些比例，不保证精确像素。推荐值：auto / 1:1 / 2:3 / 3:2 / 3:4 / 4:3 / 9:16 / 16:9 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 14 个。",
      "resolution": "输出分辨率。2K、3K 或 4K，默认 2K。各档同价。支持值：2K / 3K / 4K。不在列表中的值会被拒绝。"
    },
    "ratios": [
      "1:1",
      "2:3",
      "3:2",
      "3:4",
      "4:3",
      "9:16",
      "16:9",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "sizeSuggestionsOnly": true,
    "qualityOptions": [],
    "maxReferences": 14,
    "editing": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "suggestions": [
          "auto",
          "1:1",
          "2:3",
          "3:2",
          "3:4",
          "4:3",
          "9:16",
          "16:9",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean"
      },
      "resolution": {
        "type": "string",
        "enum": [
          "2K",
          "3K",
          "4K"
        ],
        "default": "2K"
      }
    },
    "promptMinLength": 1,
    "promptMaxLength": 32000
  },
  "doubao-seedream-5-0-pro-x": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-0-pro-x.json",
    "checkedAt": "2026-11-07T01:59:33.086Z",
    "sha256": "eb01a3b336c714d9004b8094cc8159c9b31aad43ba2b34800ae0220907374519",
    "sourceLastReviewed": "2026-11-03",
    "intro": "Seedream 5.0 Pro 图像生成与编辑，可选 1K、2K。",
    "fields": {
      "model": "固定传 doubao-seedream-5-0-pro-x。",
      "prompt": "画面描述或编辑指令。1 到 32000 个字符。最少 1 字符。最多 32000 字符。",
      "n": "一次只出 1 张。最小 1。最大 1。",
      "size": "画面比例，或 WIDTHxHEIGHT。可选 auto、1:1、2:3、3:2、3:4、4:3、9:16、16:9、21:9。省略或 auto 按 1:1。像素会收成这些比例，不保证精确像素。推荐值：auto / 1:1 / 2:3 / 3:2 / 3:4 / 4:3 / 9:16 / 16:9 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 10 个。",
      "resolution": "输出分辨率。1K 或 2K，默认 2K。各档同价。支持值：1K / 2K。不在列表中的值会被拒绝。"
    },
    "ratios": [
      "1:1",
      "2:3",
      "3:2",
      "3:4",
      "4:3",
      "9:16",
      "16:9",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "sizeSuggestionsOnly": true,
    "qualityOptions": [],
    "maxReferences": 10,
    "editing": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "suggestions": [
          "auto",
          "1:1",
          "2:3",
          "3:2",
          "3:4",
          "4:3",
          "9:16",
          "16:9",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean"
      },
      "resolution": {
        "type": "string",
        "enum": [
          "1K",
          "2K"
        ],
        "default": "2K"
      }
    },
    "promptMinLength": 1,
    "promptMaxLength": 32000
  },
  "mu1-muse-image": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/mu1-muse-image.json",
    "checkedAt": "2026-12-14T23:27:37Z",
    "sha256": "313b9ddc1ec85b917c8e4d6982319e8a8182c18bb62e1463c7a806f875c4a99d",
    "sourceLastReviewed": "2026-11-01",
    "intro": "文生图或用最多 4 张参考图改图。每次 1 张，size 填比例，返回原生尺寸。",
    "fields": {
      "model": "固定传 mu1-muse-image。",
      "prompt": "生成内容的描述。",
      "n": "一次一张。不传也是 1。最小 1。最大 1。",
      "size": "画幅比例，填 1:1 这种比例，不要填像素。1:1 约 1600×1600，16:9 约 2048×1152，9:16 约 1152×2048。按原生尺寸返回，不会再放大。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3；推荐值不代表完整允许集合。",
      "output_format": "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 4 个。",
      "negative_prompt": "不要出现在画面里的内容，和 prompt 分开写。例如 blurry, watermark, extra fingers, text。",
      "seed": "整数。相同提示词、画幅和种子更容易得到接近的构图。不传则每次重新随机。",
      "style": "风格指令，自由文本，不是封闭列表。例如 photorealistic 写实、anime 动漫、cinematic 电影、3d、vivid 鲜艳、natural 自然。不传则只按提示词。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3"
    ],
    "pixelOptions": [],
    "customPixels": false,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "sizeSuggestionsOnly": true,
    "qualityOptions": [],
    "maxReferences": 4,
    "editing": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "suggestions": [
          "1:1",
          "16:9",
          "9:16",
          "4:3",
          "3:4",
          "3:2",
          "2:3"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。"
      },
      "negative_prompt": {
        "type": "string"
      },
      "seed": {
        "type": "integer"
      },
      "style": {
        "type": "string"
      }
    }
  },
  "gpt-image-2": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.json",
    "checkedAt": "2026-12-14T23:27:22Z",
    "sha256": "2e0ac1e7f5c051380e8199c8ad8290f7de2100cceab4d56a81cc751281b0f25a",
    "intro": "gpt-image-2",
    "fields": {
      "model": "固定传 gpt-image-2。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：自动（auto） / 低（low）。无法识别的值按未传处理。",
      "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：低（low） / 中（medium） / 高（high）。不在列表中的值会被拒绝。",
      "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
      "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-02",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "output_compression": {
        "type": "integer",
        "min": 0,
        "max": 100
      },
      "moderation": {
        "type": "string",
        "enum": [
          "auto",
          "low"
        ]
      },
      "complexity": {
        "type": "string",
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "markup": {
        "type": "string"
      },
      "safety_identifier": {
        "type": "string",
        "maxLength": 128
      }
    }
  },
  "gpt-image-2-1k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2-1k.json",
    "checkedAt": "2026-12-06T08:00:00Z",
    "sha256": "0ce1e434005713043961a7d4d34dd53c41204fc2985a4c649a11f910af86862a",
    "intro": "gpt-image-2-1k",
    "fields": {
      "model": "固定传 gpt-image-2-1k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 1:3 / 3:1；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。"
    },
    "ratios": [
      "1:1",
      "5:4",
      "7:6",
      "9:16",
      "21:9",
      "9:21",
      "16:9",
      "3:2",
      "4:3",
      "4:5",
      "3:4",
      "2:3",
      "1:2",
      "2:1",
      "1:3",
      "3:1"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "medium",
      "low",
      "high",
      "xhigh",
      "max"
    ],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-15",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 1:3 / 3:1；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "5:4",
          "7:6",
          "9:16",
          "21:9",
          "9:21",
          "16:9",
          "3:2",
          "4:3",
          "4:5",
          "3:4",
          "2:3",
          "1:2",
          "2:1",
          "1:3",
          "3:1"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "medium",
          "low",
          "high",
          "xhigh",
          "max"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "step": 16,
      "maxSide": 3840,
      "maxAspectRatio": 3,
      "minPixels": 655360,
      "maxPixels": 1048576
    }
  },
  "gpt-image-2-2k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2-2k.json",
    "checkedAt": "2026-12-06T08:00:00Z",
    "sha256": "425bd760c5c429a922f34d348963e050141c2226c541578b1f77f3c1ffe0ab34",
    "intro": "gpt-image-2-2k",
    "fields": {
      "model": "固定传 gpt-image-2-2k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 1:3 / 3:1 / 21:9；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。"
    },
    "ratios": [
      "1:1",
      "5:4",
      "7:6",
      "9:16",
      "9:21",
      "16:9",
      "3:2",
      "4:3",
      "4:5",
      "3:4",
      "2:3",
      "1:2",
      "2:1",
      "1:3",
      "3:1",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "medium",
      "low",
      "high",
      "xhigh",
      "max"
    ],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-15",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 1:3 / 3:1 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "5:4",
          "7:6",
          "9:16",
          "9:21",
          "16:9",
          "3:2",
          "4:3",
          "4:5",
          "3:4",
          "2:3",
          "1:2",
          "2:1",
          "1:3",
          "3:1",
          "21:9"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "medium",
          "low",
          "high",
          "xhigh",
          "max"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "step": 16,
      "maxSide": 3840,
      "maxAspectRatio": 3,
      "minPixels": 655360,
      "maxPixels": 4194304
    }
  },
  "gpt-image-2-4k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2-4k.json",
    "checkedAt": "2026-12-06T08:00:00Z",
    "sha256": "693235c3425599d71f2db0d65b14f35b294249d8656365531bd96234b1e2ed5d",
    "intro": "gpt-image-2-4k",
    "fields": {
      "model": "固定传 gpt-image-2-4k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 1:3 / 3:1；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。"
    },
    "ratios": [
      "1:1",
      "5:4",
      "7:6",
      "9:16",
      "21:9",
      "9:21",
      "16:9",
      "3:2",
      "4:3",
      "4:5",
      "3:4",
      "2:3",
      "1:2",
      "2:1",
      "1:3",
      "3:1"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "medium",
      "low",
      "high",
      "xhigh",
      "max"
    ],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-15",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1 / 1:3 / 3:1；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "5:4",
          "7:6",
          "9:16",
          "21:9",
          "9:21",
          "16:9",
          "3:2",
          "4:3",
          "4:5",
          "3:4",
          "2:3",
          "1:2",
          "2:1",
          "1:3",
          "3:1"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "medium",
          "low",
          "high",
          "xhigh",
          "max"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "step": 16,
      "maxSide": 3840,
      "maxAspectRatio": 3,
      "minPixels": 655360,
      "maxPixels": 8294400
    }
  },
  "gpt-image-2-x": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2-x.json",
    "checkedAt": "2026-10-28T06:15:37.441Z",
    "sha256": "f18a5e9539fd0337b115150f352790de5627bfa08857b1d3cd8317e1a5612924",
    "intro": "gpt-image-2-x",
    "fields": {
      "model": "固定传 gpt-image-2-x。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "tier": "选择生成档位。支持值：web / 1k / 2k / 4k。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "medium",
      "low",
      "high",
      "xhigh",
      "max"
    ],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "medium",
          "low",
          "high",
          "xhigh",
          "max"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "tier": {
        "type": "string",
        "description": "选择生成档位。支持值：web / 1k / 2k / 4k。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "web",
          "1k",
          "2k",
          "4k"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gpt-image-2.5": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5.json",
    "checkedAt": "2026-12-14T23:27:22Z",
    "sha256": "359f4e64b950f78622851edaaa844ca52547d4dad1fec030e0b12106d80644a6",
    "intro": "gpt-image-2.5",
    "fields": {
      "model": "固定传 gpt-image-2.5。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：自动（auto） / 低（low）。无法识别的值按未传处理。",
      "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：低（low） / 中（medium） / 高（high）。不在列表中的值会被拒绝。",
      "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
      "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-09",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "output_compression": {
        "type": "integer",
        "min": 0,
        "max": 100
      },
      "moderation": {
        "type": "string",
        "enum": [
          "auto",
          "low"
        ]
      },
      "complexity": {
        "type": "string",
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "markup": {
        "type": "string"
      },
      "safety_identifier": {
        "type": "string",
        "maxLength": 128
      }
    }
  },
  "gpt-image-2.5-flare": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-flare.json",
    "checkedAt": "2026-12-14T23:27:22Z",
    "sha256": "598392f3eb6cfa7ac1223f637a6549bb73420c4a3a30912b36fd31003bf16936",
    "intro": "gpt-image-2.5-flare",
    "fields": {
      "model": "固定传 gpt-image-2.5-flare。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：自动（auto） / 低（low）。无法识别的值按未传处理。",
      "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：低（low） / 中（medium） / 高（high）。不在列表中的值会被拒绝。",
      "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
      "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-09",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "output_compression": {
        "type": "integer",
        "min": 0,
        "max": 100
      },
      "moderation": {
        "type": "string",
        "enum": [
          "auto",
          "low"
        ]
      },
      "complexity": {
        "type": "string",
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "markup": {
        "type": "string"
      },
      "safety_identifier": {
        "type": "string",
        "maxLength": 128
      }
    }
  },
  "gpt-image-2.5-flare-1k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-flare-1k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "95fece9f982b6911a8cf29ae67fe57b263981d834c93a5ca1e07c4ab6f57b461",
  "sourceLastReviewed": "2026-09-29",
  "intro": "gpt-image-2.5-flare-1k",
  "fields": {
    "model": "固定传 gpt-image-2.5-flare-1k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 1048576
  }
},
  "gpt-image-2.5-flare-2k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-flare-2k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "4f6c2ab40077f4d68f03edc855678d0d7d53c88fe272cd2213bf7a412f3dc73d",
  "sourceLastReviewed": "2026-09-29",
  "intro": "gpt-image-2.5-flare-2k",
  "fields": {
    "model": "固定传 gpt-image-2.5-flare-2k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 4194304
  }
},
  "gpt-image-2.5-flare-4k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-flare-4k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "c32cd2a6f43b35dffa39f81f050425a151a3a4e78eebe65f26be9c6494325874",
  "sourceLastReviewed": "2026-09-29",
  "intro": "gpt-image-2.5-flare-4k",
  "fields": {
    "model": "固定传 gpt-image-2.5-flare-4k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  }
},
  "gpt-image-2.5-sunburst": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-sunburst.json",
    "checkedAt": "2026-12-14T23:27:23Z",
    "sha256": "e1b0493bd374ae1644c72d6bf0a261c3bd583e41afcbcf29ac84e3f3e44742be",
    "intro": "gpt-image-2.5-sunburst",
    "fields": {
      "model": "固定传 gpt-image-2.5-sunburst。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
      "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
      "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：自动（auto） / 低（low）。无法识别的值按未传处理。",
      "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：低（low） / 中（medium） / 高（high）。不在列表中的值会被拒绝。",
      "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
      "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-09",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      },
      "output_format": {
        "type": "string",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "output_compression": {
        "type": "integer",
        "min": 0,
        "max": 100
      },
      "moderation": {
        "type": "string",
        "enum": [
          "auto",
          "low"
        ]
      },
      "complexity": {
        "type": "string",
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "markup": {
        "type": "string"
      },
      "safety_identifier": {
        "type": "string",
        "maxLength": 128
      }
    }
  },
  "gpt-image-2.5-sunburst-1k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-sunburst-1k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "8b3257e413003415c4451eb28178e73c33c122abdc49f98753596df9bd912313",
  "sourceLastReviewed": "2026-09-29",
  "intro": "gpt-image-2.5-sunburst-1k",
  "fields": {
    "model": "固定传 gpt-image-2.5-sunburst-1k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 1048576。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 1048576
  }
},
  "gpt-image-2.5-sunburst-2k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-sunburst-2k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "7407370b64377609d1505350e9415280467a0bd648d792d4a254b223a79a3847",
  "sourceLastReviewed": "2026-09-29",
  "intro": "gpt-image-2.5-sunburst-2k",
  "fields": {
    "model": "固定传 gpt-image-2.5-sunburst-2k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 4194304。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 4194304
  }
},
  "gpt-image-2.5-sunburst-4k": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-sunburst-4k.json",
  "checkedAt": "2026-12-06T08:00:00Z",
  "sha256": "dbfe569da4336e054df187e37f0e81e55727785f0ad43eff4a8af3e45c1cb1b8",
  "sourceLastReviewed": "2026-09-29",
  "intro": "gpt-image-2.5-sunburst-4k",
  "fields": {
    "model": "固定传 gpt-image-2.5-sunburst-4k。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。",
    "background": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。"
  },
  "ratios": [
    "1:1",
    "5:4",
    "7:6",
    "9:16",
    "21:9",
    "9:21",
    "16:9",
    "3:2",
    "4:3",
    "4:5",
    "3:4",
    "2:3",
    "1:2",
    "2:1"
  ],
  "pixelOptions": [],
  "sizeValues": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "sizeSuggestionsOnly": true,
  "qualityOptions": [
    "medium",
    "low",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1,
      "description": "生成张数。最小 1。最大 1。"
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "5:4",
        "7:6",
        "9:16",
        "21:9",
        "9:21",
        "16:9",
        "3:2",
        "4:3",
        "4:5",
        "3:4",
        "2:3",
        "1:2",
        "2:1"
      ],
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 8294400。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3 / 1:2 / 2:1；推荐值不代表完整允许集合。"
    },
    "quality": {
      "type": "string",
      "enum": [
        "medium",
        "low",
        "high",
        "xhigh",
        "max"
      ],
      "description": "输出质量。支持值：中（默认）（medium） / 低（low） / 高（high） / 超高（xhigh） / 最高（max）。无法识别的值按未传处理。"
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ],
      "description": "背景类型。支持值：自动（auto） / 不透明（opaque） / 透明（transparent）。无法识别的值按未传处理。"
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ],
      "description": "输出图片格式。支持值：PNG（png） / JPEG（jpeg） / WEBP（webp）。无法识别的值按未传处理。"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ],
      "description": "url 返回结果地址，b64_json 返回 Base64。"
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  },
  "dimensionRules": {
    "step": 16,
    "maxSide": 3840,
    "maxAspectRatio": 3,
    "minPixels": 655360,
    "maxPixels": 8294400
  }
},
  "gpt-image-2.5-x": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-x.json",
    "checkedAt": "2026-10-28T06:15:37.649Z",
    "sha256": "709f40934ea87f86cae2bf716928952e5c27aa73c39c796797466bcb7d0c736f",
    "intro": "gpt-image-2.5-x",
    "fields": {
      "model": "固定传 gpt-image-2.5-x。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "tier": "选择生成档位。支持值：web / 1k / 2k / 4k。无法识别的值按未传处理。",
      "series": "选择生成档位。支持值：flare / sunburst。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "medium",
      "low",
      "high",
      "xhigh",
      "max"
    ],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-29",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "medium",
          "low",
          "high",
          "xhigh",
          "max"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "tier": {
        "type": "string",
        "description": "选择生成档位。支持值：web / 1k / 2k / 4k。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "web",
          "1k",
          "2k",
          "4k"
        ]
      },
      "series": {
        "type": "string",
        "description": "选择生成档位。支持值：flare / sunburst。无法识别的值按未传处理。",
        "required": true,
        "enum": [
          "flare",
          "sunburst"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gpt-image-2-o": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2-o.json",
    "checkedAt": "2026-10-28T06:15:56.913Z",
    "sha256": "a92089b826e3f84898a7c42b6d20245f8e3ece45008728e1fc5152be7b88b54f",
    "intro": "gpt-image-2-o",
    "fields": {
      "model": "固定传 gpt-image-2-o。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：auto / low / medium / high / xhigh / max。无法识别的值按未传处理。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "16:9",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "21:9",
      "9:21",
      "2:3",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1536x864",
      "1536x1152",
      "1152x1536",
      "1280x1024",
      "1024x1280",
      "1536x656",
      "656x1536",
      "1024x1536"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "auto",
      "low",
      "medium",
      "high",
      "xhigh",
      "max"
    ],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-21",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "16:9",
          "1536x864",
          "4:3",
          "1536x1152",
          "3:4",
          "1152x1536",
          "5:4",
          "1280x1024",
          "4:5",
          "1024x1280",
          "21:9",
          "1536x656",
          "9:21",
          "656x1536",
          "2:3",
          "1024x1536",
          "auto",
          "9:16"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：auto / low / medium / high / xhigh / max。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "low",
          "medium",
          "high",
          "xhigh",
          "max"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gpt-image-2.5-flare-o": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-flare-o.json",
  "checkedAt": "2026-11-18T08:26:25.447Z",
  "sha256": "478eb352a5ae366015675fa7f1ebcb132ac16a19e76d1de373b7c0cfff600111",
  "intro": "gpt-image-2.5-flare-o",
  "fields": {
    "model": "固定传 gpt-image-2.5-flare-o。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 10。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：auto / low / medium / high / xhigh / max。无法识别的值按未传处理。",
    "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
    "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
    "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：low / medium / high。不在列表中的值会被拒绝。",
    "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
    "partial_images": "流式时先返回的局部图张数，0–3。省略为 0。gif 与 svg 不支持，这两种格式不会送出。最小 0。最大 3。",
    "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。",
    "stream": "是否流式返回。gif 与 svg 不支持，这两种格式不会送出。",
    "user": "已废弃。请改用 safety_identifier。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "16:9",
    "4:3",
    "3:4",
    "5:4",
    "4:5",
    "21:9",
    "9:21",
    "2:3",
    "9:16"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1536x864",
    "1536x1152",
    "1152x1536",
    "1280x1024",
    "1024x1280",
    "1536x656",
    "656x1536",
    "1024x1536"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "qualityOptions": [
    "auto",
    "low",
    "medium",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "sourceLastReviewed": "2026-09-21",
  "sizeSuggestionsOnly": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 10
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "1024x1024",
        "3:2",
        "1536x1024",
        "16:9",
        "1536x864",
        "4:3",
        "1536x1152",
        "3:4",
        "1152x1536",
        "5:4",
        "1280x1024",
        "4:5",
        "1024x1280",
        "21:9",
        "1536x656",
        "9:21",
        "656x1536",
        "2:3",
        "1024x1536",
        "auto",
        "9:16"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "auto",
        "low",
        "medium",
        "high",
        "xhigh",
        "max"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ]
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "complexity": {
      "type": "string",
      "enum": [
        "low",
        "medium",
        "high"
      ]
    },
    "markup": {
      "type": "string"
    },
    "partial_images": {
      "type": "integer",
      "min": 0,
      "max": 3,
      "default": 0
    },
    "safety_identifier": {
      "type": "string",
      "maxLength": 128
    },
    "stream": {
      "type": "boolean"
    },
    "user": {
      "type": "string"
    }
  },
  "sizeValues": []
},
  "gpt-image-2.5-sunburst-o": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-sunburst-o.json",
  "checkedAt": "2026-11-18T08:26:25.416Z",
  "sha256": "76f273b0d68c4d59e2bc2ac7df6e752ef269d4ac1687dacf1cafa93c33caaed5",
  "intro": "gpt-image-2.5-sunburst-o",
  "fields": {
    "model": "固定传 gpt-image-2.5-sunburst-o。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 10。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 16:9 / 1536x864 / 4:3 / 1536x1152 / 3:4 / 1152x1536 / 5:4 / 1280x1024 / 4:5 / 1024x1280 / 21:9 / 1536x656 / 9:21 / 656x1536 / 2:3 / 1024x1536 / auto / 9:16；推荐值不代表完整允许集合。",
    "quality": "输出质量。支持值：auto / low / medium / high / xhigh / max。无法识别的值按未传处理。",
    "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
    "output_format": "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
    "output_compression": "仅 jpeg / webp 可低于 100。png 必须为 100。最小 0。最大 100。",
    "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 16 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    "complexity": "构图规划，不另收费。省略时用该模型默认。画面细节仍由 quality 管。SVG 时这项管参考图，与作者 reasoning.effort 分开。支持值：low / medium / high。不在列表中的值会被拒绝。",
    "markup": "编辑时叠在第一张参考图上的透明 PNG，尺寸须相同。传 HTTPS URL，或用 multipart 文件字段 markup。不能和蒙版同时使用。只在编辑请求送出。",
    "partial_images": "流式时先返回的局部图张数，0–3。省略为 0。gif 与 svg 不支持，这两种格式不会送出。最小 0。最大 3。",
    "safety_identifier": "终端用户标识，最长 128 字符。最多 128 字符。",
    "stream": "是否流式返回。gif 与 svg 不支持，这两种格式不会送出。",
    "user": "已废弃。请改用 safety_identifier。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "16:9",
    "4:3",
    "3:4",
    "5:4",
    "4:5",
    "21:9",
    "9:21",
    "2:3",
    "9:16"
  ],
  "pixelOptions": [
    "1024x1024",
    "1536x1024",
    "1536x864",
    "1536x1152",
    "1152x1536",
    "1280x1024",
    "1024x1280",
    "1536x656",
    "656x1536",
    "1024x1536"
  ],
  "customPixels": true,
  "autoSize": true,
  "omitSizeAutomatic": true,
  "qualityOptions": [
    "auto",
    "low",
    "medium",
    "high",
    "xhigh",
    "max"
  ],
  "maxReferences": 16,
  "editing": true,
  "sourceLastReviewed": "2026-09-21",
  "sizeSuggestionsOnly": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 10
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1:1",
        "1024x1024",
        "3:2",
        "1536x1024",
        "16:9",
        "1536x864",
        "4:3",
        "1536x1152",
        "3:4",
        "1152x1536",
        "5:4",
        "1280x1024",
        "4:5",
        "1024x1280",
        "21:9",
        "1536x656",
        "9:21",
        "656x1536",
        "2:3",
        "1024x1536",
        "auto",
        "9:16"
      ]
    },
    "quality": {
      "type": "string",
      "enum": [
        "auto",
        "low",
        "medium",
        "high",
        "xhigh",
        "max"
      ]
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "output_format": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp"
      ]
    },
    "output_compression": {
      "type": "integer",
      "min": 0,
      "max": 100
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    },
    "complexity": {
      "type": "string",
      "enum": [
        "low",
        "medium",
        "high"
      ]
    },
    "markup": {
      "type": "string"
    },
    "partial_images": {
      "type": "integer",
      "min": 0,
      "max": 3,
      "default": 0
    },
    "safety_identifier": {
      "type": "string",
      "maxLength": 128
    },
    "stream": {
      "type": "boolean"
    },
    "user": {
      "type": "string"
    }
  },
  "sizeValues": []
},
  "nano-banana-pro": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana-pro.json",
    "checkedAt": "2026-10-10T00:16:08.337Z",
    "sha256": "e40a05a69e21bd5f0a81c600414c8e876e0f84fd34699158a0cc4645b09ca8e0",
    "intro": "nano-banana-pro；张数 1；quality 可选 1k / 2k / 4k；参考图一张或多张；不支持蒙版。",
    "fields": {
      "model": "固定传 nano-banana-pro。",
      "prompt": "图像描述。",
      "n": "张数，只能为 1。",
      "size": "比例 1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 5:4 / 4:5 / 21:9。",
      "quality": "清晰度档，可选 1k / 2k / 4k。不要另传 image_size。",
      "response_format": "推荐 url，结果为第一方 HTTPS 地址。",
      "async": "true 时按创建端点轮询；省略或 false 为同步等待。",
      "images": "编辑请求的参考图 HTTPS URL 数组，一张或多张。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "5:4",
      "4:5",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": false,
    "autoSize": false,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "1k",
      "2k",
      "4k"
    ],
    "editing": true
  },
  "nano-banana-pro-1k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana-pro-1k.json",
    "checkedAt": "2026-10-18T00:34:32.988Z",
    "sha256": "c6cf61d30cf4e3d082ff35213660ae71781946b7bf3c21c3f15918b823470a63",
    "intro": "nano-banana-pro-1k",
    "fields": {
      "model": "固定传 nano-banana-pro-1k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 1024。推荐值：1:1 / 9:16 / 21:9 / 16:9 / 3:2 / 4:3 / 3:4 / 2:3；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "9:16",
      "21:9",
      "16:9",
      "3:2",
      "4:3",
      "3:4",
      "2:3"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 1024。推荐值：1:1 / 9:16 / 21:9 / 16:9 / 3:2 / 4:3 / 3:4 / 2:3；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "9:16",
          "21:9",
          "16:9",
          "3:2",
          "4:3",
          "3:4",
          "2:3"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "maxSide": 1024
    }
  },
  "nano-banana-pro-2k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana-pro-2k.json",
    "checkedAt": "2026-10-18T00:34:33.016Z",
    "sha256": "0ba285b859475ce8f51dbfa2dbcea33f0762c1ece95ad8fd49c8a4ce1bcfb044",
    "intro": "nano-banana-pro-2k",
    "fields": {
      "model": "固定传 nano-banana-pro-2k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 2048。最长边至少 1025。推荐值：1:1 / 9:16 / 21:9 / 16:9 / 3:2 / 4:3 / 3:4 / 2:3；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "9:16",
      "21:9",
      "16:9",
      "3:2",
      "4:3",
      "3:4",
      "2:3"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 2048。最长边至少 1025。推荐值：1:1 / 9:16 / 21:9 / 16:9 / 3:2 / 4:3 / 3:4 / 2:3；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "9:16",
          "21:9",
          "16:9",
          "3:2",
          "4:3",
          "3:4",
          "2:3"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "maxSide": 2048,
      "minLongestEdge": 1025
    }
  },
  "nano-banana-pro-4k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana-pro-4k.json",
    "checkedAt": "2026-10-18T00:34:33.114Z",
    "sha256": "5607e23d19f367602187dde74de7bf9efa6a3ceb9cf4aa7bd204e5ce3bb41b94",
    "intro": "nano-banana-pro-4k",
    "fields": {
      "model": "固定传 nano-banana-pro-4k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。最长边至少 2049。推荐值：1:1 / 9:16 / 21:9 / 16:9 / 3:2 / 4:3 / 3:4 / 2:3；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "9:16",
      "21:9",
      "16:9",
      "3:2",
      "4:3",
      "3:4",
      "2:3"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。最长边至少 2049。推荐值：1:1 / 9:16 / 21:9 / 16:9 / 3:2 / 4:3 / 3:4 / 2:3；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "9:16",
          "21:9",
          "16:9",
          "3:2",
          "4:3",
          "3:4",
          "2:3"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "minLongestEdge": 2049
    }
  },
  "gemini-3-pro-image-preview": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gemini-3-pro-image-preview.json",
    "checkedAt": "2026-10-13T00:53:56.876Z",
    "sha256": "e185aaa695781e20ce573eb7817a4004c093e246fe556a5258f7f87be15a45cc",
    "intro": "gemini-3-pro-image-preview",
    "fields": {
      "model": "固定传 gemini-3-pro-image-preview。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / auto；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "5:4",
      "4:5",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "1k",
      "2k",
      "4k"
    ],
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "maxReferences": 9,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / auto；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "16:9",
          "9:16",
          "4:3",
          "3:4",
          "3:2",
          "2:3",
          "5:4",
          "4:5",
          "21:9",
          "auto"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "1k",
          "2k",
          "4k"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "nano-banana2-1k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana2-1k.json",
    "checkedAt": "2026-10-18T00:34:33.128Z",
    "sha256": "4713d4ddb277528c34758e064217251bc39a02b00eb9697f2fe949fc3184f1db",
    "intro": "nano-banana2-1k",
    "fields": {
      "model": "固定传 nano-banana2-1k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 1024。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "3:2",
      "2:3",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 1024。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "4:3",
          "3:4",
          "16:9",
          "9:16",
          "3:2",
          "2:3",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "maxSide": 1024
    }
  },
  "nano-banana2-2k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana2-2k.json",
    "checkedAt": "2026-10-18T00:34:33.214Z",
    "sha256": "5242f3c66aefe5fe73be647bb098f9f6ac62b0eafa87d43e0a38f99e4b067778",
    "intro": "nano-banana2-2k",
    "fields": {
      "model": "固定传 nano-banana2-2k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 2048。最长边至少 1025。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "3:2",
      "2:3",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 9,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。最长边 2048。最长边至少 1025。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "4:3",
          "3:4",
          "16:9",
          "9:16",
          "3:2",
          "2:3",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "maxSide": 2048,
      "minLongestEdge": 1025
    }
  },
  "nano-banana2-4k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/nano-banana2-4k.json",
    "checkedAt": "2026-10-18T00:34:33.234Z",
    "sha256": "1287cfe2d5521e171dff2be8421fcaa67aec8463296f14348988369b56911f6c",
    "intro": "nano-banana2-4k",
    "fields": {
      "model": "固定传 nano-banana2-4k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。最长边至少 2049。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 16 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "3:2",
      "2:3",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 16,
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。最长边至少 2049。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "4:3",
          "3:4",
          "16:9",
          "9:16",
          "3:2",
          "2:3",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    },
    "dimensionRules": {
      "minLongestEdge": 2049
    }
  },
  "gemini-3.1-flash-image-preview": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gemini-3.1-flash-image-preview.json",
    "checkedAt": "2026-10-13T00:54:01.488Z",
    "sha256": "8464c0e53ed0e45be2883b1063082873b1febc94cbfb80e1af032a604f3bbfa4",
    "intro": "gemini-3.1-flash-image-preview",
    "fields": {
      "model": "固定传 gemini-3.1-flash-image-preview。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / 8:1 / 8:1 / 4:1 / 4:1 / 1:4 / 1:4 / 1:8 / 1:8 / auto；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 9 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "5:4",
      "4:5",
      "21:9",
      "8:1",
      "4:1",
      "1:4",
      "1:8"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "1k",
      "2k",
      "4k"
    ],
    "editing": true,
    "sourceLastReviewed": "2026-09-26",
    "maxReferences": 9,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / 8:1 / 8:1 / 4:1 / 4:1 / 1:4 / 1:4 / 1:8 / 1:8 / auto；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "16:9",
          "9:16",
          "4:3",
          "3:4",
          "3:2",
          "2:3",
          "5:4",
          "4:5",
          "21:9",
          "8:1",
          "4:1",
          "1:4",
          "1:8",
          "auto"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "1k",
          "2k",
          "4k"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gemini-nano-banana-3": {
    sourceUrl: "https://direct-api.cangyuansuanli.cn/docs-static/models/gemini-nano-banana-3.json",
    checkedAt: "2026-12-14T23:27:25Z", sourceLastReviewed: "2026-12-15",
    sha256: "64510d31e518d3e259615f40a9902ecd27ec82cb22f6492f54d208fba3ced7b3",
    intro: "Banana 3 支持生成、参考图编辑、透明背景和图层拆分。开启拆分后按实际交付的层数计费。",
    fields: {
      model: "gemini-nano-banana-3", prompt: "描述画面。", n: "一次只生成 1 张。",
      size: "可填写宽高比、宽x高或 auto。",
      quality: "1k、2k、4k 或 8k。",
      background: "透明背景返回带 alpha 通道的 PNG。",
      layer: "按提示词拆分图层，按实际交付层数计费。", layer_max_count: "最多交付 1 至 6 层，默认 4 层。",
      thinking_level: "建议使用 minimal、medium 或 high，默认 minimal。也可以填写其他强度。",
      response_format: "url 返回链接，b64_json 返回 Base64。", async: "开启后返回任务编号，关闭后同步等待。",
      images: "最多 14 张 HTTPS 参考图，PNG、JPEG 或 WebP，每张不超过 35 MB。",
    },
    ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "8:1", "4:1", "1:4", "1:8"],
    sizeSuggestionsOnly: true, pixelOptions: [], customPixels: true, autoSize: true, omitSizeAutomatic: false,
    qualityOptions: ["1k", "2k", "4k", "8k"], maxReferences: 14, editing: true,
    parameterRules: {
      n: { type: "integer", min: 1, max: 1 }, quality: { type: "string", enum: ["1k", "2k", "4k", "8k"] },
      background: { type: "string", enum: ["auto", "opaque", "transparent"] }, layer: { type: "boolean", default: false },
      layer_max_count: { type: "integer", min: 1, max: 6, default: 4 },
      thinking_level: { type: "string", suggestions: ["minimal", "medium", "high"], default: "minimal" },
      response_format: { type: "string", enum: ["url", "b64_json"] }, async: { type: "boolean" },
    },
  },
  "gemini-nano-banana-2.1": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gemini-nano-banana-2.1.json",
    "checkedAt": "2026-10-13T00:54:04.553Z",
    "sha256": "e193919067ce449fa526d793f7f765bc4baf67c3b23583192c9e94240468a2b9",
    "intro": "gemini-nano-banana-2.1",
    "fields": {
      "model": "固定传 gemini-nano-banana-2.1。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / auto；推荐值不代表完整允许集合。",
      "quality": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 14 个。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "5:4",
      "4:5",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "1k",
      "2k",
      "4k"
    ],
    "maxReferences": 14,
    "editing": true,
    "referenceDimensions": [
      {
        "resolution": "1k",
        "aspectRatio": "1:1",
        "width": 1024,
        "height": 1024
      },
      {
        "resolution": "2k",
        "aspectRatio": "1:1",
        "width": 2048,
        "height": 2048
      },
      {
        "resolution": "4k",
        "aspectRatio": "1:1",
        "width": 4096,
        "height": 4096
      },
      {
        "resolution": "1k",
        "aspectRatio": "2:3",
        "width": 848,
        "height": 1264
      },
      {
        "resolution": "2k",
        "aspectRatio": "2:3",
        "width": 1696,
        "height": 2528
      },
      {
        "resolution": "4k",
        "aspectRatio": "2:3",
        "width": 3392,
        "height": 5056
      },
      {
        "resolution": "1k",
        "aspectRatio": "3:2",
        "width": 1264,
        "height": 848
      },
      {
        "resolution": "2k",
        "aspectRatio": "3:2",
        "width": 2528,
        "height": 1696
      },
      {
        "resolution": "4k",
        "aspectRatio": "3:2",
        "width": 5056,
        "height": 3392
      },
      {
        "resolution": "1k",
        "aspectRatio": "3:4",
        "width": 896,
        "height": 1200
      },
      {
        "resolution": "2k",
        "aspectRatio": "3:4",
        "width": 1792,
        "height": 2400
      },
      {
        "resolution": "4k",
        "aspectRatio": "3:4",
        "width": 3584,
        "height": 4800
      },
      {
        "resolution": "1k",
        "aspectRatio": "4:3",
        "width": 1200,
        "height": 896
      },
      {
        "resolution": "2k",
        "aspectRatio": "4:3",
        "width": 2400,
        "height": 1792
      },
      {
        "resolution": "4k",
        "aspectRatio": "4:3",
        "width": 4800,
        "height": 3584
      },
      {
        "resolution": "1k",
        "aspectRatio": "4:5",
        "width": 928,
        "height": 1152
      },
      {
        "resolution": "2k",
        "aspectRatio": "4:5",
        "width": 1856,
        "height": 2304
      },
      {
        "resolution": "4k",
        "aspectRatio": "4:5",
        "width": 3712,
        "height": 4608
      },
      {
        "resolution": "1k",
        "aspectRatio": "5:4",
        "width": 1152,
        "height": 928
      },
      {
        "resolution": "2k",
        "aspectRatio": "5:4",
        "width": 2304,
        "height": 1856
      },
      {
        "resolution": "4k",
        "aspectRatio": "5:4",
        "width": 4608,
        "height": 3712
      },
      {
        "resolution": "1k",
        "aspectRatio": "9:16",
        "width": 768,
        "height": 1376
      },
      {
        "resolution": "2k",
        "aspectRatio": "9:16",
        "width": 1536,
        "height": 2752
      },
      {
        "resolution": "4k",
        "aspectRatio": "9:16",
        "width": 3072,
        "height": 5504
      },
      {
        "resolution": "1k",
        "aspectRatio": "16:9",
        "width": 1376,
        "height": 768
      },
      {
        "resolution": "2k",
        "aspectRatio": "16:9",
        "width": 2752,
        "height": 1536
      },
      {
        "resolution": "4k",
        "aspectRatio": "16:9",
        "width": 5504,
        "height": 3072
      },
      {
        "resolution": "1k",
        "aspectRatio": "21:9",
        "width": 1584,
        "height": 672
      },
      {
        "resolution": "2k",
        "aspectRatio": "21:9",
        "width": 3168,
        "height": 1344
      },
      {
        "resolution": "4k",
        "aspectRatio": "21:9",
        "width": 6336,
        "height": 2688
      }
    ],
    "sourceLastReviewed": "2026-10-07",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1:1 / 16:9 / 16:9 / 9:16 / 9:16 / 4:3 / 4:3 / 3:4 / 3:4 / 3:2 / 3:2 / 2:3 / 2:3 / 5:4 / 5:4 / 4:5 / 4:5 / 21:9 / 21:9 / auto；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "16:9",
          "9:16",
          "4:3",
          "3:4",
          "3:2",
          "2:3",
          "5:4",
          "4:5",
          "21:9",
          "auto"
        ]
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：1k / 2k / 4k。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "1k",
          "2k",
          "4k"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "midjourney-v7": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/midjourney-v7.json",
    "checkedAt": "2026-10-13T00:54:07.632Z",
    "sha256": "9b37437d8e0281b8a997323c0be659e0a813a5c2b55bbf87f93c36836da3e7da",
    "intro": "midjourney-v7",
    "fields": {
      "model": "固定传 midjourney-v7。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 5:4 / 4:5 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 5 个。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "5:4",
      "4:5",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 5,
    "editing": true,
    "sourceLastReviewed": "2026-09-29",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 5:4 / 4:5 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "16:9",
          "9:16",
          "4:3",
          "3:4",
          "3:2",
          "2:3",
          "5:4",
          "4:5",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "midjourney-1k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/midjourney-1k.json",
    "checkedAt": "2026-10-18T00:34:32.865Z",
    "sha256": "0bc506c6af9878c8ef57714e26aee9ee25dc5e0b893120175530b3f5f5909198",
    "intro": "midjourney-1k",
    "fields": {
      "model": "固定传 midjourney-1k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:2 / 1:2 / 6:11 / 6:11 / 9:16 / 9:16 / 2:3 / 2:3 / 3:4 / 3:4 / 4:5 / 4:5 / 5:6 / 5:6 / 1:1 / 1:1 / 2:1 / 2:1 / 11:6 / 11:6 / 16:9 / 16:9 / 3:2 / 3:2 / 4:3 / 4:3 / 5:4 / 5:4 / 6:5 / 6:5；推荐值不代表完整允许集合。",
      "speed": "生成速度。支持值：relax / fast。无法识别的值按未传处理。",
      "reference": "参考方式。支持值：image / style / edit / moodboard / editor。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 4 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:2",
      "6:11",
      "9:16",
      "2:3",
      "3:4",
      "4:5",
      "5:6",
      "1:1",
      "2:1",
      "11:6",
      "16:9",
      "3:2",
      "4:3",
      "5:4",
      "6:5"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 4,
    "editing": true,
    "sourceLastReviewed": "2026-09-29",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:2 / 1:2 / 6:11 / 6:11 / 9:16 / 9:16 / 2:3 / 2:3 / 3:4 / 3:4 / 4:5 / 4:5 / 5:6 / 5:6 / 1:1 / 1:1 / 2:1 / 2:1 / 11:6 / 11:6 / 16:9 / 16:9 / 3:2 / 3:2 / 4:3 / 4:3 / 5:4 / 5:4 / 6:5 / 6:5；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:2",
          "6:11",
          "9:16",
          "2:3",
          "3:4",
          "4:5",
          "5:6",
          "1:1",
          "2:1",
          "11:6",
          "16:9",
          "3:2",
          "4:3",
          "5:4",
          "6:5"
        ]
      },
      "speed": {
        "type": "string",
        "description": "生成速度。支持值：relax / fast。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "relax",
          "fast"
        ],
        "suggestedDefault": "relax"
      },
      "reference": {
        "type": "string",
        "description": "参考方式。支持值：image / style / edit / moodboard / editor。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "image",
          "style",
          "edit",
          "moodboard",
          "editor"
        ],
        "suggestedDefault": "image"
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "midjourney-2k": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/midjourney-2k.json",
    "checkedAt": "2026-10-18T00:34:32.897Z",
    "sha256": "8ae99ab62b1243b9951bcc2693ef6f5e61e86b85fd4c9c222f1c6002eb42a56c",
    "intro": "midjourney-2k",
    "fields": {
      "model": "固定传 midjourney-2k。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:2 / 1:2 / 6:11 / 6:11 / 9:16 / 9:16 / 2:3 / 2:3 / 3:4 / 3:4 / 4:5 / 4:5 / 5:6 / 5:6 / 1:1 / 1:1 / 2:1 / 2:1 / 11:6 / 11:6 / 16:9 / 16:9 / 3:2 / 3:2 / 4:3 / 4:3 / 5:4 / 5:4 / 6:5 / 6:5；推荐值不代表完整允许集合。",
      "speed": "生成速度。支持值：relax / fast。无法识别的值按未传处理。",
      "reference": "参考方式。支持值：image / style / edit / moodboard / editor。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 4 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:2",
      "6:11",
      "9:16",
      "2:3",
      "3:4",
      "4:5",
      "5:6",
      "1:1",
      "2:1",
      "11:6",
      "16:9",
      "3:2",
      "4:3",
      "5:4",
      "6:5"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 4,
    "editing": true,
    "sourceLastReviewed": "2026-09-29",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:2 / 1:2 / 6:11 / 6:11 / 9:16 / 9:16 / 2:3 / 2:3 / 3:4 / 3:4 / 4:5 / 4:5 / 5:6 / 5:6 / 1:1 / 1:1 / 2:1 / 2:1 / 11:6 / 11:6 / 16:9 / 16:9 / 3:2 / 3:2 / 4:3 / 4:3 / 5:4 / 5:4 / 6:5 / 6:5；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:2",
          "6:11",
          "9:16",
          "2:3",
          "3:4",
          "4:5",
          "5:6",
          "1:1",
          "2:1",
          "11:6",
          "16:9",
          "3:2",
          "4:3",
          "5:4",
          "6:5"
        ]
      },
      "speed": {
        "type": "string",
        "description": "生成速度。支持值：relax / fast。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "relax",
          "fast"
        ],
        "suggestedDefault": "relax"
      },
      "reference": {
        "type": "string",
        "description": "参考方式。支持值：image / style / edit / moodboard / editor。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "image",
          "style",
          "edit",
          "moodboard",
          "editor"
        ],
        "suggestedDefault": "image"
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "grok-imagine-image": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/grok-imagine-image.json",
  "checkedAt": "2026-11-18T08:26:25.402Z",
  "sha256": "6c28982518e362b4d1596d2309e6c111a7c85deb132c567013e58a783145719b",
  "intro": "grok-imagine-image",
  "fields": {
    "model": "固定传 grok-imagine-image。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1024x1024 / 1024x1024 / 1280x720 / 1280x720 / 720x1280 / 720x1280 / 1792x1024 / 1792x1024 / 1024x1792 / 1024x1792 / 1:1 / 16:9 / 9:16 / 3:2 / 2:3 / 4:3 / 3:4；推荐值不代表完整允许集合。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 8 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "3:2",
    "2:3",
    "4:3",
    "3:4"
  ],
  "pixelOptions": [
    "1024x1024",
    "1280x720",
    "720x1280",
    "1792x1024",
    "1024x1792"
  ],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "qualityOptions": [],
  "editing": true,
  "sourceLastReviewed": "2026-09-20",
  "maxReferences": 8,
  "sizeSuggestionsOnly": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1024x1024",
        "1280x720",
        "720x1280",
        "1792x1024",
        "1024x1792",
        "1:1",
        "16:9",
        "9:16",
        "3:2",
        "2:3",
        "4:3",
        "3:4"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    }
  },
  "sizeValues": []
},
  "grok-imagine-image-2.0": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/grok-imagine-image-2.0.json",
  "checkedAt": "2026-11-18T08:26:25.171Z",
  "sha256": "7e4cf6c662109483b6cec70ba7012d47afda568046666df545bad2ceca57262c",
  "intro": "grok-imagine-image-2.0",
  "fields": {
    "model": "固定传 grok-imagine-image-2.0。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1024x1024 / 1024x1024 / 1280x720 / 1280x720 / 720x1280 / 720x1280 / 1792x1024 / 1792x1024 / 1024x1792 / 1024x1792 / 1:1 / 16:9 / 9:16 / 3:2 / 2:3 / 4:3 / 3:4；推荐值不代表完整允许集合。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 8 个。",
    "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
  },
  "ratios": [
    "1:1",
    "16:9",
    "9:16",
    "3:2",
    "2:3",
    "4:3",
    "3:4"
  ],
  "pixelOptions": [
    "1024x1024",
    "1280x720",
    "720x1280",
    "1792x1024",
    "1024x1792"
  ],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "qualityOptions": [],
  "editing": true,
  "sourceLastReviewed": "2026-09-20",
  "maxReferences": 8,
  "sizeSuggestionsOnly": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "suggestions": [
        "1024x1024",
        "1280x720",
        "720x1280",
        "1792x1024",
        "1024x1792",
        "1:1",
        "16:9",
        "9:16",
        "3:2",
        "2:3",
        "4:3",
        "3:4"
      ]
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    },
    "mask": {
      "type": "string"
    }
  },
  "sizeValues": []
},
  "grok-imagine-image-lite": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/grok-imagine-image-lite.json",
    "checkedAt": "2026-10-13T00:54:18.347Z",
    "sha256": "67ed8ccf1bea5d20b80d34bf274511b9051d64f9445796d4bd23c3bfadf1abd1",
    "intro": "grok-imagine-image-lite",
    "fields": {
      "model": "固定传 grok-imagine-image-lite。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1280x720 / 1280x720 / 720x1280 / 720x1280 / 960x960 / 960x960；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。"
    },
    "ratios": [],
    "pixelOptions": [
      "1280x720",
      "720x1280",
      "960x960"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "editing": false,
    "sourceLastReviewed": "2026-09-20",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1280x720 / 1280x720 / 720x1280 / 720x1280 / 960x960 / 960x960；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1280x720",
          "720x1280",
          "960x960"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "seedream-5.0-pro-x": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/seedream-5.0-pro-x.json",
    "checkedAt": "2026-10-13T00:54:10.693Z",
    "sha256": "5b4b630f66b69940e6baf1be26943f1dd3aab3a2333b75ea44e6dde9eb61abec",
    "intro": "seedream-5.0-pro-x",
    "fields": {
      "model": "固定传 seedream-5.0-pro-x。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 10 个。"
    },
    "ratios": [
      "1:1",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "3:2",
      "2:3",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 10,
    "editing": true,
    "sourceLastReviewed": "2026-09-30",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "4:3",
          "3:4",
          "16:9",
          "9:16",
          "3:2",
          "2:3",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "doubao-seedream-5-0-pro": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-0-pro.json",
    "checkedAt": "2026-12-14T23:27:26Z",
    "sha256": "94f1c19f7ed09efbe63ba9f56e8bef9d6ebb8d72488e9a8fe3905e5753de926c",
    "intro": "清晰度使用 quality，1k 和 2k 同价。每次 1 张，可选 JPEG 或 PNG。",
    "fields": {
      "model": "固定传 doubao-seedream-5-0-pro。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
      "output_format": "输出图片格式。支持值：jpeg / png。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 10 个。",
      "quality": "输出清晰度。可选 1k 或 2k，默认 2k。各清晰度同价。支持值：1k / 2k。无法识别的值按未传处理。"
    },
    "ratios": [
      "1:1",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "3:2",
      "2:3",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "1k",
      "2k"
    ],
    "maxReferences": 10,
    "editing": true,
    "sourceLastReviewed": "2026-09-11",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16 / 3:2 / 2:3 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "4:3",
          "3:4",
          "16:9",
          "9:16",
          "3:2",
          "2:3",
          "21:9"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：jpeg / png。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "jpeg",
          "png"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      },
      "quality": {
        "type": "string",
        "enum": [
          "1k",
          "2k"
        ],
        "default": "2k"
      }
    }
  },
  "flux-pro-2": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/flux-pro-2.json",
    "checkedAt": "2026-10-13T00:54:16.811Z",
    "sha256": "7aa1fed17bc0eeced96efd67c28f147001a25be16199cc20746dae562535dc7a",
    "intro": "flux-pro-2",
    "fields": {
      "model": "固定传 flux-pro-2。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 1。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 2:3 / 1024x1536 / 16:9 / 1920x1080 / 9:16 / 1080x1920 / 1:1-max / 1920x1920 / auto；推荐值不代表完整允许集合。",
      "output_format": "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
      "output_compression": "输出压缩质量。最小 0。最大 100。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 16 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "2:3",
      "16:9",
      "9:16"
    ],
    "pixelOptions": [
      "1024x1024",
      "1536x1024",
      "1024x1536",
      "1920x1080",
      "1080x1920",
      "1920x1920"
    ],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 16,
    "editing": true,
    "sourceLastReviewed": "2026-09-15",
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 1。",
        "required": false,
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 1024x1024 / 3:2 / 1536x1024 / 2:3 / 1024x1536 / 16:9 / 1920x1080 / 9:16 / 1080x1920 / 1:1-max / 1920x1920 / auto；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "1024x1024",
          "3:2",
          "1536x1024",
          "2:3",
          "1024x1536",
          "16:9",
          "1920x1080",
          "9:16",
          "1080x1920",
          "1:1-max",
          "1920x1920",
          "auto"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg",
          "webp"
        ]
      },
      "output_compression": {
        "type": "integer",
        "description": "输出压缩质量。最小 0。最大 100。",
        "required": false,
        "min": 0,
        "max": 100,
        "suggestedDefault": 100
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gpt-image-2-az": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2-az.json",
    "checkedAt": "2026-10-13T00:54:33.939Z",
    "sha256": "d7ca14039442299b269a765a84182607cba2938ea3cd732c6d0b23bf9e0906c8",
    "sourceLastReviewed": "2026-10-11",
    "intro": "gpt-image-2-az",
    "fields": {
      "model": "固定传 gpt-image-2-az。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。",
      "quality": "输出质量。支持值：low / medium / high。无法识别的值按未传处理。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：png / jpeg。无法识别的值按未传处理。",
      "output_compression": "输出压缩质量。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 16 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "low",
      "medium",
      "high"
    ],
    "maxReferences": 16,
    "editing": true,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。",
        "required": false
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：low / medium / high。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "low",
          "medium",
          "high"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：png / jpeg。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg"
        ]
      },
      "output_compression": {
        "type": "integer",
        "description": "输出压缩质量。最小 0。最大 100。",
        "required": false,
        "min": 0,
        "max": 100,
        "suggestedDefault": 100
      },
      "moderation": {
        "type": "string",
        "description": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "low"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gpt-image-2.5-flare-az": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-flare-az.json",
    "checkedAt": "2026-10-13T00:54:35.466Z",
    "sha256": "84723c43fdade09d39971311a13c7ee95a70541d8a69753a2bd462892655f76d",
    "sourceLastReviewed": "2026-10-11",
    "intro": "gpt-image-2.5-flare-az",
    "fields": {
      "model": "固定传 gpt-image-2.5-flare-az。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。",
      "quality": "输出质量。支持值：low / medium / high / xhigh / max / auto。无法识别的值按未传处理。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：png / jpeg。无法识别的值按未传处理。",
      "output_compression": "输出压缩质量。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 16 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "auto"
    ],
    "maxReferences": 16,
    "editing": true,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。",
        "required": false
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：low / medium / high / xhigh / max / auto。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "low",
          "medium",
          "high",
          "xhigh",
          "max",
          "auto"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：png / jpeg。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg"
        ]
      },
      "output_compression": {
        "type": "integer",
        "description": "输出压缩质量。最小 0。最大 100。",
        "required": false,
        "min": 0,
        "max": 100,
        "suggestedDefault": 100
      },
      "moderation": {
        "type": "string",
        "description": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "low"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "gpt-image-2.5-sunburst-az": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/gpt-image-2.5-sunburst-az.json",
    "checkedAt": "2026-10-13T00:54:36.997Z",
    "sha256": "263d971e48eecaeebdd4ad4f4ba98df28b92f60b73657f7fbb2f99f2086d615f",
    "sourceLastReviewed": "2026-10-11",
    "intro": "gpt-image-2.5-sunburst-az",
    "fields": {
      "model": "固定传 gpt-image-2.5-sunburst-az。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。",
      "quality": "输出质量。支持值：low / medium / high / xhigh / max / auto。无法识别的值按未传处理。",
      "background": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      "output_format": "输出图片格式。支持值：png / jpeg。无法识别的值按未传处理。",
      "output_compression": "输出压缩质量。最小 0。最大 100。",
      "moderation": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 16 个。",
      "mask": "编辑请求的蒙版 HTTPS URL，最多 1 张。"
    },
    "ratios": [],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "auto"
    ],
    "maxReferences": 16,
    "editing": true,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。",
        "required": false
      },
      "quality": {
        "type": "string",
        "description": "输出质量。支持值：low / medium / high / xhigh / max / auto。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "low",
          "medium",
          "high",
          "xhigh",
          "max",
          "auto"
        ]
      },
      "background": {
        "type": "string",
        "description": "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "opaque",
          "transparent"
        ]
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。支持值：png / jpeg。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "png",
          "jpeg"
        ]
      },
      "output_compression": {
        "type": "integer",
        "description": "输出压缩质量。最小 0。最大 100。",
        "required": false,
        "min": 0,
        "max": 100,
        "suggestedDefault": 100
      },
      "moderation": {
        "type": "string",
        "description": "内容审核级别。支持值：auto / low。无法识别的值按未传处理。",
        "required": false,
        "enum": [
          "auto",
          "low"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "doubao-seedream-5-0-flash": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-0-flash.json",
    "checkedAt": "2026-10-13T00:54:38.516Z",
    "sha256": "007bb5b96aaa0606400ce5974c51a34a1cc6e657ea17c057c78cff7e68b8ee78",
    "sourceLastReviewed": "2026-10-11",
    "intro": "Seedream 5.0 Flash 图像生成与编辑。",
    "fields": {
      "model": "固定传 doubao-seedream-5-0-flash。",
      "prompt": "生成内容的描述。",
      "n": "生成张数。最小 1。最大 10。",
      "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 16:9 / 9:16 / 21:9；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 10 个。"
    },
    "ratios": [
      "1:1",
      "3:2",
      "2:3",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 10,
    "editing": true,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "生成张数。最小 1。最大 10。",
        "required": false,
        "min": 1,
        "max": 10
      },
      "size": {
        "type": "string",
        "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 16:9 / 9:16 / 21:9；推荐值不代表完整允许集合。",
        "required": false,
        "suggestions": [
          "1:1",
          "3:2",
          "2:3",
          "4:3",
          "3:4",
          "16:9",
          "9:16",
          "21:9"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "required": false,
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。",
        "required": false
      }
    }
  },
  "flux-3-image": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/flux-3-image.json",
    "checkedAt": "2026-10-22T04:13:16.529Z",
    "sha256": "525d128f580568cbe657a4666dcabacc9b294e35722aa6dd83a4f3871390f8b9",
    "sourceLastReviewed": "2026-10-21",
    "intro": "按文字生成图片，也可以带最多 10 张参考图做修改。清晰度分 768sq、1K、1.5K、2K、4K，比例档更多，默认 auto。只要 1K/2K/4K 且要更省时用 flux-3-klein。",
    "fields": {
      "model": "固定传 flux-3-image。",
      "prompt": "画面内容的文字描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
      "n": "请求张数。本型号固定 1 张，成片以任务结果为准。最小 1。最大 1。",
      "size": "画面比例。客户字段是 size。默认 auto，跟参考图或模型自己判断。可选从 21:9 到 9:21 的多档。推荐值：auto / 21:9 / 2:1 / 16:9 / 3:2 / 7:5 / 4:3 / 5:4 / 1:1 / 4:5 / 3:4 / 5:7 / 2:3 / 9:16 / 1:2 / 9:21；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 10 个。",
      "resolution": "输出清晰度。768sq、1K、1.5K、2K、4K。默认 1K。不同清晰度计费不同，提交前看价目。推荐值：768sq / 1K / 1.5K / 2K / 4K；推荐值不代表完整允许集合。"
    },
    "ratios": [
      "21:9",
      "2:1",
      "16:9",
      "3:2",
      "7:5",
      "4:3",
      "5:4",
      "1:1",
      "4:5",
      "3:4",
      "5:7",
      "2:3",
      "9:16",
      "1:2",
      "9:21"
    ],
    "pixelOptions": [],
    "customPixels": false,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 10,
    "editing": true,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "请求张数。本型号固定 1 张，成片以任务结果为准。最小 1。最大 1。",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例。客户字段是 size。默认 auto，跟参考图或模型自己判断。可选从 21:9 到 9:21 的多档。推荐值：auto / 21:9 / 2:1 / 16:9 / 3:2 / 7:5 / 4:3 / 5:4 / 1:1 / 4:5 / 3:4 / 5:7 / 2:3 / 9:16 / 1:2 / 9:21；推荐值不代表完整允许集合。",
        "suggestions": [
          "auto",
          "21:9",
          "2:1",
          "16:9",
          "3:2",
          "7:5",
          "4:3",
          "5:4",
          "1:1",
          "4:5",
          "3:4",
          "5:7",
          "2:3",
          "9:16",
          "1:2",
          "9:21"
        ],
        "default": "auto",
        "suggestedDefault": "auto"
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。"
      },
      "resolution": {
        "type": "string",
        "description": "输出清晰度。768sq、1K、1.5K、2K、4K。默认 1K。不同清晰度计费不同，提交前看价目。推荐值：768sq / 1K / 1.5K / 2K / 4K；推荐值不代表完整允许集合。",
        "suggestions": [
          "768sq",
          "1K",
          "1.5K",
          "2K",
          "4K"
        ],
        "default": "1K",
        "suggestedDefault": "1K"
      }
    }
  },
  "flux-3-klein": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/flux-3-klein.json",
    "checkedAt": "2026-10-22T04:13:16.539Z",
    "sha256": "98e1d8c01e062fa8373749e93200a8cb9db4989385ad267ffd98514672fc2413",
    "sourceLastReviewed": "2026-10-21",
    "intro": "按文字生成图片，也可以带最多 10 张参考图做修改。清晰度分 1K、2K、4K，比例用 size。这是 Flux 3 里更省的一档。要更多比例或 768sq、1.5K 时用 flux-3-image。",
    "fields": {
      "model": "固定传 flux-3-klein。",
      "prompt": "画面内容的文字描述。必填。带参考图时写清楚要保留什么、改什么。最少 1 字符。",
      "n": "请求张数。本型号固定 1 张，成片以任务结果为准。最小 1。最大 1。",
      "size": "画面比例。客户字段是 size。auto 表示跟参考图走。默认 1:1。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9 / 9:21 / auto；推荐值不代表完整允许集合。",
      "output_format": "输出图片格式。默认 png。客户字段是 output_format。支持值：png / jpeg / webp。无法识别的值按未传处理。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 10 个。",
      "enable_prompt_expansion": "是否自动把提示词写得更完整。默认开启。提示词已经写细时可以关掉。",
      "resolution": "输出清晰度。1K 约一百万像素，2K 约四百万，4K 最高约一千六百万。默认 1K。不同清晰度计费不同，提交前看价目。推荐值：1K / 2K / 4K；推荐值不代表完整允许集合。",
      "seed": "随机种子。相同提示和种子便于复现。不填则每次不同。"
    },
    "ratios": [
      "1:1",
      "16:9",
      "9:16",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "21:9",
      "9:21"
    ],
    "pixelOptions": [],
    "customPixels": false,
    "autoSize": true,
    "omitSizeAutomatic": false,
    "qualityOptions": [],
    "maxReferences": 10,
    "editing": true,
    "sizeSuggestionsOnly": true,
    "parameterRules": {
      "n": {
        "type": "integer",
        "description": "请求张数。本型号固定 1 张，成片以任务结果为准。最小 1。最大 1。",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例。客户字段是 size。auto 表示跟参考图走。默认 1:1。推荐值：1:1 / 16:9 / 9:16 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9 / 9:21 / auto；推荐值不代表完整允许集合。",
        "suggestions": [
          "1:1",
          "16:9",
          "9:16",
          "4:3",
          "3:4",
          "3:2",
          "2:3",
          "21:9",
          "9:21",
          "auto"
        ],
        "default": "1:1",
        "suggestedDefault": "1:1"
      },
      "output_format": {
        "type": "string",
        "description": "输出图片格式。默认 png。客户字段是 output_format。支持值：png / jpeg / webp。无法识别的值按未传处理。",
        "enum": [
          "png",
          "jpeg",
          "webp"
        ],
        "default": "png",
        "suggestedDefault": "png"
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。"
      },
      "enable_prompt_expansion": {
        "type": "boolean",
        "description": "是否自动把提示词写得更完整。默认开启。提示词已经写细时可以关掉。",
        "default": true,
        "suggestedDefault": true
      },
      "resolution": {
        "type": "string",
        "description": "输出清晰度。1K 约一百万像素，2K 约四百万，4K 最高约一千六百万。默认 1K。不同清晰度计费不同，提交前看价目。推荐值：1K / 2K / 4K；推荐值不代表完整允许集合。",
        "suggestions": [
          "1K",
          "2K",
          "4K"
        ],
        "default": "1K",
        "suggestedDefault": "1K"
      },
      "seed": {
        "type": "string",
        "description": "随机种子。相同提示和种子便于复现。不填则每次不同。"
      }
    }
  },
  "mj2-midjourney": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/mj2-midjourney.json",
    "checkedAt": "2026-10-26T03:54:43.216Z",
    "sha256": "3e7575377c0ddb954bc1aa86ea2d6c736fde856012f0aa588f815659e622585e",
    "sourceLastReviewed": "2026-10-24",
    "intro": "mj2-midjourney",
    "fields": {
      "model": "固定传 mj2-midjourney。",
      "prompt": "画面描述，必填。参考图放在 images。比例用 size。最少 1 字符。",
      "n": "请求次数固定 1。一次结果里可能返回多张图。最小 1。最大 1。",
      "size": "画面比例。也可以直接填宽x高。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 5:4 / 4:5 / 16:9 / 9:16 / 21:9 / auto；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 5 个。"
    },
    "parameterRules": {
      "model": {
        "type": "string",
        "description": "固定传 mj2-midjourney。",
        "required": true
      },
      "prompt": {
        "type": "string",
        "description": "画面描述，必填。参考图放在 images。比例用 size。最少 1 字符。",
        "required": true
      },
      "n": {
        "type": "integer",
        "description": "请求次数固定 1。一次结果里可能返回多张图。最小 1。最大 1。",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例。也可以直接填宽x高。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 5:4 / 4:5 / 16:9 / 9:16 / 21:9 / auto；推荐值不代表完整允许集合。",
        "suggestions": [
          "1:1",
          "3:2",
          "2:3",
          "4:3",
          "3:4",
          "5:4",
          "4:5",
          "16:9",
          "9:16",
          "21:9",
          "auto"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。"
      },
      "images": {
        "type": "array",
        "description": "参考图 HTTPS URL 数组，最多 5 个。"
      }
    },
    "ratios": [
      "1:1",
      "3:2",
      "2:3",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "16:9",
      "9:16",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "qualityOptions": [],
    "sizeSuggestionsOnly": true,
    "maxReferences": 5,
    "editing": true
  },
  "mj2-midjourney-blend": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/mj2-midjourney-blend.json",
    "checkedAt": "2026-10-26T03:54:43.216Z",
    "sha256": "ab1e5799e25c37fd48feea48715465bb128c6269a3d2562e143dc0dcbc322462",
    "sourceLastReviewed": "2026-10-24",
    "intro": "mj2-midjourney-blend",
    "fields": {
      "model": "固定传 mj2-midjourney-blend。",
      "prompt": "融合不用提示词，留空。",
      "n": "请求次数固定 1。一次结果里可能返回多张图。最小 1。最大 1。",
      "size": "画面比例。也可以直接填宽x高。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 5:4 / 4:5 / 16:9 / 9:16 / 21:9 / auto；推荐值不代表完整允许集合。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 2 个。"
    },
    "parameterRules": {
      "model": {
        "type": "string",
        "description": "固定传 mj2-midjourney-blend。",
        "required": true
      },
      "prompt": {
        "type": "string",
        "description": "融合不用提示词，留空。",
        "required": true
      },
      "n": {
        "type": "integer",
        "description": "请求次数固定 1。一次结果里可能返回多张图。最小 1。最大 1。",
        "min": 1,
        "max": 1
      },
      "size": {
        "type": "string",
        "description": "画面比例。也可以直接填宽x高。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 5:4 / 4:5 / 16:9 / 9:16 / 21:9 / auto；推荐值不代表完整允许集合。",
        "suggestions": [
          "1:1",
          "3:2",
          "2:3",
          "4:3",
          "3:4",
          "5:4",
          "4:5",
          "16:9",
          "9:16",
          "21:9",
          "auto"
        ]
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。"
      },
      "images": {
        "type": "array",
        "description": "参考图 HTTPS URL 数组，最多 2 个。"
      }
    },
    "ratios": [
      "1:1",
      "3:2",
      "2:3",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "16:9",
      "9:16",
      "21:9"
    ],
    "pixelOptions": [],
    "customPixels": true,
    "autoSize": true,
    "omitSizeAutomatic": true,
    "qualityOptions": [],
    "sizeSuggestionsOnly": true,
    "maxReferences": 2,
    "editing": true
  },
  "mj2-midjourney-describe": {
    "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/mj2-midjourney-describe.json",
    "checkedAt": "2026-10-26T03:54:43.216Z",
    "sha256": "97b9379caf8999e2d613e2a391f675b33bf615a5e22fa9f93021f84fec8207e9",
    "sourceLastReviewed": "2026-10-24",
    "intro": "mj2-midjourney-describe",
    "fields": {
      "model": "固定传 mj2-midjourney-describe。",
      "prompt": "反推不用提示词，留空。结果是一段文字。",
      "n": "不按张出图。结果在返回文字里。最小 1。最大 1。",
      "response_format": "url 返回结果地址，b64_json 返回 Base64。",
      "async": "true 创建异步任务；省略或 false 为同步等待。",
      "images": "参考图 HTTPS URL 数组，最多 1 个。"
    },
    "parameterRules": {
      "model": {
        "type": "string",
        "description": "固定传 mj2-midjourney-describe。",
        "required": true
      },
      "prompt": {
        "type": "string",
        "description": "反推不用提示词，留空。结果是一段文字。",
        "required": true
      },
      "n": {
        "type": "integer",
        "description": "不按张出图。结果在返回文字里。最小 1。最大 1。",
        "min": 1,
        "max": 1
      },
      "response_format": {
        "type": "string",
        "description": "url 返回结果地址，b64_json 返回 Base64。",
        "enum": [
          "url",
          "b64_json"
        ]
      },
      "async": {
        "type": "boolean",
        "description": "true 创建异步任务；省略或 false 为同步等待。"
      },
      "images": {
        "type": "array",
        "description": "参考图 HTTPS URL 数组，最多 1 个。"
      }
    },
    "ratios": [],
    "pixelOptions": [],
    "customPixels": false,
    "autoSize": false,
    "omitSizeAutomatic": true,
    "qualityOptions": [],
    "sizeSuggestionsOnly": true,
    "maxReferences": 1,
    "editing": true,
    "outputKind": "text"
  },
"midjourney": {
  "sourceUrl": "https://direct-api.cangyuansuanli.cn/docs-static/models/midjourney.json",
  "checkedAt": "2026-12-07T00:12:37+00:00",
  "sha256": "f87f0fb449d434fa726bc6590b14373465672a138a566421de335979e567ae4c",
  "sourceLastReviewed": "2026-12-06",
  "intro": "每次生成四张图。速度可选 Relax、Fast、Turbo；比例、版本、高清和风格写在提示词末尾。参考图最多四张。",
  "fields": {
    "model": "固定传 midjourney。",
    "prompt": "生成内容的描述。最多 10000 字符。",
    "n": "生成张数。最小 1。最大 1。",
    "speed": "生成速度。支持值：Relax（relax） / Fast（fast） / Turbo（turbo）。无法识别的值按未传处理。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 4 个。"
  },
  "ratios": [],
  "pixelOptions": [],
  "customPixels": false,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "qualityOptions": [],
  "maxReferences": 4,
  "editing": true,
  "fixedResultCount": 4,
  "promptMinLength": 1,
  "parameterRules": {
    "n": {
      "type": "integer",
      "min": 1,
      "max": 1
    },
    "speed": {
      "type": "string",
      "enum": [
        "relax",
        "fast",
        "turbo"
      ],
      "default": "relax"
    },
    "response_format": {
      "type": "string",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean"
    }
  },
  "promptMaxLength": 10000
},
"Z-Image-Turbo": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/Z-Image-Turbo.json",
  "checkedAt": "2026-10-29T07:59:39.852Z",
  "sha256": "b6f83bcc757747a2f17d1d02d90874149088bb2ec2c8251c080d7169f129e944",
  "sourceLastReviewed": "2026-10-28",
  "intro": "Z-Image Turbo 图像生成。",
  "fields": {
    "model": "固定传 Z-Image-Turbo。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16；推荐值不代表完整允许集合。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。"
  },
  "ratios": [
    "1:1",
    "4:3",
    "3:4",
    "16:9",
    "9:16"
  ],
  "pixelOptions": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "qualityOptions": [],
  "maxReferences": 0,
  "editing": false,
  "sizeSuggestionsOnly": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "description": "生成张数。最小 1。最大 1。",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 4:3 / 3:4 / 16:9 / 9:16；推荐值不代表完整允许集合。",
      "suggestions": [
        "1:1",
        "4:3",
        "3:4",
        "16:9",
        "9:16"
      ]
    },
    "response_format": {
      "type": "string",
      "description": "url 返回结果地址，b64_json 返回 Base64。",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  }
},
"doubao-seedream-5-0-lite": {
  "sourceUrl": "https://ai.cangyuansuanli.cn/docs-static/models/doubao-seedream-5-0-lite.json",
  "checkedAt": "2026-10-29T07:59:39.967Z",
  "sha256": "1a34d92a3edb45a15b64adfca55c45ed734eeb2fd7e2ef0199047df453d95678",
  "sourceLastReviewed": "2026-10-28",
  "intro": "Seedream 5.0 Lite 图像生成与编辑。",
  "fields": {
    "model": "固定传 doubao-seedream-5-0-lite。",
    "prompt": "生成内容的描述。",
    "n": "生成张数。最小 1。最大 1。",
    "size": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 16:9 / 9:16 / 21:9；推荐值不代表完整允许集合。",
    "response_format": "url 返回结果地址，b64_json 返回 Base64。",
    "async": "true 创建异步任务；省略或 false 为同步等待。",
    "images": "参考图 HTTPS URL 数组，最多 1 个。"
  },
  "ratios": [
    "1:1",
    "3:2",
    "2:3",
    "4:3",
    "3:4",
    "16:9",
    "9:16",
    "21:9"
  ],
  "pixelOptions": [],
  "customPixels": true,
  "autoSize": false,
  "omitSizeAutomatic": true,
  "qualityOptions": [],
  "maxReferences": 1,
  "editing": true,
  "sizeSuggestionsOnly": true,
  "parameterRules": {
    "n": {
      "type": "integer",
      "description": "生成张数。最小 1。最大 1。",
      "min": 1,
      "max": 1
    },
    "size": {
      "type": "string",
      "description": "画面比例或 WIDTHxHEIGHT 尺寸。推荐值：1:1 / 3:2 / 2:3 / 4:3 / 3:4 / 16:9 / 9:16 / 21:9；推荐值不代表完整允许集合。",
      "suggestions": [
        "1:1",
        "3:2",
        "2:3",
        "4:3",
        "3:4",
        "16:9",
        "9:16",
        "21:9"
      ]
    },
    "response_format": {
      "type": "string",
      "description": "url 返回结果地址，b64_json 返回 Base64。",
      "enum": [
        "url",
        "b64_json"
      ]
    },
    "async": {
      "type": "boolean",
      "description": "true 创建异步任务；省略或 false 为同步等待。"
    }
  }
}
};

// Exact October contracts retained for the two legacy group bindings.
const archivedGpt2Receipts: Record<string, { checkedAt: string; sha256: string; maxPixels: number }> = {
  "gpt-image-2-1k": { checkedAt: "2026-10-28T06:15:37.543Z", sha256: "39bd2e149384a9fdf179113582f06b12d20b58ac1b715c0c569282005c52df2b", maxPixels: 1048576 },
  "gpt-image-2-2k": { checkedAt: "2026-10-28T06:15:36.117Z", sha256: "091030d46622efb7c03b63cb86af0b1c98446e928faf3b58852a9931ec09036d", maxPixels: 4194304 },
  "gpt-image-2-4k": { checkedAt: "2026-10-28T06:15:37.259Z", sha256: "12de0b85a592d04686c1a55734909844493a1d9bd0366beffd57a2a0bbcaffbb", maxPixels: 8294400 },
};

export function cangyuanImageDocument(id: string, group?: unknown): CangyuanImageDocument | undefined {
  const receipt = archivedGpt2Receipts[id];
  if (!receipt || !["default", "IMAGE-备用分组"].includes(String(group))) return CANGYUAN_IMAGE_DOCUMENTS[id];
  return {
    sourceUrl: `https://ai.cangyuansuanli.cn/docs-static/models/${id}.json`,
    checkedAt: receipt.checkedAt,
    sha256: receipt.sha256,
    intro: `${id}`,
    fields: {
      model: `固定传 ${id}。`,
      prompt: "生成内容的描述。",
      n: "生成张数。最小 1。最大 1。",
      size: `画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 ${receipt.maxPixels}。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3；推荐值不代表完整允许集合。`,
      quality: "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。",
      background: "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。",
      output_format: "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。",
      response_format: "url 返回结果地址，b64_json 返回 Base64。",
      async: "true 创建异步任务；省略或 false 为同步等待。",
      images: "参考图 HTTPS URL 数组，最多 9 个。",
      mask: "编辑请求的蒙版 HTTPS URL，最多 1 张。",
    },
    ratios: ["1:1", "5:4", "7:6", "9:16", "21:9", "9:21", "16:9", "3:2", "4:3", "4:5", "3:4", "2:3"],
    pixelOptions: [],
    customPixels: true,
    autoSize: true,
    omitSizeAutomatic: false,
    qualityOptions: ["medium", "low", "high", "xhigh", "max"],
    maxReferences: 9,
    editing: true,
    sourceLastReviewed: "2026-09-15",
    sizeSuggestionsOnly: true,
    parameterRules: {
      n: { type: "integer", description: "生成张数。最小 1。最大 1。", required: false, min: 1, max: 1 },
      size: { type: "string", description: `画面比例或 WIDTHxHEIGHT 尺寸。宽高步长 16。最长边 3840。像素尺寸最大宽高比 3。最少像素 655360。最多像素 ${receipt.maxPixels}。推荐值：1:1 / 5:4 / 7:6 / 9:16 / 21:9 / 9:21 / 16:9 / 3:2 / 4:3 / 4:5 / 3:4 / 2:3；推荐值不代表完整允许集合。`, required: false, suggestions: ["1:1", "5:4", "7:6", "9:16", "21:9", "9:21", "16:9", "3:2", "4:3", "4:5", "3:4", "2:3"] },
      quality: { type: "string", description: "输出质量。支持值：medium / low / high / xhigh / max。无法识别的值按未传处理。", required: false, enum: ["medium", "low", "high", "xhigh", "max"] },
      background: { type: "string", description: "背景类型。支持值：auto / opaque / transparent。无法识别的值按未传处理。", required: false, enum: ["auto", "opaque", "transparent"] },
      output_format: { type: "string", description: "输出图片格式。支持值：png / jpeg / webp。无法识别的值按未传处理。", required: false, enum: ["png", "jpeg", "webp"] },
      response_format: { type: "string", description: "url 返回结果地址，b64_json 返回 Base64。", required: false, enum: ["url", "b64_json"] },
      async: { type: "boolean", description: "true 创建异步任务；省略或 false 为同步等待。", required: false },
    },
    dimensionRules: { step: 16, maxSide: 3840, maxAspectRatio: 3, minPixels: 655360, maxPixels: receipt.maxPixels },
  };
}
