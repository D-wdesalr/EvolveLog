# Evolve Log 模型代理方案

> 文档版本：v1.1 · 定稿日期：2026-12-19
> 状态：方案已定稿，**尚未改动任何代码**（按 WBS 逐步实施，每步 diff 经确认后再继续）
> 存放位置：`plans/`（`doc/` 为只读历史文档，本方案不改动 `doc/` 下任何文件）

**变更记录**

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-19 | 初稿：智谱主力 + 方舟备份的 Serverless 代理方案，保留「自己填方舟 key」直连路径 |
| v1.1 | 2026-12-19 | 按确认调整：**取消「用户填自己的 key」主路径**，默认一律走内置代理模型；改为提供一个「自己接模型」入口（模型名称 + 对应 key + 可选接口地址），旧 `modelKey` 自动迁移 |

## 0. 决策摘要

| # | 事项 | 结论 |
|---|---|---|
| 1 | 为什么做 | 现在生成模型建议要用户自己填火山方舟 API key，评审 / 新用户门槛高 |
| 2 | 做法 | 加一个无状态 Serverless 代理，作为唯一持有密钥的地方；**默认不填任何东西也能用模型** |
| 3 | 调用链 | 主：智谱 `glm-4.7-flash`（长期免费）→ 备 1：方舟 `doubao-seed-2-2-turbo-261215` → 备 2：方舟 `deepseek-v4-1-flash-economy-261214` → 全挂：本地规则 |
| 4 | 代理托管 | 阿里云函数计算 FC 3.0 · HTTP 触发器（首选）；Cloudflare Workers（备选） |
| 5 | 用户自己的模型 | 不再要求用户填 key；只在设置里留一个**「自己接模型」入口**：填模型名称 + 对应 key（+ 可选接口地址），配置后直连用户自己的模型、不走代理；没配置就用内置代理 |
| 6 | 隐私开关 | 新增「模型增强」开关，默认开；关闭后不发任何网络请求，全走本地规则 |
| 7 | 《产品定义》 | **不更新**（`doc/` 只读）；差异记在本文附录 A 与 README |
| 8 | 方舟模型 | 控制台已开通 3 个：`doubao-seed-2-1-lite-260915`（自定义入口的默认示例 / 旧数据迁移默认模型名）、`Doubao-Seed-2.2-turbo`、`DeepSeek-V4.1-Flash 经济版`（后两个作代理备 1 / 备 2） |
| 9 | 旧数据迁移 | 旧版存过 `modelKey` 的：`sanitize` 时自动补 `modelName = CONFIG.LLM_MODEL`（即 lite），无感变成「自己接模型」配置；没存过的什么都不变 |

---

## 1. 背景、目标与边界

### 1.1 背景

- 当前模型建议只在 `settings.modelKey` 有值时才触发（`src/advice/llm.ts` L332–333、`src/ui/init.ts` L206 / L548），而 key 需要用户自己去火山方舟注册、建 key、再粘贴回来。评审打开在线链接后要看 AI 效果，门槛过高。
- 已实测：智谱 `glm-4.7-flash` 长期免费，但浏览器预检被 CORS 拦截（见 3.4），所以必须有一个代理。
- 你在火山方舟控制台已开通 3 个模型（见 0 节 #8）。上一轮决定不再以「用户填自己的 key」作为默认路径，改为「默认走代理 + 可选自己接模型」。

### 1.2 目标

1. 不填任何 key 的新用户 / 评审：封存当天日志 → 自动出模型建议（内置代理，主链优先）。
2. 任一上游失败自动切换，不弹错、不阻塞；全挂回落到现有本地规则引擎。
3. 密钥只存在函数环境变量里，前端构建产物不含任何厂商 key。
4. 想接自己模型的用户有入口：在设置里填「模型名称 + key（+ 可选接口地址）」，配置后请求直连自己的模型，不经过内置代理。
5. 用户对「记录会发给模型服务」有知情权和关闭权（开关 + 文案）。
6. 现有的降级 / 频控 / 校验 / 落库逻辑全部不动。

### 1.3 非目标

- 不做账号体系、跨设备同步、云端存储。
- 不做持久化按 IP 限流（v1 只做入口校验 + 上游额度上限；v2 再考虑 KV / Redis）。
- 不再保留「填自己的火山方舟 key」作为第二套并列 UI —— 旧字段并入「自己接模型」入口（见 5.6 迁移）。
- 不改 `doc/`、`legacy/`、路由、样式，以及记录 / 建议 / 周评 / TDS 的业务规则。

### 1.4 硬约束

- 主交付仍是 `dist/` 纯静态部署 TRAE StaticWeb；离线单文件包 `dist-offline/index.html` 仍须 < 300KB。
- 不经同意不改代码 / 文档：本文档只是方案；后续每一步改动先给 diff 再落地。
- 不改《产品定义》。

---

## 2. 总体架构

```
浏览器 SPA（TRAE StaticWeb / 离线包）
  │
  │  情形 A（默认）：没配「自己的模型」且「模型增强」开着
  │      POST {PROXY_URL}/api/advice   { prompt }   （请求里没有任何厂商 key）
  ▼
Serverless 代理（阿里云 FC 3.0 · HTTP 触发器）
  ├─ 0) 入口校验：方法 / Origin 白名单 / X-App-Token / JSON / prompt ≤ 6000 字
  ├─ 1) 主：智谱 glm-4.7-flash                超时 8s
  │       失败（非 2xx / 超时 / 空内容 / error 字段 / 1302 限流 …）
  ├─ 2) 备 1：方舟 doubao-seed-2-2-turbo-261215       超时 5s
  │       失败
  ├─ 3) 备 2：方舟 deepseek-v4-1-flash-economy-261214  超时 5s
  │       失败
  └─ 4) 502 { ok:false, error } → 前端沿用现有降级：本地规则 +「已切到本地分析」

  │
  │  情形 B（可选）：「自己接模型」已配置 且「模型增强」开着
  │      浏览器直接 POST 用户填的接口（默认火山方舟，可填其他 OpenAI 兼容地址）
  │      Authorization: Bearer <用户自己的 key>（只在本机，不经过代理）
  │      失败 → 本地规则 +「已切到本地分析」（不回落代理）

  │
  │  情形 C：「模型增强」关闭（或未配置代理）
  └──────  只用本地规则，不发任何网络请求
```

前后端之间是一套自定义小契约（见第 4 节）；代理内部再转成两家的 OpenAI 风格请求。

---

## 3. 上游选型与调用参数

### 3.1 代理的调用链（情形 A）

| 顺序 | 提供方 | 模型 ID（env 可改） | 单次超时 | 参考价（元 / 百万 tokens） | 备注 |
|---|---|---|---|---|---|
| 主 | 智谱 BigModel | `glm-4.7-flash` | 8000 ms | 免费（输入 / 输出 / 缓存全免） | 长期免费；免费档并发很低（约 1，第三方资料，以控制台为准），排队 / 1302 时自动切备 |
| 备 1 | 火山方舟 | `doubao-seed-2-2-turbo-261215` | 5000 ms | 输入 1.50 / 输出 7.50（输入 ≤1024 tokens 档） | 深度思考模型，**必须传 `thinking:{type:"disabled"}`**；官方「深度思考」文档的示例用的就是它 + disabled |
| 备 2 | 火山方舟 | `deepseek-v4-1-flash-economy-261214` | 5000 ms | 空闲 输入 0.80 / 输出 3.20；高峰 1.60 / 6.40 | 深度思考模型；经济版与标准版权重相同、价格更低、速度略慢；模型 ID 以控制台「模型详情」为准（另有 -261017 旧版） |

时间预算：8s + 5s + 5s = 18s（最坏）+ 平台开销 ≈ 19s < 前端 `LLM_TIMEOUT` 22s。

**方舟已开通的 3 个模型与角色**

| 已开通模型 | 在方案里的角色 |
|---|---|
| `doubao-seed-2-1-lite-260915` | 「自己接模型」入口走默认方舟地址时的示例模型名；旧 `modelKey` 数据迁移后的默认 `modelName`；想纳入代理备链就把它追加到 `ARK_MODELS` 末尾，不改代码 |
| `doubao-seed-2-2-turbo-261215` | 代理备 1 |
| `deepseek-v4-1-flash-economy-261214` | 代理备 2 |

**免费额度**：方舟「首次开通语言模型，每个模型立享 50 万免费 tokens」（以控制台「开通管理 → 免费额度」显示为准）；智谱 `glm-4.7-flash` 本身免费。即使 50 万用完，按上表价格：单次请求约 1000 tokens 输入 + 400 tokens 输出 ≈ 备 1 约 0.0045 元/次、备 2 约 0.002 元/次（空闲），由 `ARK_DAILY_MAX` 兜底（见第 7 节）。

### 3.2 统一请求体与差异

**代理 → 任一上游**（情形 A）：

```json
{
  "model": "<链路上的模型 ID>",
  "messages": [{ "role": "user", "content": "<prompt>" }],
  "temperature": 0.4,
  "max_tokens": 1200,
  "thinking": { "type": "disabled" }
}
```

- **智谱**：端点 `https://open.bigmodel.cn/api/paas/v4/chat/completions`，`Authorization: Bearer $ZHIPU_API_KEY`。GLM-4.7 系列**默认开启 Thinking**，必须显式 `thinking: {type:"disabled"}` 才直接出答案（否则推理内容会占 `max_tokens`、变慢）。GLM-5.x 系列强制思考不能关闭——所以锁定 4.7-flash，未来换模型必须选「可关思考」的。
- **方舟**：端点 `https://ark.cn-beijing.volces.com/api/v3/chat/completions`，`Authorization: Bearer $ARK_API_KEY`，与现行前端发送的 body 完全一致。`thinking.type = "disabled"` 是方舟 Chat API 的标准取值（`enabled` 强制开、`disabled` 强制关）。
- **上线前实测验**（写进自测清单）：两条 curl 分别打两个方舟模型，确认 `thinking:disabled` 被接受、`choices[0].message.content` 直接有中文 JSON、无 `reasoning_content` 混入。若某个模型拒绝该参数，代理对「方舟模型」去掉 `thinking` 字段即可（一行差异，记进 `server/llm-proxy/README.md`）。
- DeepSeek-V4.1-Flash 系列在思考模式下 temperature 不生效；我们关闭了思考，无影响。

**浏览器 → 用户自己的模型**（情形 B，直连）：

```json
// 接口地址留空（= 火山方舟，默认）：
{ "model": "<用户填的模型名称>", "messages": [{ "role":"user", "content":"<prompt>" }],
  "temperature": 0.4, "max_tokens": 1200, "thinking": { "type": "disabled" } }

// 接口地址填了其他 OpenAI 兼容服务：去掉 thinking 字段，max_tokens 提到 2000
{ "model": "<用户填的模型名称>", "messages": [{ "role":"user", "content":"<prompt>" }],
  "temperature": 0.4, "max_tokens": 2000 }
```

- 规则简单可解释：**走默认方舟地址 → 沿用现行请求体（含 `thinking:disabled`，已验证）；填了别的接口地址 → 不带 `thinking`（很多 OpenAI 兼容服务不认这个字段，会 400），`max_tokens` 放宽到 2000 容忍思考型模型的推理消耗。**
- 限制说明（写进设置页提示）：自定义地址是从浏览器直连，**对方接口必须允许浏览器跨域（CORS）**——方舟实测可以，智谱预检不通过，其他家以实测为准；不允许跨域时会回落本地规则并提示「已切到本地分析」。

### 3.3 成功判定与失败切换

- **成功**：HTTP 2xx 且响应体无 `error` 字段，且 `choices[0].message.content` 去空白后非空。
- **失败**（含 4xx/5xx、超时、网络错误、空内容、智谱 1302 速率 / 1305 过载）→ 立刻尝试链路上的下一个模型；**不重试同一模型**（避免把最坏时延翻倍）。
- 情形 B 只有用户自己的模型一个上游：失败 → 本地规则（**不回落代理**，避免用户的数据在他不知情时发给内置模型服务）。
- 三家都失败 → 502 `upstream_failed`，`message` 只放简短原因码（如 `zhipu:timeout ark1:http401 ark2:empty`），不含密钥、不透传上游响应体。

### 3.4 为什么必须代理（实测记录，2026-12-19）

- 智谱 `open.bigmodel.cn`：`OPTIONS` 预检响应只有 `Vary: Origin`，**没有** `Access-Control-Allow-Origin`；带 `Origin` 的真实 `POST` 响应才带 `ACAO`。浏览器对带 `Authorization` 的跨域 POST 必先发预检 → 直连必然被拦。
- 火山方舟 / 阿里云百炼：预检正常回 `ACAO`（方舟回显 Origin，百炼 `*`）—— 所以方舟能作为「自己接模型」默认地址直连。
- 结论：要「免填 key」只能用代理；代理顺带把 key 藏到服务端，比「内置 key 打进前端包」更安全。

---

## 4. 代理接口契约

Base URL：函数地址（阿里云 FC 默认测试域名，形如 `https://<id>.fcapp.run`）。

### 4.1 `POST /api/advice`

请求头：

- `Content-Type: application/json`
- `X-App-Token: <APP_TOKEN>`（服务端配置了 `APP_TOKEN` 时才校验）

请求体（≤ 16KB）：

```json
{ "prompt": "你是一个学习日志分析器。……" }
```

- `prompt`：string，去首尾空白后 1–6000 字；其它字段一律忽略（前端固定只发 prompt）。
- 上限 `MAX_PROMPT_CHARS=6000`。当前提示词 = 固定模板 + 当天记录 + 7 天摘要，远小于此。

200 响应：

```json
{ "ok": true, "content": "<模型输出原文，仍是 JSON 数组字符串>", "provider": "zhipu", "model": "glm-4.7-flash", "ms": 1320 }
```

- `provider ∈ "zhipu" | "ark"`；方舟再细分看 `model` 字段。
- `content` 原样回传。前端 `LLM.validate` 照旧做 JSON / 条数 / 字数 / 禁词 / 依据校验 —— **代理不做任何业务校验**。

错误响应统一 `{ "ok": false, "error": { "code": "...", "message": "..." } }`：

| HTTP | code | 触发 |
|---|---|---|
| 400 | `invalid_request` | 非 JSON / 缺 prompt / 超长 / 请求体超 16KB |
| 403 | `forbidden_origin` | 有 Origin 但不在白名单 |
| 403 | `bad_token` | 配了 APP_TOKEN 而 header 不匹配 |
| 405 | `method_not_allowed` | 非 POST（OPTIONS 单独处理） |
| 502 | `upstream_failed` | 三家都失败 |
| 500 | `internal` | 代码异常兜底 |

### 4.2 `GET /health`

200：`{ "ok": true, "providers": { "zhipu": true, "ark": true }, "version": "1" }`。只报「配没配 key」，不报 key 内容、不回显环境变量。用于部署后探活。

### 4.3 CORS

- 允许的 Origin 来自 `ALLOWED_ORIGINS`（逗号分隔）。命中则回：`Access-Control-Allow-Origin: <该 Origin>`、`Vary: Origin`、`Access-Control-Allow-Headers: content-type, x-app-token`、`Access-Control-Allow-Methods: POST, OPTIONS`、`Access-Control-Max-Age: 86400`。不命中不回任何 CORS 头。
- `OPTIONS` 命中白名单 → 204 无 body；不命中 → 403 无 CORS 头。
- 不用 `*`：只回显白名单 Origin，将来加 Cookie 也不返工。
- `/health`、`OPTIONS` 不查 token；`/api/advice` 查 Origin（有则查）与 token。

### 4.4 日志

每次调用打一行结构化日志：`{ path, status, provider, model, ms, reason, promptChars, origin, tokenOk }`。**不记 prompt 原文、不记任何 key、不记 IP 地理信息**。

---

## 5. 前端改动清单（7 个文件 + README）

> 行号按当前 HEAD（`536f033`）；全部在实施阶段才动。

### 5.1 `src/domain/config.ts`

`LLM_*` 常量（L42–48）：

| 常量 | 现值 | 新值 / 新用途 |
|---|---|---|
| `LLM_ENDPOINT` | 方舟 chat/completions 地址 | 不动；现在是「自己接模型」**接口地址留空时的默认地址** |
| `LLM_MODEL` | `doubao-seed-2-1-lite-260915` | 不动；现在是旧 `modelKey` 数据迁移时的默认 `modelName`（也作设置页示例） |
| `LLM_TIMEOUT` | `15000` | `22000` |
| `LLM_PROXY_ENDPOINT` | — | `(import.meta.env.VITE_LLM_PROXY_URL \|\| '').trim()` |
| `LLM_PROXY_TOKEN` | — | `(import.meta.env.VITE_LLM_PROXY_TOKEN \|\| '').trim()` |
| `LLM_DAILY_LIMIT` / `LLM_MAX_ADVICE` / `LLM_MIN_ADVICE` | 3 / 3 / 2 | 不动 |

说明：`VITE_*` 是 Vite 构建期注入，改它必须重新构建。**不传 `VITE_LLM_PROXY_URL` 时 `LLM_PROXY_ENDPOINT` 为空串 → 没配自定义模型就只剩本地规则（回滚开关）；配了自定义模型仍可用。** 离线包 `build:single` 同样打入该值；断网时 fetch 失败自动回落本地规则。

### 5.2 `src/advice/llm.ts`

1. 新增 `sendProxy(prompt): Promise<SendResult>`：
   - POST `CONFIG.LLM_PROXY_ENDPOINT`，headers：`Content-Type: application/json` +（有 token 时）`X-App-Token`；body `JSON.stringify({ prompt })`。
   - 超时 / AbortController 骨架与原有发送逻辑共用（抽一个内部 `postJson(url, headers, body)`）。
   - 返回 `{ ok:true, content: data.content }`；非 2xx 或 `data.ok !== true` → `{ ok:false, error:'proxy', status, retryable:false }`。**`retryable` 恒 false**：主备切换在代理内部完成，前端不再二次尝试，也不多吃一次每日额度。
2. `sendOnce(apiKey, prompt)` 改造为 **`sendCustom(prompt, custom)`**（参数 `custom = { modelName, modelKey, endpoint }`）：
   - URL：`custom.endpoint || CONFIG.LLM_ENDPOINT`；headers：`Content-Type: application/json`、`Authorization: Bearer <modelKey>`。
   - body：`model = custom.modelName`、`messages`、`temperature: 0.4`；`max_tokens = custom.endpoint ? 2000 : 1200`；`custom.endpoint` 为空（走方舟）时附带 `thinking: { type: 'disabled' }`，**填了其他地址时不要带这个字段**（见 3.2）。
   - 其余（超时、non-2xx 判定、`data.error` 判定、`retryable`）沿用现行 `sendOnce` 逻辑不动。
3. `run()`（L331–351）入口判断：

```
var enhance = db.settings.modelEnhance !== false;
var custom = {
  modelName: db.settings.modelName.trim(),
  modelKey: db.settings.modelKey.trim(),
  endpoint: db.settings.modelEndpoint.trim()
};
var customReady = !!custom.modelName && !!custom.modelKey;
var useProxy = !!CONFIG.LLM_PROXY_ENDPOINT;
if (!enhance || (!customReady && !useProxy)) return { status:'skip', reason:'nokey' };
...
var send = customReady ? sendCustom(prompt, custom) : sendProxy(prompt);
```

优先级：**配置了「自己接模型」→ 只走自己的模型（失败落本地，不回落代理）；没配置 → 走内置代理 → 全挂落本地**。
`attempt()` 其余部分（`llmConsume` 每日频控、超时、round===0 重试、`LLM.validate`、`status:'local'` 降级）不动——`sendProxy` 的 retryable 恒 false，所以代理路径不会重试；自定义路径沿用旧的「网络 / 5xx 重试一次」语义。

### 5.3 `src/ui/init.ts`

- 新增 `modelReady()`：

```
function modelReady(): boolean {
  var custom = !!(STATE.db.settings.modelName && STATE.db.settings.modelKey);
  return STATE.db.settings.modelEnhance !== false &&
    (custom || !!CONFIG.LLM_PROXY_ENDPOINT);
}
```

- L206 `if (!STATE.db.settings.modelKey) return;` → `if (!modelReady()) return;`
- L548 `if (STATE.db.settings.modelKey) { … }` → `if (modelReady()) { … }`（封存后走 `llmPending` + `enhanceAdvices`）
- data-action 分发：
  - `model-enhance-toggle` → `ACTIONS.setModelEnhance(!on)` → `STATE.ui.modelNote` → `RENDER.settings()`
  - `model-save` 旧处理改为读三个输入框 `customModelName` / `customModelKey` / `customModelEndpoint` → `ACTIONS.setCustomModel(name, key, endpoint)`；成功 / 报错提示沿用 `STATE.ui.modelNote` 机制（新增 `empty_name` / `empty_key` / `bad_endpoint` 等 reason 文案）
  - `model-clear` → `ACTIONS.clearCustomModel()` → 提示「已清除，回到内置免费模型。」
- `enhanceAdvices` 其余（token、`llmBusy`、`applyModelAdvices`、「已切到本地分析」、「今天 N 次模型调用用完了」）**不动**。

### 5.4 `src/ui/render.ts`

`modelKeyState`（L1228–1233）改名为自定义模型状态 `customModelState`，三态：

| 条件 | 文案 |
|---|---|
| `modelName && modelKey` | `已配置 · ${modelName} · key ${UTIL.maskKey(modelKey)}` |
| 都没配、`LLM_PROXY_ENDPOINT` 非空 | `未配置 · 使用内置免费模型` |
| 都没配、无代理 | `未配置 · 只用本地规则` |

- `modelEnhanceState` / `modelEnhanceBtn`（新增渲染，在 `RENDER.settings()` 里）：
  - 开：note `已开启 · 封存时用模型增强建议`，按钮 `关闭模型增强`
  - 关：note `已关闭 · 只用本地规则，不发出任何请求`，按钮 `开启模型增强`
- `customModelClear` 的显隐：按「是否已配置（modelName 或 modelKey 非空）」。
- 其它 `RENDER.*` 不动。

### 5.5 `src/views/SettingsView.vue` 文案（原文 → 新文）

**模型卡（L54–70）**

- 描述 `settings-group__desc`
  - 原：`默认用本地规则生成建议；填了自己的 key 才会把当天记录发给模型服务用于增强，失败会切回本地，不影响记录与建议。`
  - 新：`默认用内置免费额度增强建议（智谱 GLM-4.7-Flash，失败时切到火山方舟）；封存当天记录时会把当天记录与最近 7 天摘要发给模型服务。失败会自动回到本地规则，不影响记录与建议。`
- 新增「模型增强」一行（放在最前）：

```html
<div class="settings-row">
  <div class="settings-row__text">
    <p class="settings-row__name">模型增强</p>
    <p class="settings-row__note" id="modelEnhanceState">已开启 · 封存时用模型增强建议</p>
  </div>
  <button class="button-quiet settings-row__action" type="button" data-action="model-enhance-toggle" id="modelEnhanceBtn">关闭模型增强</button>
</div>
```

- 原来的「模型 key」行 / 输入框整体替换为**折叠的「自己接模型」块**（用原生 `<details>`，默认收起）：

```html
<details class="settings-advanced">
  <summary>自己接模型（可选）</summary>
  <p class="settings-note">不配置就用上面的内置免费模型。配置后，封存时的请求直接发到你填的接口，不经过内置代理；失败会回到本地规则。</p>
  <p class="settings-row__name">模型名称</p>
  <input class="settings-input" id="customModelName" type="text" spellcheck="false" autocomplete="off" placeholder="如 doubao-seed-2-2-turbo-261215">
  <p class="settings-row__name">模型 key</p>
  <input class="settings-input" id="customModelKey" type="password" spellcheck="false" autocomplete="off" placeholder="只存在这台设备">
  <p class="settings-row__name">接口地址（可选）</p>
  <input class="settings-input" id="customModelEndpoint" type="url" spellcheck="false" autocomplete="off" placeholder="留空使用火山方舟；其他 OpenAI 兼容地址需允许浏览器跨域">
  <div class="settings-actions">
    <button class="button-quiet" type="button" data-action="model-save">保存我的模型</button>
    <button class="link-button" type="button" id="modelClear" data-action="model-clear" hidden>清除我的模型</button>
  </div>
  <p class="settings-row__note" id="customModelState">未配置 · 使用内置免费模型</p>
</details>
```

- 风险提示 `settings-risk`
  - 原：`不填 key 时，分析全部在本地完成，不会发出任何请求。填了之后，当天记录会发给模型服务；key 只存在这台设备，导出时不会带出。`
  - 新：`开启模型增强时：默认把当天记录与最近 7 天摘要发给内置模型服务（智谱 / 火山方舟），不带账号、设备标识或内置 key；配置了自己的模型后，请求直接发到你填的接口，不再经过内置代理。关闭开关后不发出任何请求。自己的 key 只存在这台设备，导出时不会带出。`

**隐私卡（L72–79）**

- 首行 lead
  - 原：`数据只存在这个浏览器里。不上传、不需要账号。换设备请用导出。`
  - 新：`记录只存在这个浏览器里，不需要账号。唯一的外发：开启「模型增强」并封存当天记录时，当天记录与最近 7 天摘要会发给模型服务（默认内置代理，配置了自己的模型则只发给你填的接口），不附带身份信息，可随时关闭。换设备请用导出。`
- 第 2 段：`数据只存在用户自己的浏览器里，不收集、不上传、不做用户画像。`
  - 新：`记录与建议只存在用户自己的浏览器里，不收集、不做用户画像；只有开启模型增强时，才把当天的记录文本发给模型服务，不写库、不关联身份。`
- 其余段落不动。

### 5.6 `src/domain/types.ts` / `src/storage/db.ts` / `src/stores/actions.ts`

- `types.ts` `Settings`（L46–53）改为：

```
export interface Settings {
  theme: string
  onboarded: boolean
  sampleInjected: boolean
  sampleDays: string[]
  dismissed: string[]
  modelKey: string        // 自己的模型 key（复用旧字段名，导出时仍被清空）
  modelName: string       // 新增：自己的模型名称
  modelEndpoint: string   // 新增：自己的接口地址；空串 = 默认火山方舟
  modelEnhance: boolean   // 新增：模型增强开关
}
```

- `db.ts` `emptyDB().settings`（L25–32）补 `modelName: ''`、`modelEndpoint: ''`、`modelEnhance: true`。
- `sanitize`（L205 附近）补：

```
clean.settings.modelKey = typeof settings.modelKey === 'string' ? settings.modelKey : '';
clean.settings.modelName = typeof settings.modelName === 'string' ? settings.modelName.trim() : '';
clean.settings.modelEndpoint = typeof settings.modelEndpoint === 'string' &&
  /^https?:\/\/\S+$/i.test(settings.modelEndpoint.trim()) ? settings.modelEndpoint.trim() : '';
clean.settings.modelEnhance = settings.modelEnhance !== false;
// 旧数据迁移：旧版存过 key 但没有 modelName → 视为「自己的模型 = 当初那个方舟 lite」
if (clean.settings.modelKey && !clean.settings.modelName) clean.settings.modelName = CONFIG.LLM_MODEL;
```

**不升 `VERSION`（仍为 5）**，旧数据读入自动补齐 / 迁移。
- `actions.ts`：删除 `setModelKey` / `clearModelKey`（L433–446），替换为：

```
setCustomModel: function (name, key, endpoint) {
  var n = String(name == null ? '' : name).trim();
  var k = String(key == null ? '' : key).trim();
  var e = String(endpoint == null ? '' : endpoint).trim();
  if (!n) return { ok: false, reason: 'empty_name' };
  if (n.length > 128) return { ok: false, reason: 'long' };
  if (!k) return { ok: false, reason: 'empty_key' };
  if (k.length > 4096) return { ok: false, reason: 'long_key' };
  if (/\s/.test(k)) return { ok: false, reason: 'space' };
  if (e && (!/^https?:\/\/\S+$/i.test(e) || e.length > 512)) return { ok: false, reason: 'bad_endpoint' };
  STATE.db.settings.modelName = n;
  STATE.db.settings.modelKey = k;
  STATE.db.settings.modelEndpoint = e;
  if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
  return { ok: true };
},
clearCustomModel: function () {
  STATE.db.settings.modelName = '';
  STATE.db.settings.modelKey = '';
  STATE.db.settings.modelEndpoint = '';
  if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
  return { ok: true };
},
setModelEnhance: function (on) {
  STATE.db.settings.modelEnhance = on !== false;
  if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
  return { ok: true };
}
```

- `exportText`（L383–388）保持只清 `modelKey`；`modelName` / `modelEndpoint` / `modelEnhance` 随导出走（非敏感，属于用户配置）。

### 5.7 `README.md`

- 「常用命令」附近补构建环境变量说明（`VITE_LLM_PROXY_URL` / `VITE_LLM_PROXY_TOKEN`）与指向 `server/llm-proxy/README.md`。
- 「回归验证 · 建议流」：
  - 第 6 条改写：`关闭模型增强时，生成建议全程无网络请求（DevTools Network 为空）`
  - 第 7 条改写：`配置一个错误的自定义模型（错 key / 错地址）→ 生成建议时提示「已切到本地分析」`
  - 新增：`不填任何东西、模型增强开 → 封存 → 走代理出模型建议`、`断开代理 / 上游 → 提示「已切到本地分析」`、`旧数据带 modelKey 无 modelName → 自动迁移为 lite 自定义模型`
- 新增「模型代理」一节：架构一行 + 环境变量表 + 停用 / 回滚方法（不传 env 重建）。

### 5.8 明确不改

`doc/**`（产品定义等全部不动）、`legacy/**`、`src/router/**`、`src/styles/**`、`src/advice/engine.ts`、`src/advice/derive.ts`、`llm.ts` 的 `prompt`（L50–104） / `validate`（L185–243） / `normalizeItem`、`STORE.llmConsume`、`applyModelAdvices`、`vite.config.ts` 的构建配置。

---

## 6. 代理端（新增）设计

### 6.1 目录结构

```
server/llm-proxy/
  index.mjs        # 核心：export async function handle(request, env) → Response（Web 标准 Request/Response/fetch，零依赖）
  fc-entry.mjs     # 阿里云 FC 3.0 HTTP 触发器入口适配（把 event 转成 Request 再调 handle，约 15 行）
  dev.mjs          # 本地调试：node --env-file=.env dev.mjs（http.createServer 包装 handle，默认 :8787）
  .env.example     # 变量名清单（无真值）
  README.md        # 部署步骤（阿里云 FC 3.0 主 / Cloudflare Workers 备）+ curl 自测命令 + 排查
```

- Cloudflare Workers 入口：`export default { fetch(req, env) { return handle(req, env) } }`，模板写进 README。
- `server/` 不参与 Vite 构建，不影响前端包体与 300KB 闸门。
- **`.env` 与任何真 key 不入库**：`.gitignore` 追加 `server/llm-proxy/.env`。

### 6.2 环境变量

**函数侧**

| 变量 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `ZHIPU_API_KEY` | 是 | — | 智谱开放平台 API key |
| `ZHIPU_MODEL` | 否 | `glm-4.7-flash` | 主链模型 |
| `ZHIPU_TIMEOUT_MS` | 否 | `8000` | 主链超时 |
| `ARK_API_KEY` | 是 | — | 方舟 API key（建议单独建一把给代理） |
| `ARK_MODELS` | 否 | `doubao-seed-2-2-turbo-261215,deepseek-v4-1-flash-economy-261214` | 备链，逗号分隔、按序尝试；每个模型超时 `ARK_TIMEOUT_MS` |
| `ARK_TIMEOUT_MS` | 否 | `5000` | 备链每个模型的超时 |
| `ARK_DAILY_MAX` | 否 | `200` | 方舟模型每日总调用上限（实例内存计数，尽力而为） |
| `ALLOWED_ORIGINS` | 是 | — | 逗号分隔：`https://<TRAE 线上域名>,http://localhost:5173` |
| `APP_TOKEN` | 否 | 空 | 非空时校验 `X-App-Token`；与前端 `VITE_LLM_PROXY_TOKEN` 同值 |
| `MAX_PROMPT_CHARS` | 否 | `6000` | prompt 上限 |
| `MAX_BODY_BYTES` | 否 | `16384` | 请求体上限 |

**前端构建期**（命令行注入或 `.env.production.local`，不进 git）

- `VITE_LLM_PROXY_URL=https://<函数地址>/api/advice`
- `VITE_LLM_PROXY_TOKEN=<与 APP_TOKEN 同值>`

> `VITE_LLM_PROXY_TOKEN` 会打进前端包，任何人 F12 可见——它不是秘密，只是挡「顺手拿 URL 白嫖」的门槛。真正的成本兜底在方舟额度与 `ARK_DAILY_MAX`。

### 6.3 `handle(request, env)` 流程（伪代码）

```
url = new URL(request.url)
if path == '/health' && method GET → 200 { ok, providers:{ zhipu:!!ZHIPU_API_KEY, ark:!!ARK_API_KEY } }
if method == OPTIONS → origin 在白名单 ? 204 + CORS 头 : 403
if path != '/api/advice' → 404
if method != POST → 405
origin = headers.Origin; origin 存在且不在白名单 → 403 forbidden_origin（不带 CORS 头）
if APP_TOKEN 已配置且 X-App-Token 不匹配 → 403 bad_token
body 超 MAX_BODY_BYTES → 400；JSON.parse 失败 → 400
prompt = String(json?.prompt ?? '').trim(); 空或超 MAX_PROMPT_CHARS → 400

for p of [{provider:'zhipu', model: ZHIPU_MODEL, timeout: ZHIPU_TIMEOUT_MS},
          ...ARK_MODELS 拆分的每项 → {provider:'ark', model: m, timeout: ARK_TIMEOUT_MS}] :
    r = await callUpstream(p, prompt)      // AbortController 超时；记录 ok / reason / ms
    if r.ok → 200 { ok:true, content:r.content, provider:p.provider, model:p.model, ms } + CORS
return 502 { ok:false, error:{ code:'upstream_failed', message: reasons.join(' ') } } + CORS
catch → 500 { ok:false, error:{ code:'internal', message:'internal' } }
```

`callUpstream`：

1. 方舟路径先查 `ARK_DAILY_MAX`：当日计数达上限 → 直接 `{ ok:false, reason:'daily_cap' }`，不发起调用。
2. 组请求体（见 3.2）→ `fetch(url, { method:'POST', headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer ' + key }, body, signal })`。
3. 非 2xx / JSON 解析失败 / 响应含 `error` 字段 / `choices[0].message.content` 为空 → `{ ok:false, reason }`；否则 `{ ok:true, content }`。

### 6.4 部署步骤（阿里云 FC 3.0，照做即可）

1. 阿里云控制台 → 函数计算 FC 3.0 → 开通（需实名）。
2. 创建 **Web 函数**（或事件函数 + HTTP 触发器），运行时 **Node.js 20**，上传 `server/llm-proxy/` 代码包，内存 128MB，函数超时设 **25s**（覆盖 18s 上游链）。
3. 触发器：创建 **HTTP 触发器**，认证方式选「无需认证」（鉴权由我们自己的 `APP_TOKEN` 做），记下访问地址。
4. 函数配置 → 环境变量：按 6.2 填 `ZHIPU_API_KEY`、`ARK_API_KEY`、`ARK_MODELS`、`ALLOWED_ORIGINS`、`APP_TOKEN` 等，密钥选平台加密存储。
5. 限制：最大实例数设小（如 2）、单实例并发 1–2；开费用预警。
6. 自测（README 给完整命令）：
   - `curl https://<地址>/health` → `{"ok":true,...}`
   - `curl -X POST https://<地址>/api/advice -H 'Origin: https://<线上域名>' -H 'Content-Type: application/json' -H 'X-App-Token: <token>' -d '{"prompt":"<用样例日志拼一条>"}'` → `provider:"zhipu"`，`content` 是合法 JSON 数组。
   - 故意改错 `ZHIPU_API_KEY` 再发布 → `provider:"ark"`、`model:"doubao-seed-2-2-turbo-261215"`；再把 `ARK_MODELS` 第一项改成不存在的模型 → 落到 `deepseek-v4-1-flash-economy-261214`。
   - 清空 `ARK_API_KEY` → 502；页面上表现为「已切到本地分析」。
7. 前端：`$env:VITE_LLM_PROXY_URL='https://<地址>/api/advice'; $env:VITE_LLM_PROXY_TOKEN='<APP_TOKEN>'; npm run release` → 部署 `dist/` 到 TRAE StaticWeb → 把线上域名补进 `ALLOWED_ORIGINS`（若此前未知）。
8. 备选 Cloudflare Workers：免费 10 万次/天（每次 10ms CPU，等待上游不计 CPU）；`workers.dev` 国内连通性先实测，不行就绑自有域名或放弃回 FC。

---

## 7. 防护与成本上限

| 层 | 措施 |
|---|---|
| 入口 | Origin 白名单、APP_TOKEN（可选）、只收 `{prompt}` 单字段（模型 / 温度 / 上限全部服务端固定，客户端改不了）、prompt ≤6000 字、body ≤16KB、只允许 POST、每上游 5–8s 超时 |
| 平台 | FC 最大实例数 / 并发限死；费用预警；日志只记 provider / 耗时 / 状态码 / prompt 字数 |
| 上游 | 智谱免费、无余额可扣（只可能被占并发）；方舟每模型 50 万免费 tokens 先抵扣；`ARK_DAILY_MAX=200` 封顶 + 方舟控制台「安心体验模式」（用尽即停不扣费，若账号可开） |
| 前端 | 每日 3 次 `LLM_DAILY_LIMIT` 保留（清 localStorage 可绕过，只防误触不防刷）；`modelEnhance` 关闭则完全不出网 |
| 自定义模型（情形 B） | 不走代理，用户的 key 只在他自己的浏览器里，直接发给他填的接口；对代理侧零成本、零数据可见 |

**最坏情况**：上游全挂 → 本地规则（0 元、0 阻塞）；被白嫖 → 智谱不花钱 + 方舟每天最多 `ARK_DAILY_MAX` 次（200 次 × 约 0.0045 元 ≈ 0.9 元/天封顶，且先烧免费额度）→ 开成安心体验模式则为 0 元。

---

## 8. WBS 与排期（12/19 → 12/22 上线 → 12/25 提交）

| 阶段 | 任务 | 产出 | 预估 | 负责 |
|---|---|---|---|---|
| P0 · 准备 | ① 智谱开放平台注册 → 实名 → 建 `ZHIPU_API_KEY` → 看「速率限制」页确认并发；② 阿里云 FC 3.0 开通；③ 方舟控制台看三个模型的「开通管理 → 免费额度」余量，建一把代理专用 ARK key（看能否开「安心体验模式」）；④ 告知 TRAE StaticWeb 线上域名 | key × 2、函数平台、域名 | 0.5–1h | 你 |
| P1 · 代理端 | 写 `server/llm-proxy/*`（index / fc-entry / dev / .env.example / README）+ 本地跑通四条路径（主成功 / 主挂备上 / 全挂 502 / 非法请求与预检） | 可部署代码 | 2–3h | 我（每步 diff） |
| P2 · 前端 | 7 文件改造 + 增强开关 + 「自己接模型」入口（三输入框 + 折叠块）+ 旧数据迁移 + 文案；`npm run typecheck` 通过 | diff | 2–2.5h | 我（每步 diff） |
| P3 · 联调 | 本地 `VITE_LLM_PROXY_URL` 指向本地 / 线上代理：默认走代理 → 主链、主挂切备 1、切备 2、全挂回落；配置自定义模型（方舟）→ 直连；错误 key → 本地；关开关 → 无网络；旧数据迁移 | 联调记录 | 1h | 一起 |
| P4 · 上线 | 函数发布 → 配 env → `npm run release` → 部署 `dist` 到 TRAE StaticWeb → 按第 9 节逐条验收 | 线上可用 | 1h | 你部署 / 我给命令 |
| P5 · 收尾 | README 更新（5.7）；复核 `dist` 无密钥；按第 9 节收口 | 文档 | 0.5h | 我 |

合计约 7–9h，可 12/20–12/21 两天完成，12/22 按原计划上线。
**兜底**：若代理来不及，不传 `VITE_LLM_PROXY_URL` 照常构建发布 → 没配自定义模型的用户只剩本地规则（不会坏，但不是完整形态）。

---

## 9. 验收标准（DoD）

| # | 验收项 | 判定 |
|---|---|---|
| A1 | 线上全新用户，什么都不填（增强默认开）封存当天 | 22s 内出模型建议；Network 里只有一条到自己域名的 `/api/advice`，请求与响应无任何厂商 key |
| A2 | 正常请求 | 返回 `provider:"zhipu"`、`model:"glm-4.7-flash"`，建议通过 `LLM.validate` 落成（anchor=model） |
| A3 | 把 `ZHIPU_API_KEY` 改错后重发 | 返回 `provider:"ark"`、`model:"doubao-seed-2-2-turbo-261215"`，前端无感 |
| A4 | 再把 `ARK_MODELS` 第一项改成不存在的模型 ID | 落到 `deepseek-v4-1-flash-economy-261214` |
| A5 | 上游全不可用 | 代理 502；页面提示「已切到本地分析」，本地 2–3 条建议照出、记录不受影响；不弹报错 |
| A6 | 预检 / CORS | 白名单 Origin 的 `OPTIONS` → 204 + `Access-Control-Allow-Origin: <origin>`；非白名单 → 403 且无该头 |
| A7 | 入口校验 | 空 prompt / 6001 字 / 非 JSON / body>16KB → 400；`GET /api/advice` → 405；`GET /health` → 200；错 / 缺 `X-App-Token`（配了时）→ 403 |
| A8 | 密钥卫生 | `dist/` 与 `dist-offline/index.html` 搜不到 `ZHIPU`、`ARK_API_KEY`、任何真实 key；`dist-offline` 仍 <300KB；`npm run release` 绿 |
| A9 | 类型与构建 | `npm run typecheck`、`npm run build` 全绿 |
| A10 | 「自己接模型」入口 | 填模型名称 + 方舟 key（接口地址留空）→ 保存 → 状态显示「已配置 · 模型名 · key ****」；封存时请求直达 `ark.cn-beijing.volces.com`、**不出现** `/api/advice` 请求、成功出建议 |
| A10b | 自定义模型失败 | 改错 key → 提示「已切到本地分析」，且**不回落**内置代理；清除自定义模型 → 状态回到「未配置 · 使用内置免费模型」，封存恢复走代理 |
| A10c | 旧数据迁移 | 手工塞一份「有旧 `modelKey`、无 `modelName`」的 localStorage → 刷新后自动变成「已配置 · doubao-seed-2-1-lite-260915」且能直连 |
| A11 | 开关 | 关闭「模型增强」→ 封存全程 Network 为空、全本地规则；刷新后保持关闭；再开恢复 |
| A12 | 文案与一致性 | 设置页不存在「必须填 key 才能用」的旧说法；隐私卡 / 风险提示已改写；控制台 0 报错 |
| A13 | 日志 | 函数日志无 prompt 原文、无 key、无 token 明文 |

---

## 10. 风险台账

| # | 风险 | 概率 | 影响 | 应对 / 备注 |
|---|---|---|---|---|
| R1 | 智谱免费档并发约 1，评审集中点开 → 1302 / 排队 | 中 | 中 | 自动切方舟；方舟先烧免费额度；`ARK_DAILY_MAX` 封顶；必要时改 env 把主备对调 |
| R2 | 方舟两个模型是深度思考模型，没关干净导致输出被推理占满 / 超时 | 低 | 中 | 统一 `thinking:{type:"disabled"}`（官方示例即 2.2-turbo + disabled）；上线前 curl 实测两个模型；若某模型不认该字段 → 该模型请求体去掉该字段 |
| R3 | DeepSeek 经济版模型 ID 版本（261214 / 261017）与控制台不一致 | 中 | 低 | `ARK_MODELS` 走 env，按控制台「模型详情」填；试错只改配置不改代码 |
| R4 | 智谱模型名 / 免费政策变动 | 低 | 中 | `ZHIPU_MODEL` 走 env；4.5 → 4.7 有先例；不行主备对调 |
| R5 | 智谱 JSON 输出不合规 | 中 | 低 | 现有 `LLM.validate` 校验失败 → `status:'local'` 回落，闭环不破；看日志 provider 占比 |
| R6 | 代理被白嫖（URL 与 token 在包里可见） | 中 | 低 | 入口校验只挡顺手党；成本上限靠方舟额度兜底；v2 再上 KV 按 IP 限流 |
| R7 | `ARK_DAILY_MAX` 内存计数跨实例不精确 | 中 | 低 | 尽力而为；真兜底是方舟控制台额度上限 / 安心体验模式 |
| R8 | 云函数冷启动 1–3s 拉长等待 | 中 | 低 | 前端 22s 超时 + 现有「正在按今天的记录生成建议…」loading；不做预留实例（费钱） |
| R9 | 隐私质疑：默认就会外发记录 | 中 | 高 | 「模型增强」开关默认开但显式可见 + 隐私卡 / 风险提示如实改写；关闭后纯本地；配了自定义模型就只发到用户自己的接口 |
| R10 | 阿里云 FC 试用 3 个月后按量计费 | 低 | 低 | 用量很小；开费用预警；到期看账单再决定是否迁 Workers |
| R11 | 离线单文件包 `file://` 打开时调代理 | — | 无 | 有网正常；断网 fetch 失败 → 本地规则 |
| R12 | TRAE 域名未知，`ALLOWED_ORIGINS` 没对上 → 403 | 中 | 中 | 部署后第一件事补白名单并 curl 预检验证；本地 dev 用 `http://localhost:5173` |
| R13 | 「自己接模型」填了非方舟的接口地址：对方不允许浏览器跨域、或不认请求参数 | 中 | 低（只影响自定义用户） | 默认地址方舟实测可跨域；非方舟地址不带 `thinking`、`max_tokens` 放宽 2000；失败一律回落本地规则并提示「已切到本地分析」；设置页写明限制 |
| R14 | 旧版 `modelKey` 数据升级后语义变化 | 低 | 低 | `sanitize` 迁移：`modelName` 为空补 `CONFIG.LLM_MODEL`；不想用可在设置里「清除我的模型」 |

**回滚**：① 不传 `VITE_LLM_PROXY_URL` 重新构建 → 默认用户回本地规则（配了自定义模型仍可用）；② 停用 / 删除函数即可；③ 上游侧只改 env。

---

## 11. 实施前待办（你这边）

1. 智谱开放平台注册 / 实名 / 建 key，记下「速率限制」页看到的 `glm-4.7-flash` 并发上限。
2. 开通阿里云函数计算 FC 3.0。
3. 方舟控制台：确认三个模型的免费额度余量（「开通管理 → 免费额度」）；为代理单独建一把 ARK API Key；看账号能否开「安心体验模式」。
4. 告诉我 TRAE StaticWeb 线上域名（或上线后补）。

以上 4 项齐了回我一句「开始 P1」，我从 `server/llm-proxy/` 写起；每完成一个阶段，先贴 diff / 说明给你确认再往下走。

---

## 附录 A · 与《产品定义》的差异备忘（因决定不更新 doc/，记在此处）

| 产品定义位置 | 原文口径 | 本方案实施后的实际 |
|---|---|---|
| 十六 · 技术方案 | 纯静态托管，没有后端、没有数据库、没有任何服务端进程 | 前端仍纯静态；新增一个**无状态** Serverless 转发函数（不存数据、不落库） |
| 11.2 双轨与降级 | 增强轨：用户可填自己的 key，或用内置 key | 默认走代理（内置 key 在函数环境变量里，前端零密钥）；设置里提供「自己接模型」入口（模型名称 + key + 可选接口地址），配置后直连用户自己的模型 |
| 11.3 跨域可行性 | key 会随构建产物发到浏览器，按 F12 可见；缓解三条 = 独立 key + 限额 + 赛后吊销 | 代理方案消除了「key 进前端」这一条；限额与吊销仍适用于方舟 key |
| 隐私说明（设置页 / 十二） | 不填 key 时全部在本地完成，不会发出任何请求 | 默认开启「模型增强」时封存会外发当天记录 + 7 天摘要给内置代理；配置自定义模型则只发用户自己的接口；关闭开关后恢复「不发任何请求」；文案同步改（见 5.5） |
| 数据模型 `settings.modelKey` | 用户自己的方舟 key | 字段名复用为「自己接模型」的 key；新增 `modelName` / `modelEndpoint` / `modelEnhance`；旧 `modelKey` 自动迁移为 lite 自定义模型 |
| README · 回归验证第 6 条 | 不填 key 时，生成建议全程无网络请求 | 改为「关闭模型增强时…」；新增代理链路与自定义模型回归项（README 随本方案更新，不属于产品定义） |

## 附录 B · 参考资料（2026-12-19 查证）

- 智谱 API 定价（GLM-4.7-Flash 免费）：https://docs.bigmodel.cn/cn/guide/start/pricing
- 智谱 GLM-4.7-Flash 发布（免费调用）：https://www.zhipuai.cn/zh/news/148
- 智谱 思考模式（4.7 默认开、可 `disabled`）：https://docs.bigmodel.cn/cn/guide/capabilities/thinking-mode
- 智谱 速率限制（1302 / 1305）：https://docs.bigmodel.cn/cn/api/rate-limit.md
- 方舟 深度思考参数（示例即 doubao-seed-2-2-turbo-261215 + disabled）：https://docs.volcengine.com/docs/ark/deep-thinking?lang=zh
- 方舟 模型列表（模型 ID）：https://docs.volcengine.com/docs/ark/model-list?lang=zh
- 方舟 DeepSeek-V4.1-Flash 经济版详情（Model ID）：https://ark.volcengine.com/region:cn-beijing/model/detail?name=deepseek-v4-1-flash-economy
- 方舟 模型价格（2.2-turbo / DeepSeek 经济版 空闲 / 高峰价）：https://docs.volcengine.com/docs/ark/model-pricing?__ssrDirect=true&lang=zh
- 方舟 安心体验模式（50 万 token、用尽即停）：https://console.volcengine.com/ark/region:cn-beijing/docs/free-tokens-only-mode
- 方舟 开通管理 / 免费额度：https://ark.volcengine.com/ark/region:cn-beijing/docs/activation-management
- 火山引擎 AI Hub（首次开通语言模型每个模型 50 万免费 tokens）：https://ai.volcengine.com/
- 阿里云 FC 免费试用与计费：https://www.alibabacloud.com/product/function-compute?ref=hackernoon.com
- 阿里云 FC HTTP 触发器（默认域名注意）：https://help.aliyun.com/en/functioncompute/http-triggers-overview
- Cloudflare Workers 限制（10 万次 / 天）：https://developers.cloudflare.com/workers/platform/limits/