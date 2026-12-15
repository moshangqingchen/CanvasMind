/** Exact public /api/pricing declarations sampled 2026-10-29T08:00:03.242Z. No copied tariffs. */
export const JIASU_VIDEO_UPDATE_20261029 = [
  {
    "id": "sd-2.5-j3-特惠",
    "description": "301010 全分辨率 4-30s 后台处理人脸\n\n",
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
        "default": "5",
        "range": "4-30",
        "description": "视频时长（秒）。客户端未传时长时使用此默认值。"
      },
      {
        "name": "ratio",
        "type": "enum",
        "default": "16:9",
        "range": "16:9, 9:16, 1:1",
        "description": "输出宽高比"
      },
      {
        "name": "resolution",
        "type": "enum",
        "default": "720p",
        "range": "480p, 720p, 1080p",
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
    "id": "sd-2.5-d3-mea",
    "description": "",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-J1",
    "description": "稳定满血，30图10视频10音频，原生人脸，支持480P、720p，高速不排队\n\n",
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
        "default": "5",
        "range": "1 ~ 60",
        "description": "视频时长（秒）。客户端未传时长时使用此默认值。"
      },
      {
        "name": "ratio",
        "type": "enum",
        "default": "16:9",
        "range": "16:9, 9:16, 1:1",
        "description": "输出宽高比"
      },
      {
        "name": "resolution",
        "type": "enum",
        "default": "720p",
        "range": "480p, 720p",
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
    "id": "seedance-933-111",
    "description": "",
    "apiParameters": []
  },
  {
    "id": "sd-2.5-d2-mea",
    "description": "",
    "apiParameters": []
  },
  {
    "id": "seedance-2.5-按条",
    "description": "",
    "apiParameters": []
  }
] as const;
