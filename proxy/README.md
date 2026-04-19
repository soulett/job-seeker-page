# AI 转发小后端

浏览器只请求同源 `/api/chat`，**真实 Key 仅在服务端** `OPENAI_API_KEY`（环境变量 / `.env`）。

## 使用

```bash
cd proxy
npm install
copy .env.example .env
# 编辑 .env，填写 OPENAI_API_KEY（及如需修改的 OPENAI_BASE_URL）
npm start
```

浏览器打开：**http://127.0.0.1:8780/**（不要再用 `file://` 打开 `index.html`，否则无法请求 `/api/chat`）。

## 环境变量

| 变量 | 说明 |
|------|------|
| `PORT` | 本地端口，默认 `8780` |
| `OPENAI_BASE_URL` | 上游 OpenAI 兼容根路径，默认 `http://8.155.50.59:8070/v1` |
| `OPENAI_API_KEY` | 上游 Bearer Token，**必填** |

## 部署到公网时

把本服务放在 HTTPS 后，并建议加：登录、限流、IP 白名单等，避免他人刷你的上游额度。
