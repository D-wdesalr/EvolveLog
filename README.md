# Evolve Log（日迹）

一句话一天的学习记录工具：记录、打分、生成建议、回看日志流与周回顾、用 TD 图串联知识点。
当前源码为 Vue 3 + Vite 工程（`src/`），构建出两种形态的可运行产物。

## 产物

| 目录 | 形态 | 用途 |
|---|---|---|
| `dist/` | 多文件（history 路由） | 静态托管用，需要服务端做 SPA 回退，否则深链 404 |
| `dist-offline/` | 单文件 `index.html`（hash 路由） | 离线包，可直接 `file://` 打开，**体积必须 < 300KB** |
| `release/` | zip | 发布时打包的离线包，文件名带日期 |

`dist/`、`dist-offline/`、`release/` 都被 `.gitignore` 排除，属于构建产物，不入库。

## 常用命令

```bash
npm install          # 或 npm ci（package-lock.json 已入库，换机推荐）
npm run dev          # 本地开发服务
npm run typecheck    # 类型检查（主配置 + 严格配置两份 tsconfig）
npm run check:demo   # 演示数据校验（今日建议 / 信号 / 周评 / 日志流 / TDS 的实跑断言）
npm run build        # 产出 dist/
npm run build:single # 产出 dist-offline/ 单文件离线包
npm run release      # 构建 + 体积闸门 + 打包 zip（发版只走这一条）
```

`npm run release` 会依次执行 `build` → `build:single` → 断言 `dist-offline/index.html` < 300KB → 打包到 `release/evolve-log-offline-<yyyyMMdd>.zip`。任一环节失败即退出，不会产出 zip。

### 构建期环境变量（模型代理）

| 变量 | 说明 |
|---|---|
| `VITE_LLM_PROXY_URL` | 内置模型代理地址，形如 `https://<函数地址>/api/advice`；不传时默认用户只剩本地规则（回滚开关） |
| `VITE_LLM_PROXY_TOKEN` | 与代理侧 `APP_TOKEN` 同值，随请求头发送 `X-App-Token`（可能为空） |

`VITE_*` 在构建期注入，修改后必须重新构建。代理端实现、部署步骤与自测命令见 [`server/llm-proxy/README.md`](server/llm-proxy/README.md)。

## 环境基线

- Node.js 22 LTS（主版本 22 即可；实测 `node v22.23.2`）
- npm 10（实测 `npm 10.9.8`）
- `package-lock.json` 已入库，换机执行 `npm ci` 可复现依赖；`node_modules` 不入库
- 换行符：仓库存 LF，Windows 工作区为 CRLF（`core.autocrlf=true`），`.gitattributes` 已固定 `eol=lf`

## 目录约定

```
src/domain/   类型、常量、纯工具（config / types / util）
src/storage/  持久化（db：localStorage 读写、sanitize、导入导出）
src/stores/   state（会话状态）与 actions（业务写入口）
src/advice/   规则引擎、AI 调用、图派生（engine / llm / derive）
src/ui/       命令式渲染与事件绑定（render / init / dom）
src/views/    五个页面外壳（Vue 只做挂载与路由）
src/router/   路由
server/       无状态 Serverless 代码（llm-proxy：内置模型代理，不参与 Vite 构建）
```

分层约定：持久化写入只允许出现在 `src/storage/db.ts`；业务写操作走 `src/stores/actions.ts`；`engine` / `derive` 保持纯函数；渲染层只读 `STATE` 与派生结果。

## 关于 `doc/维护阶段-Prompt.md`

该文档描述的是**已废弃的 legacy 单文件版**（`legacy/index.legacy.html`：无框架、无构建、单文件约 226KB），已由本仓库的 `src/` 工程取代。

`doc/` 目录整体只读、不再维护（按项目约定不修改）。改代码请以 `src/` 与本仓库为准；需要核对历史行为时才查 `legacy/`。

`legacy/index.legacy.html` 是早期的单文件实现，文件头已标注「只读参考 · 不再维护」：只用于核对历史行为，不要在其中改代码，也不要把它当作构建入口。

## 类型检查口径

- `tsconfig.json`：全量源码（不含 `strict`），覆盖 `src/**/*.ts`、`*.vue` 与 `vite.config.ts`。
- `tsconfig.strict.json`：`extends` 主配置、`strict: true`，`include` 只列 `src/domain/**/*.ts` 与 `src/advice/**/*.ts`；被它们 import 的 `src/domain/*` 会一并按 strict 检查。
- `npm run typecheck` 依次跑这两份，任一失败即退出非 0。

## TD 手工回归清单

TD（`/td`）唯一的手工写入口是「把一张卡片拖到另一张卡片上」。改动 `render.ts` / `init.ts` 的拖拽相关代码后，按下表逐项走一遍。

**交互补充**

- 键盘：焦点落在卡片本体（非中心卡片有 `tabindex=0`）上时，Enter / Space 把它设为中心，`[` / `]` 把它接成当前中心的原因 / 展开（等价拖拽语义）。改动后需回归：不与卡内按钮（回看那天 / 已完成）的 Enter 冲突；弹层打开时这些键不生效。
- 触屏：`.tds-node` 与 `.tds-chip` 静态声明 `touch-action: pan-y`（必须在 `pointerdown` 之前生效，不能运行时再加）——垂直滑动仍可滚页，水平拖动由 Pointer Events 接管建边。改动 `touch-action` 后需在触屏上回归「水平拖卡建边」与「在卡片区域垂直滑页」两条。

**数据前置（不做这一步会误判）**

- 第 1、2、3 项：拿一张**两侧都没有手工边**的卡片当目标。右列卡片不接受 `cause`、左列卡片不接受 `expand`，选错卡片会被误判成「没修好」。
- 第 7 项：只能在**周二至周日**验；周一示例数据本身就有 `cause` 投放区，天然通过。
- 第 8 项：需把系统日期设成**周一**，或用「本周有一条卡点 + 6 天前有同样字眼」的构造数据；周二至周日的示例数据里没有跨周节点，验不出来。

| # | 验收项 | 判定方式 |
|---|---|---|
| 1 | 拖卡片 A 到卡片 B 卡面左半边 | 生成 cause 边 + 出现「这条线已经记下了」 |
| 2 | 拖到右半边 | 生成 expand 边，同上提示 |
| 3 | 拖到卡片 B 已有手工边的一侧 | 顶部提示「这一侧已经有一条手动的线了」，数据不变 |
| 4 | 拖到自己 | 顶部提示「不能把这张卡片连到它自己」 |
| 5 | 拖到空白处松手 | 无数据变化、无报错 |
| 6 | 3 秒内点「撤掉这条线」 | 边被移除，`locked` 语义不残留 |
| 7 | 示例数据下首次进入 TD | 中心卡片存在 ≥1 个可用投放区 |
| 8 | 点击右列任意节点（含上周条目） | 中心切换，不跳回默认中心 |
| 9 | 刷新页面 | 手工边仍在，锁定语义仍生效 |
| 10 | 全程控制台 | 0 报错 |

## 回归验证（每次改动后至少一遍）

**数据流**

1. 首次打开 → 引导 → 「先看看示例」→ 今日 / 日志流 / 周回顾 / TD 四页均有内容。
2. 「一键清除」后示例内容消失，手动新增的记录保留。
3. 导出 JSON → 清空 → 导入，记录、建议状态、周评、手工边全部还原；导出文件里 `modelKey` 为空。
4. 导入一个非法 JSON、一个含未来日期的 JSON，现有数据零改动。

**建议流**

5. 记 1 条 → 打分 5 → 生成建议 → 接受 1 条 → 次日提醒出现。
6. 关闭模型增强时，生成建议全程无网络请求（DevTools Network 为空）。
7. 配置一个错误的自定义模型（错 key / 错地址）→ 生成建议时提示「已切到本地分析」，记录与建议不受影响。
8. 不填任何东西、模型增强开 → 封存 → 走内置代理出模型建议（Network 只有一条到代理的 `/api/advice`，无任何厂商 key）。
9. 断开代理 / 上游不可用 → 提示「已切到本地分析」，本地 2–3 条建议照出，不弹报错、记录不受影响。
10. 旧数据带 `modelKey`、无 `modelName` → 刷新后自动迁移为「已配置 · doubao-seed-2-1-lite-260915」，封存时直连方舟。
11. 配置自己的模型（模型名称 + 方舟 key，接口地址留空）→ 封存请求直达 `ark.cn-beijing.volces.com`，不出现 `/api/advice`；清除后恢复走内置代理。

**演示数据**

- 首次引导点「先看看示例」→ 今天页 2 条记录 / 未封存 / 4 分；点「生成建议」得到「线程池 → JUC 工具类」与「IO 与 NIO / 字节流」两张卡，来源分支不同；日志流 48 天 · 62 条 · 空白 10 · 低分 12；周回顾近 5 周有意愿、本周留空、可翻 8 周；TDS 36 格、Redis 折叠 3 格。
- 设置 → 演示数据 →「按今天重新载入」→ 示例整体挪到今天；「清除演示数据」→ 演示内容消失、自己新增的记录保留。
- 示例状态下自己加 1 条记录：设置页文案变为「已载入 · 其中包含你自己新增的内容…」且「按今天重新载入」置灰；「清除演示数据」后只剩自己那条。
- 有自己记录时点「载入演示数据」→ 出现确认弹层；取消零改动，确认后清空本机记录并载入示例（色调与模型设置保留）。

**视觉**

12. 六套主题切换全部生效；搜索 `#` 十六进制颜色，应只出现在 CSS 变量层。

## 演示数据

一套虚构的「Java 后端冲刺 · 8 周」示例，用来把今天页 / 日志流 / 周回顾 / TDS 四个页面一次看全。

- 种子：`src/demo/dataset.ts`（8 个滚动周、48 个有数据日 = 38 天有记录 + 10 天带原因空白、62 条记录、36 个 TDS 节点）；`src/demo/build.ts` 按注入日把种子锚定成 DB（纯函数，出口过 `STORE.sanitize`），并导出 `hasUserData(db)` 判断库里有没有用户自己的内容。
- 两个入口：首次引导的「先看看示例」；设置页 → 数据 → **演示数据**（载入演示数据 / 按今天重新载入 / 清除演示数据）。隔天再打开时，示例的「今天」停在注入日，点「按今天重新载入」把整段示例挪到今天。
- 载入会替换本机现有记录（保留色调与模型设置）；库里已有用户新增的内容时，必须先经确认弹层，或先「清除演示数据」。
- 清除只删演示内容（`sample-e*` 记录、`sample-a*` 建议、`sample-gn-*` 节点、`sampleWeeks` 登记的周评）；自己加的内容保留，整天没有用户条目的日期整天移除。
- `settings.sampleWeeks` 记录演示写入的周评键（数据版本 `VERSION = 6`）。
- 演示提示：开着「模型增强」且构建带代理地址（或配了自定义模型）时，封存「今天」会先走模型增强，建议卡由模型返回；要稳定复现本地规则的两张固定卡，先在设置里关闭模型增强。
- 改动 `src/demo/`、`src/advice/engine.ts`、`src/advice/derive.ts` 或导出模板后，跑 `npm run check:demo`（对基准日 2026-12-19 锁定今日两张卡原文、周评 5 个意愿、周回顾范围 [-7, 0]、日志流 48 / 10 / 12、TDS 36 节点等）。

## 模型代理

一行架构：浏览器封存当天记录 →（未配置自己的模型时）`POST {代理}/api/advice { prompt }` → 智谱 `glm-4.7-flash` → 方舟备 1 / 备 2 → 全挂 502 回落本地规则；配置了「自己接模型」则直连用户填的接口，不经过代理。

- 默认开启「模型增强」，关闭后不发任何网络请求，只用本地规则。
- 密钥只在函数环境变量里，前端产物不含任何厂商 key。
- 代理端环境变量（`ZHIPU_API_KEY`、`ARK_API_KEY`、`ARK_MODELS`、`ALLOWED_ORIGINS`、`APP_TOKEN` 等）与部署步骤见 [`server/llm-proxy/README.md`](server/llm-proxy/README.md) 与 `.env.example`。
- **停用 / 回滚**：不传 `VITE_LLM_PROXY_URL` 重新执行 `npm run release` → 默认用户回到本地规则（配了自定义模型仍可用）；或在云控制台停用 / 删除函数，上游侧只改环境变量。
