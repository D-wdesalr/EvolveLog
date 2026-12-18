# Evolve Log（学迹）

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
npm run build        # 产出 dist/
npm run build:single # 产出 dist-offline/ 单文件离线包
npm run release      # 构建 + 体积闸门 + 打包 zip（发版只走这一条）
```

`npm run release` 会依次执行 `build` → `build:single` → 断言 `dist-offline/index.html` < 300KB → 打包到 `release/evolve-log-offline-<yyyyMMdd>.zip`。任一环节失败即退出，不会产出 zip。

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
6. 不填 key 时，生成建议全程无网络请求（DevTools Network 为空）。
7. 填一个错误 key → 生成建议时提示「已切到本地分析」，记录与建议不受影响。

**视觉**

8. 六套主题切换全部生效；搜索 `#` 十六进制颜色，应只出现在 CSS 变量层。
