// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
export const PACKAGE = {
  "name": "dsh-qai-all",
  "version": "0.3.0",
  "description": "Q AI 小助手（DSH 插件合集）：签到、公开公告、API 密钥、订阅与用量五合一。",
  "features": [
    "checkin",
    "announcements",
    "keys",
    "subscription",
    "usage"
  ],
  "tokenRequired": true,
  "tokenRef": "QAI_ASSISTANT_ACCESS_TOKEN",
  "apiPrefix": "/dsh-qai-all/api",
  "sectionId": "qai",
  "label": "Q AI 小助手",
  "order": 60
}
