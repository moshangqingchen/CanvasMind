/** Exact public plaza declarations sampled2026-10-26T03:49:39.852Z. No price or generated-output claim. */
export const JIASU_VIDEO_UPDATE_20261025 = [
  {
    "id": "sd-2.5-J3-doubao",
    "description": "720p:4–30 秒， 10 图、；素材总大小不超过100MiB\n1080p:4–30 秒，9图、3音频；\n\n\n",
    "apiParameters": [
      {
        "name": "model",
        "type": "string",
        "required": true,
        "description": "视频模型 ID"
      },
      {
        "name": "prompt",
        "type": "string",
        "required": true,
        "description": "想要生成视频的文字描述"
      },
      {
        "name": "duration",
        "type": "integer",
        "required": true,
        "default": "5",
        "range": "1 ~ 60",
        "description": "视频时长（秒）。客户端未传时长时使用此默认值。"
      },
      {
        "name": "ratio",
        "type": "enum",
        "required": true,
        "default": "16:9",
        "range": "16:9, 9:16, 1:1",
        "description": "输出宽高比"
      },
      {
        "name": "resolution",
        "type": "enum",
        "default": "720p",
        "range": "720p, 1080p",
        "description": "输出分辨率预设。启用视频计费时，客户端未传分辨率则使用此默认值。"
      },
      {
        "name": "images",
        "type": "array",
        "description": "参考图：URL 或 {url,name?}。不传 name→图片N；传了 name→用于 @引用"
      },
      {
        "name": "videos",
        "type": "array",
        "description": "参考视频：URL 或 {url,name?}。不传 name→视频N；传了则用该 name"
      },
      {
        "name": "audios",
        "type": "array",
        "description": "参考音频：URL 或 {url,name?}。不传 name→音频N；传了则用该 name"
      },
      {
        "name": "materials",
        "type": "array",
        "description": "可选 materials[{type,url,name?}]，命名规则同上"
      }
    ]
  },
  {
    "id": "sd-2.5-j3-n",
    "description": "特价 480P 30图0视频10音频 按秒计费",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J2-2",
    "description": "原生过真人脸，不崩脸 30图10视频10音频 自由时长，按秒计费 8000多提示词",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J4-m-官转",
    "description": "M渠道官转 30图10视频10音频 后台过真人 支持4-30秒 支持全比例，15000字符上限",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J2-1",
    "description": "30图10视频10音频 原生过真人脸 按秒计费 自由时长  720P不支持视频\n",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J4-m1-官转",
    "description": "官转渠道 最长4-30秒  30图片10视频10音频 480P 支持4-25秒 15000字符",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-j5-v2",
    "description": "30图 10视频 10音频 720P 原生过真人 5-30秒 15000字",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J2-c1-c1",
    "description": "超分720 30图0视频10音频 原生过真人脸 按秒计费 自由时长",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J3-D1",
    "description": "10图，720P；5-30 秒；\n\n",
    "apiParameters": [
      {
        "name": "resolution",
        "type": "enum",
        "default": "720p",
        "range": "720p",
        "description": "输出分辨率预设"
      }
    ]
  },
  {
    "id": "sd-2.5-J4-官转",
    "description": "官渠地址   30图10视频10音频  过人脸，不排队高并发",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-j5-L",
    "description": "全天能跑 30图 10视频10音频 720P 过真人 4-30秒 15000字",
    "apiParameters": []
  }
] as const;
