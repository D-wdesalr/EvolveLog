# Evolve Log 模型代理（llm-proxy）

无状态 Serverless 转发函数：默认让前端不填任何 key 也能用模型增强建议。

调用链：**主 智谱 `glm-4.7-flash`（8s）→ 备 1 方舟 `doubao-seed-2-2-turbo-261215`（5s）→ 备 2 方舟 `deepseek-v4-1-flash-economy-261214`（5s）→ 全挂 502**。任一上游失败立刻尝试下一个，不重试同一模型；前端收到失败后沿用本地规则降级并提示「已切到本地分析」。

- 密钥只存在函数环境变量里，前端构建产物不含任何厂商 key。
- 零依赖：`index.mjs` 只使用 Web 标准 `Request` / `Response` / `fetch`，Cloudflare Workers 可直接运行。
- 不落库、不记 prompt 原文、不记 key / token；日志只记 `path / status / provider / model / ms / reason / promptChars / origin / tokenOk`。

## 文件

| 文件 | 说明 |
|---|---|
| `index.mjs` | 核心 `handle(request, env)` 与调用链、入口校验、CORS |
| `fc-entry.mjs` | 阿里云 FC 3.0 HTTP 触发器入口（事件 → `Request` → `handle`） |
| `dev.mjs` | 本地调试 HTTP 服务（默认 `:8787`） |
| `.env.example` | 变量名清单（无真实值） |

## 接口契约

### `POST /api/advice`

请求头：`Content-Type: application/json`，`X-App-Token: <APP_TOKEN>`（服务端配置了 `APP_TOKEN` 时才校验）。

请求体（≤ 16KB）：

```json
{ "prompt": "你是一个学习日志分析器。……" }
```

成功 200：

```json
{ "ok": true, "content": "<模型输出原文>", "provider": "zhipu", "model": "glm-4.7-flash", "ms": 1320 }
```

错误统一 `{ "ok": false, "error": { "code": "...", "message": "..." } }`：

| HTTP | code | 触发 |
|---|---|---|
| 400 | `invalid_request` | 非 JSON / 缺 prompt / 超长 / 请求体超 16KB |
| 403 | `forbidden_origin` | 有 Origin 但不在白名单 |
| 403 | `bad_token` | 配了 APP_TOKEN 而 header 不匹配 |
| 404 | `not_found` | 路径不是 `/api/advice` 或 `/health` |
| 405 | `method_not_allowed` | 非 POST |
| 502 | `upstream_failed` | 所有上游都失败 |
| 500 | `internal` | 代码异常兜底 |

### `GET /health`

```json
{ "ok": true, "providers": { "zhipu": true, "ark": true }, "version": "1" }
```

### CORS

`ALLOWED_ORIGINS` 逗号分隔。命中的 Origin 回显 `Access-Control-Allow-Origin: <该 Origin>`，并带 `Vary: Origin`、`Access-Control-Allow-Headers: content-type, x-app-token`、`Access-Control-Allow-Methods: POST, OPTIONS`、`Access-Control-Max-Age: 86400`；不命中不回 CORS 头，`OPTIONS` 返回 403。`/health` 与 `OPTIONS` 不查 token。

## 环境变量

| 变量 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `ZHIPU_API_KEY` | 是 | — | 智谱开放平台 API key |
| `ZHIPU_MODEL` | 否 | `glm-4.7-flash` | 主链模型（须为可关闭思考的模型） |
| `ZHIPU_TIMEOUT_MS` | 否 | `8000` | 主链超时 |
| `ARK_API_KEY` | 是 | — | 方舟 API key（建议为代理单独建一把） |
| `ARK_MODELS` | 否 | `doubao-seed-2-2-turbo-261215,deepseek-v4-1-flash-economy-261214` | 备链，逗号分隔、按序尝试 |
| `ARK_TIMEOUT_MS` | 否 | `5000` | 备链每个模型的超时 |
| `ARK_DAILY_MAX` | 否 | `200` | 方舟模型每日总调用上限（实例内存计数，尽力而为） |
| `ALLOWED_ORIGINS` | 是 | — | 逗号分隔：`https://37qa3p0sby3f8utkovu.traesite.cn,http://localhost:5173` |
| `APP_TOKEN` | 否 | 空 | 非空时校验 `X-App-Token`；与前端 `VITE_LLM_PROXY_TOKEN` 同值 |
| `MAX_PROMPT_CHARS` | 否 | `6000` | prompt 字符上限 |
| `MAX_BODY_BYTES` | 否 | `16384` | 请求体字节上限 |

前端构建期（命令行注入或 `.env.production.local`，不进 git）：

- `VITE_LLM_PROXY_URL=https://<函数地址>/api/advice`
- `VITE_LLM_PROXY_TOKEN=<与 APP_TOKEN 同值>`

> `VITE_LLM_PROXY_TOKEN` 会打进前端包，任何人 F12 可见；它不是秘密，只用来挡顺手拿 URL 白嫖。真正的成本兜底在方舟额度与 `ARK_DAILY_MAX`。

## 本地调试

```powershell
cd server/llm-proxy
Copy-Item .env.example .env
# 编辑 .env 填入 ZHIPU_API_KEY / ARK_API_KEY 等
node --env-file=.env dev.mjs
```

没有真实 key 也能验证入口校验（`/health`、`OPTIONS`、400 / 403 / 405）。

## 部署：阿里云函数计算 FC 3.0（首选）

1. 阿里云控制台 → 函数计算 FC 3.0 → 开通（需实名）。
2. 创建 **Web 函数**（或事件函数 + HTTP 触发器），运行时 **Node.js 20**，上传 `server/llm-proxy/` 代码包（不需要 `package.json` 或 `node_modules`），内存 128MB，函数超时设 **25s**（覆盖 8s + 5s + 5s 上游链）。
   - 事件函数入口填 `fc-entry.handler`。
3. 触发器：创建 **HTTP 触发器**，认证方式选「无需认证」（鉴权由 `APP_TOKEN` 做），记下访问地址。
4. 函数配置 → 环境变量：按上表填 `ZHIPU_API_KEY`、`ARK_API_KEY`、`ARK_MODELS`、`ALLOWED_ORIGINS`、`APP_TOKEN` 等，密钥选平台加密存储。
5. 限制：最大实例数设小（如 2）、单实例并发 1–2；开费用预警。
6. 前端：注入 `VITE_LLM_PROXY_URL='https://<地址>/api/advice'` 与 `VITE_LLM_PROXY_TOKEN='<APP_TOKEN>'` 后执行 `npm run release`，把 `dist/` 或单文件产物发布到 TRAE StaticWeb；若线上域名未写入 `ALLOWED_ORIGINS`，补上后重新验证预检。

## 部署：Cloudflare Workers（备选）

免费 10 万次/天（每次 10ms CPU，等待上游不计 CPU）。`workers.dev` 国内连通性先实测，不行就绑自有域名或放弃回 FC。

入口示例（新建 Worker，粘贴以下内容；环境变量在 Worker 设置里配置）：

```js
import { handle } from './index.mjs';

export default {
  async fetch(request, env) {
    return handle(request, env);
  }
};
```

把 `index.mjs` 一并上传（或打包）即可。

## 上线前自测

```bash
# 1) 探活（只报配没配 key，不回显值）
curl https://<函数地址>/health
# 期望：{"ok":true,"providers":{"zhipu":true,"ark":true},"version":"1"}

# 2) 预检
curl -i -X OPTIONS https://<函数地址>/api/advice \
  -H "Origin: https://37qa3p0sby3f8utkovu.traesite.cn"
# 期望：204 + Access-Control-Allow-Origin: https://37qa3p0sby3f8utkovu.traesite.cn

# 3) 正常请求（主链）
curl -X POST https://<函数地址>/api/advice \
  -H "Origin: https://37qa3p0sby3f8utkovu.traesite.cn" \
  -H "Content-Type: application/json" \
  -H "X-App-Token: <APP_TOKEN>" \
  -d '{"prompt":"<用样例日志拼一条>"}'
# 期望：provider:"zhipu"，content 是合法 JSON 数组字符串

# 4) 入口校验
curl -i -X POST https://<函数地址>/api/advice -H "Content-Type: application/json" -d '{}'            # 400
curl -i https://<函数地址>/api/advice                                                               # 405
curl -i -X POST https://<函数地址>/api/advice -H "X-App-Token: wrong" -H "Content-Type: application/json" -d '{"prompt":"x"}'  # 403（配了 APP_TOKEN 时）
```

故障切换自测：

- 把 `ZHIPU_API_KEY` 改错后重发 → 返回 `provider:"ark"`、`model:"doubao-seed-2-2-turbo-261215"`。
- 再把 `ARK_MODELS` 第一项改成不存在的模型 ID → 落到 `deepseek-v4-1-flash-economy-261214`。
- 清空 `ARK_API_KEY` → 502；前端表现为「已切到本地分析」。

## 排查

- 返回 403 `forbidden_origin`：检查 `ALLOWED_ORIGINS` 是否包含完整线上 Origin（协议 + 域名 + 端口，不含路径）。
- 返回 403 `bad_token`：检查函数 `APP_TOKEN` 与前端 `VITE_LLM_PROXY_TOKEN` 一致，且重建了前端产物。
- 返回 502 `upstream_failed`：`message` 里是简短原因码（如 `zhipu:http401 ark1:timeout ark2:empty`），不包含任何密钥；按原因码检查 key、额度、模型 ID。
- **方舟 `thinking` 字段**：当前两个备链模型都带 `thinking: { type: "disabled" }`。若某个方舟模型拒绝该参数（返回 4xx），在 `index.mjs` 的 `callUpstream` 里对 `provider === 'ark'` 去掉 `thinking` 字段即可（一行差异）；智谱主链必须保留，否则 4.7 默认开启思考。
- 云函数冷启动 1–3s 会拉长等待；前端超时 22s，正常不超时。
- 日志只输出结构化字段，不记录 prompt 原文、key、token。

## 停用 / 回滚

- 不传 `VITE_LLM_PROXY_URL` 重新构建 → 默认用户回到本地规则（配置了「自己接模型」的用户仍可用自己的接口）。
- 或在阿里云控制台停用 / 删除该函数；上游侧只改环境变量，不改代码。
