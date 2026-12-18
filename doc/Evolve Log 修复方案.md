# Evolve Log 修复方案

> 版本：v1.2（2026-12-15）
> 对应基线：`master`（无提交历史，工作区为当前代码；截至 v1.2 `git log` 仍为空，见 R6）
> 适用范围：`src/` 源码、构建配置；不触碰 `doc/` 下的文档与原型
> 本文件只描述「要改什么、为什么、怎么验收」，不含代码提交

**修订记录**

- **v1.0**：初版，§1–§11。
- **v1.1**：追加「附二」R1–R9，前文不动。
- **v1.2（本次）**：逐条核验后修正前文，改动集中在六类——① 环境与基线数字（§2）；② T2 的 reason→文案表与 `ACTIONS.link` 的真实语义对不上；③ T3/T4/T5 的复现条件依赖日期与数据，原文写成了无条件成立；④ T6 的 `touch-action` 时机写反、A6 的规模被低估、A2 的依赖规则写错；⑤ A5 与 R2 互相矛盾（`goPage` 删还是留）；⑥ R1/R3/R4/R5/R7 的五处偏差。核验过程与逐项结论见新增的 §12。

---

## 1. 结论摘要

1. **TD 页不是坏的，坏的是“拖拽建边”这一条写入路径。** 生产构建下 TD 能渲染 5 个节点、4 条连线、面包屑与节点点击全部正常，控制台 0 报错；唯一不可用的是把一张卡片拖到另一张卡片上。
2. **根因是命中面积 + 静默失败。** 投放区只是卡片左右各 24px 的一条边（`left:-17px` / `right:-17px`），卡片本体不是投放区；落到卡片中间等于什么都没发生。而 `ACTIONS.link` 的 `occupied` / `node` 两种失败在界面上完全无提示。
3. **示例数据把中心节点的两侧都锁死了。** 示例里中心节点同时预置了 `cause` 与 `expand` 两条手工边，而“已有手工边的一侧不渲染投放区”，于是用户第一眼看到的主卡片任何方向都拖不动。（v1.2 修正：周二至周日两侧全锁；周一没有 `cause` 边，只剩 `expand` 侧锁死，仍有一个方向可拖。）
4. **架构处于“Vue 外壳 + 命令式内核”的半迁移态。** 没有任何 `ref/reactive/computed`，Pinia 装了但零使用，五个页面全部常驻挂载靠 `.is-active` 切换，交互全靠 `document.querySelector` 手绑；同时 9 个核心模块构成一个强连通分量（互相 import），48 个导入符号完全没用（总数见 §2.3 的口径说明）。
5. **这些问题彼此独立。** 架构问题不影响运行（Rollup 会把无用导入摇掉），流程问题只在特定数据下暴露；TD 的可用性可以单独修，不必等架构收口。

---

## 2. 基线事实（已验证）

### 2.1 运行实测

用 python 静态服务托管已构建的 `dist`，在真实浏览器中验证：

| 检查项 | 结果 |
|---|---|
| 点「TD 图」→ URL 变 `/td`、页面激活 | 通过 |
| `#tdsShell` 渲染 | 5 个 `.tds-node`、4 条 `svg path.tds-line` |
| 点击左列节点 → 切换中心、面包屑追加、出现「← 回退」 | 通过 |
| 控制台报错 | 0 条 |
| 拖拽建边 | 无 `tds-dragging`、无 ghost、无新增连线、无撤销条、无提示 |
| TD 内 `[data-drop-node]` 投放区 | 仅 3 个（左列 1 个 cause、右列 2 个 expand），**中心卡片 0 个** |

> **v1.2 复核**：不依赖浏览器，直接在自己的机器上用 `ACTIONS.sampleDB('2026-12-15')` + `GRAPH.view` 计算，得到 **5 个节点、4 条边、3 个投放区、中心 0 个**，与上表的浏览器观测逐项一致。方法见 §12.1。

### 2.2 环境限制

> **v1.2 重写本节**：v1.0 写“PATH 中没有 `node` / `npm`，三条命令均无法执行”，这个结论在 `D:\EvolveLog` 这台机器上不成立（v1.1 的 R8 已指出）。为免读者停在这一节，正文直接改成实测结论。

实测环境：Windows + PowerShell 7，`node v22.23.2`、`npm 10.9.8`、`vue-tsc 2.2.12`、`vite 6.4.6`、`node_modules` 完整；`package-lock.json` 已入库，换机 `npm ci` 应当可复现（本轮未实测 `npm ci`）。

| 命令 | 结果 |
|---|---|
| `npm run typecheck` | 通过，退出码 0（`strict:false`，等于没设防，见 A6） |
| `vite build --mode single` | 通过，输出 `235.73 kB`（gzip 76.52 kB），成品 `dist-offline/index.html` 230.2 KiB，在 300KB 约束内 |
| `npm run build` | 未在本轮重跑，避免覆盖仓库里的 `dist/`（与 `single` 同一套配置，风险低） |

仍未验证的两项（与 v1.0 相同）：

- `file://` 直接打开离线包：只用同源的 `dist` 验过，离线包本体没在浏览器里点开过。
- 真实拖拽、真实 key 的模型调用：本轮只做静态核验与 Node 侧的数据层复现，没做浏览器交互回归。

**结论**：M0 的“恢复 Node”不需要做了，只剩下“把环境写进 README”与“建 git 基线”（R6、R8）。

### 2.3 代码基线

- 导入符号 97 个，实际使用 49 个，**未使用 48 个**（`config.ts` 那 9 个最典型，整块无用）。（v1.2 用 TS AST 复核：导入符号 104 个、未使用 **48** 个，逐文件清单与 §6.1 完全一致；总数差异来自是否计入 `vue` / `vue-router` / 组件导入，结论不变。）
- `config / util / db / actions / engine / llm / derive / render / init` 九个模块两两可达（强连通），`state` 是叶子。
- `tsconfig.json`：`strict: false`、`noImplicitAny: false`；`el()` 返回 `any`、`RENDER.node()` 返回 `any`。
- 依赖里 `pinia` 未被任何文件引用。

---

## 3. 非目标

明确不做的事，避免方案膨胀：

1. 不修改 `doc/` 下的任何文件。
2. 本轮不做 Vue 全量重写（选项见 §6.9，只做决策，不排期）。
3. 不改数据结构与 `CONFIG.VERSION`（示例数据调整除外）。
4. 不改现有视觉与文案基调，只新增必要的失败提示。
5. 不引入任何新依赖，不引入网络请求。

---

## 4. 问题总表

| 编号 | 级别 | 位置 | 问题 | 用户可见影响 |
|---|---|---|---|---|
| T1 | P0 | `render.ts:794-803`、`main.css:1019-1034` | 投放区仅卡片左右 24px 边条，卡片本体不可投放 | 拖到卡片中间无反应 |
| T2 | P0 | `init.ts:777-787`、`actions.ts:207-241` | `occupied` / `node` 失败静默 | 拖了没反应，也无解释 |
| T3 | P0 | `actions.ts:411-427` | 示例中心节点两侧手工边都预置 | 示例里主卡片拖不动 |
| T4 | P1 | `derive.ts:331-337` vs `403-417` | `n-ent` 只在本周解析，右列节点可跨周 | 点某些节点，图跳回默认中心 |
| T5 | P1 | `derive.ts:285-297`、`380-402` | 左链只在“本周主线”里找 | 周初左列几乎必空 |
| T6 | P1 | `render.ts:748-751`、`init.ts:677-805` | 无可键盘操作的建边路径，无触屏降级 | 键盘/触屏用户完全无法建边 |
| T7 | P1 | `render.ts:806-821` | 渲染层直接写 `STATE.ui.tdsEdges/center` | 状态来源不清，易出竞态 |
| A1 | P1 | 9 个模块 | 48 个未使用导入 | 无运行时影响，但依赖图失真 |
| A2 | P1 | 同上 | 9 模块强连通，循环依赖 | 顶层引用即 TDZ 崩溃 |
| A3 | P1 | `util.ts:34-37` | `UTIL.today()` 读 `STATE.ui.demoOffset`；该字段从未被赋值 | 纯函数层被状态污染 |
| A4 | P2 | `init.ts:71-83` | `INIT.settle` 绕过 ACTIONS 直接 `STORE.save` | 分层约定被打破 |
| A5 | P2 | `router/index.ts:23-41`、`App.vue:63-69` | 双导航（`setNavigator` + `afterEach`），`goPage` 死代码 | 维护困惑 |
| A6 | P2 | `tsconfig.json`、`dom.ts` | 类型形同虚设 | 迁移收益几乎为零 |
| F1 | P1 | `init.ts:187-201` | `applyModelAdvices` 返回对象，`{ok:false}` 被判为真 | 落盘失败仍提示成功 |
| F2 | P2 | `db.ts:267-271` | 存在未来日期则永远判定“时钟回退”，结算停摆 | 建议过期逻辑永久失效 |
| F3 | P2 | `actions.ts:15-27` | 每次动作全量 `JSON.stringify` 落盘 | 数据变大后卡顿 |
| F4 | P2 | `init.ts:71-83` | 跨零点不重算，必须刷新 | 隔夜使用建议不更新 |
| F5 | P3 | `render.ts:202` | 接受上限硬编码 `>= 2` | 与 CONFIG 语义混用 |
| F6 | P3 | `init.ts:850-860` | `setPage` 已渲染，`RENDER.all()` 再全量重建一次 | 启动重复渲染 |

> **v1.2 复核**：T1–T7、A1–A6、F1–F6 共 19 项逐条落到代码核对，**全部成立**；但 T3、T4、T5 三项的“用户可见影响”不是无条件成立，取决于当天是星期几、以及数据里有没有跨周节点，具体条件写在各条目里。行号基本准确，仅两处差 1 行（`types.ts:4`、`render.ts:1133`），已在 R7、R9 更正。

---

## 5. P0：TD 专项修复

### 5.1 目标口径

TD 的唯一写入动作是“拖拽建边”，修复后应满足：

- 把任意一张卡片拖到另一张卡片**卡面上**即可建立一条边，不需要瞄准边条。（v1.2 补充：方向仍受“该侧已有手工边、该列本来不允许这个方向”限制，见 §5.2 末尾。）
- 任何失败都在界面上有明确说明，且不改变任何数据。
- 中心节点在示例数据下也能至少接受一个方向的新边。

### 5.2 T1 投放判定重构（核心改动）

**现状**：`RENDER.tdsNodeCard` 把 `data-drop-node` 挂在两个 24px 的 `span.tds-drop` 上，且只在 `body.tds-dragging` 时 `pointer-events: auto`。`RENDER.tdsDropAt` 用 `elementFromPoint().closest('[data-drop-node]')` 取目标。

**方案**：把“落点”和“方向”拆开判定。

1. 卡片本体加 `data-drop-node="<id>"`，不再依赖边条命中。
2. 卡片内新增两个覆盖左右半区的透明热区，带 `data-drop-side="cause|expand"`；也可继续保留 24px 边条作为精确目标。
3. `tdsDropAt` 改为返回 `{ node, kind }`：
   - 命中 `[data-drop-side]` → 用其 `data-drop-side`；
   - 命中卡片本体 → 按落点相对卡片中心线判定左右：左半 = `cause`，右半 = `expand`。
4. 方向语义保持不变（左：`拖进来的节点是它的原因`；右：`拖进来的节点是它的展开`），文案沿用现有 `.tds-drag-tip`。
5. 拖拽中给所有合法目标加 `.is-droppable`，非法目标（自身、该侧已有手工边）加 `.is-blocked`，并让 tip 显示原因。

判定伪代码（只描述逻辑，不落盘）：

```
onPointerUp(x, y):
  target = tdsDropAt(x, y)            // { node, kind } 或 null
  if (!target) → 静默结束（拖到空白处属于取消，合理）
  if (target.node === drag.id) → 提示「不能连自己」并结束
  result = ACTIONS.link(target.node, drag.id, target.kind)
  switch (result.reason):
    'occupied' → 提示「这一侧已经有一条手动的线了」
    'node'     → 提示「这条线接不上，换个位置试试」
    'persist'  → 保留现有「这次没存上，先别关页面」
    默认        → 走现有撤销条流程
```

**注意**：`from` / `to` 的方向不要改。现有约定是 `link(投放节点, 被拖节点, kind)`，即“被拖的节点是投放节点的原因/展开”，改动方向会污染已存的 `graph.edges`。

**CSS 影响**：`.tds-drop` 的 `opacity/visibility/pointer-events` 那套可以保留，但不再承担唯一命中职责；`.tds-node.is-blocked` 只需边框降低饱和，不引入新颜色，全部走 CSS 变量。

> **v1.2 补充两处落地细节**
>
> 1. **漏了一个样式状态**：改成命中卡片后，`tdsHover` 会把 `is-over` 加到 `.tds-node` 上，而现有 CSS 只有 `.tds-drop.is-over` / `.tds-slot.is-over`，必须补 `.tds-node.is-over`（边框转主色即可），否则拖拽时的悬停反馈会静默消失。
> 2. **“任意卡片都能接”不成立**：左列卡片是 `allowRight:false`、右列卡片是 `allowLeft:false`、已有手工边的一侧直接不渲染投放区。这三条非对称规则要保留，本次只改“命中哪里”，不改“谁能接什么方向”。验收第 1、2 项要选一张两侧都空的中列/左列卡片来做，否则会误判成没修好。

### 5.3 T2 失败反馈统一

**现状**：`init.ts:782-787` 只处理 `reason === 'persist'`。`'occupied'`、`'node'` 完全静默。

**方案**：

- 在 `pointerup` 分支补齐三种 reason 的提示，统一走 `INIT.addNotice` + `INIT.renderNotices()`（现有顶部 notice 区）。
- 文案表（**v1.2 按 `ACTIONS.link` 的真实语义重写**，原文把 `node` 只解释成“连自己”，与代码不符）：

| reason | 触发条件 | 文案 |
|---|---|---|
| `occupied` | 目标节点这一侧已有一条指向别处的线 | 这一侧已经有一条手动的线了，先撤掉那条再连 |
| `node` | `from === to`，或节点不在当前视图里（`actions.ts:209-212`） | 这条线接不上，换个位置试试 |
| `persist` | 落盘失败 | 这次没存上，先别关页面（沿用） |

“拖到自己身上”必须在调用 `ACTIONS.link` **之前**拦下，用「不能把这张卡片连到它自己」；因为 `link` 的 `node` 同时覆盖“自连”和“解析不到”，一个文案顶不了两件事。§5.2 的伪代码本来就是这么写的，以伪代码为准。

**其它要求**：提示不打断拖拽，不弹窗，与现有降级提示风格一致。

### 5.4 T3 示例数据不再占死中心两侧

**现状**：`actions.ts:405-427` 给示例中心节点预置了 `sample-g-cause` 与 `sample-g-expand`；而 `render.ts:794-797` 对已有手工边的一侧不渲染投放区。

**方案**（二选一，推荐 a）：

- **a. 示例只锁一侧**：保留 `sample-g-cause`，删掉 `sample-g-expand`。右侧展开本来可以由自动派生给出，不依赖手工边。用户第一次进 TD 就能拖一条 expand 线出来。
- **b. 示例整体不预置手工边**：完全靠自动派生展示图，让用户从零开始连。代价是示例看起来“没有手工痕迹”，少了一个教学点。

同时给 `INIT.finishOnboarding(true)` 后的首屏加一句一次性提示（复用 notice 区）：`把一张卡片拖到另一张卡片上，就能记下它们的关系`。

> **v1.2 实测前提**：今天（2026-12-15，周二）中心投放区 **0 个**，问题成立；**周一不成立**——那天 `previousMains` 为空、不生成 `sample-g-cause`，中心仍有一个 `cause` 投放区。所以“示例里拖不动”是周二至周日的现象，验收第 7 项必须写明日期前提，否则周一一跑就会误判成“没这个问题”。

### 5.5 T4 中心解析口径统一

**现状**：

- `GRAPH.resolve` 的 `n-ent` 分支只在 `GRAPH.weekEntries`（本周 7 天 + 今天）里找（`derive.ts:331-337`）。
- 但右列节点由 `firstEntryWith` 在 `recentDays(todayKey, 7)` 里产生（`derive.ts:403-417`），可能落在上周。
- 结果：点这类节点 → `resolve` 返回 null → `view` 判定 `centerReset` → 图跳回默认中心。

**方案**：

1. `n-ent` 改用全库解析（复用现成的 `GRAPH.entryDayKey(db, id)`），与 `adviceNodes` 的 `recentDays(7)` 口径对齐后再放宽。
2. `centerReset` 为真时，若 `ui.center` 原本非空，补一条 notice：`那张卡片已经不在当前范围里了，先回到今天`，避免“莫名其妙跳走”。
3. 顺带把 `n-pt` 的 `recentDays(7)` 限制保留不变（卡点本来就是 7 天窗口内的概念）。

> **v1.2 复现条件**（这一条不写清，验收会错判）
>
> - **今天（周二）不触发**：示例数据下右列节点全在本周内，`resolve` 都能拿到。
> - **周一必现**：中心 →（手工 expand 边）`n-adv:sample-a-done` →（其展开）`n-ent:sample-e32`，而 `sample-e32` 落在**上周日**，节点可见、`resolve` 返回 null，点一下就跳回默认中心。
> - 构造数据也能稳定复现：今天写一条以“头结点指针”结尾的记录，6 天前写一条同样字眼，右列立刻出现 `n-ent:<上周日期>`（实测 `resolve` 返回 NULL）。

### 5.6 T5 左链候选范围

**现状**：`causeStep` 的候选只来自 `weekMains`（本周主线）。周初（本周还没有主线）左列必空，只显示空槽。

**方案**：把候选范围从“本周主线”放宽到“最近 N 天主线”（建议 `CONFIG.TDS_CAUSE_WINDOW = 14`），并保持 `item.dayKey < node.dayKey` 的前置条件。这属于配置化改动，不动图结构，不影响已存边。

**风险**：左链可能变长，导致 `TDS_LEFT_DEPTH = 3` 更早触顶。可接受，链本身有深度上限。

> **v1.2 补充两点，否则这一条落地会出事**
>
> 1. **不能直接改 `GRAPH.weekMains`**：它同时被 `GRAPH.view` 的 `band`（“这一周还标过”，`derive.ts:511`）使用，窗口一放宽，那个区块的语义就变成“这两周还标过”。做法是新增 `GRAPH.mainsWithin(db, todayKey, days)`，只给 `causeStep` 用，`band` 保持 `weekMains`。
> 2. **这条改动对示例数据没有任何可见效果**：示例里所有 `main` 都落在本周内（`sampleDB` 只把 offset 0 与本周内的 1–4 标为主线），窗口放到 14 天也加不出候选。验收只能用“上周标过主线”的真实数据或构造数据，别拿示例数据验。

### 5.7 T6 键盘与触屏可达

**方案（可拆两次做）**：

- 键盘：非中心卡片已有 `tabindex="0"`，补 `keydown`（Enter 聚焦、`[` / `]` 建边），或退一步给卡片加“作为原因 / 作为展开”两个可见按钮，通过 `RENDER` 生成 `data-action`。
- 触屏：现有实现已经是 Pointer Events，理论上触屏可用；需要补 `touch-action: none`（拖拽期间）避免页面滚动抢手势，并适当放大边缘热区。

优先级低于 T1/T2/T3，但不做就等于承认“TD 只有鼠标能写”。

> **v1.2 修正（这句写反了）**：`touch-action` 必须在**手势开始之前**就生效，等 `pointerdown` 之后再加到 `body` 上，浏览器早已决定滚动了，等于没加。只有两条路：
>
> - 在卡片上**静态**声明 `touch-action`（代价：卡片区域不能用滑动滚页，移动端会很难受）；
> - 改成**长按 300ms 进入拖拽**（长按期间 `preventDefault`），再配合 `pointercancel` 兜底。
>
> 另补一个事实：非中心卡片虽然有 `tabindex="0"`，但全项目 4 处 `keydown` 没有一处处理卡片（`init.ts:405/458/554/826` 分别是设置弹层、建议弹层、输入框、色调面板）。**键盘用户现在连“切换中心”都做不到**，不只是不能建边——这决定了 T6 是“补功能”而不是“补优化”。

### 5.8 T7 渲染副作用上移

**现状**：`RENDER.tds` 里写 `STATE.ui.tdsEdges`、`STATE.ui.center`、`STATE.ui.centerTrail`。

**方案**：`RENDER.tds` 返回它派生出的 `view`，由 `INIT.setPage` / `INIT.tdsFocus` 负责写回 `STATE.ui`；或把 `centerReset` 的修正搬进 `GRAPH.view` 的调用方。渲染层从此只读 `STATE` 与 `DERIVE`。

> **v1.2 补充**：`RENDER.tds()` 现在有 **10 个调用点**（`init.ts` 的 61/194/634/641/650/673/720/779/785 共 9 处，加 `render.ts:45` 的 `RENDER.all`）。改返回值就是改这 10 处，工作量不大但别漏——漏一处就是“拖完线不重绘”。建议先加一个 `INIT.paintTD()` 包住“调用 + 写回 + `requestAnimationFrame(tdsLines)`”，再把 10 处收敛到它，比逐个改安全。

### 5.9 TD 验收清单

| # | 验收项 | 判定方式 |
|---|---|---|
| 1 | 拖卡片 A 到卡片 B 卡面左半边，生成 cause 边 | 出现新连线 + 「这条线已经记下了」 |
| 2 | 拖到右半边，生成 expand 边 | 同上 |
| 3 | 拖到卡片 B 已有手工边的一侧 | 顶部提示「这一侧已经有一条手动的线了」，数据不变 |
| 4 | 拖到自己 | 顶部提示「不能把这张卡片连到它自己」 |
| 5 | 拖到空白处松手 | 无数据变化、无报错 |
| 6 | 3 秒内点「撤掉这条线」 | 边被移除，`locked` 语义不残留 |
| 7 | 示例数据下首次进入 TD，主卡片至少一侧可投放 | 中心卡片存在 ≥1 个 `[data-drop-node]` |
| 8 | 点击右列任意节点（含上周条目） | 中心切换，不跳回默认中心 |
| 9 | 刷新页面 | 手工边仍在，锁定语义仍生效 |
| 10 | 全程控制台 | 0 报错 |

> **v1.2 数据前置**（不带前置条件，这张表有一半验不了）
>
> - 第 1、2、3 项：拿一张**两侧都空**的卡片当目标。右列卡片不接受 `cause`、左列卡片不接受 `expand`，选错卡片会被误判成“没修好”。
> - 第 7 项：只能在**周二至周日**验；周一示例本身就有 `cause` 投放区，天然通过。
> - 第 8 项：把系统日期设成**周一**，或用“本周有一条卡点 + 6 天前有同样字眼”的构造数据；周二至周日的数据里没有跨周节点，验不出来。
> - 第 4 项：必须在 `ACTIONS.link` 之前拦，`link` 返回的 `node` 分不清“自连”和“解析不到”。

---

## 6. 架构收口

### 6.1 A1 删除 48 个未使用导入

逐文件清单（去注释后重新核对；`render.ts` 的 `ACTIONS` 只在文件头注释里出现过，实际未使用）：

| 文件 | 删除 |
|---|---|
| `domain/config.ts` | UTIL、STORE、STATE、ACTIONS、ENGINE、LLM、DERIVE、RENDER、INIT（9 个，整块） |
| `domain/util.ts` | STORE、ACTIONS、ENGINE、LLM、DERIVE、RENDER、INIT（保留 CONFIG、STATE） |
| `storage/db.ts` | STATE、ACTIONS、ENGINE、LLM、DERIVE、RENDER、INIT |
| `advice/engine.ts` | STORE、STATE、ACTIONS、LLM、DERIVE、RENDER、INIT |
| `advice/derive.ts` | STORE、STATE、ACTIONS、ENGINE、LLM、RENDER、INIT |
| `advice/llm.ts` | STATE、DERIVE、RENDER、INIT |
| `stores/actions.ts` | LLM、RENDER |
| `ui/render.ts` | ACTIONS、ENGINE、LLM |
| `ui/init.ts` | ENGINE、DERIVE |

**校验方式**：删完后重跑一次“符号使用审计”（按符号名去注释统计），期望未使用数归零；`npm run typecheck` 通过。项目当前没有 ESLint，可加一条最小规则 `no-unused-vars`（可选，需新增依赖，不强制）。

### 6.2 A2 打散循环依赖

目标依赖方向（只允许从左指向右）：

```
types → config → util → storage/db → stores/state
                                 ↘ stores/actions → advice/* → ui/render → ui/init → router
```

落地规则：

- `config` 不依赖任何业务模块（纯常量）。
- `util` 只依赖 `config`（详见 A3）。
- `engine` / `derive` 只依赖 `config`、`util`（`derive` 内部可自引用 `DERIVE`）。
- `llm` 依赖 `config`、`util`、`storage`、`engine`，**不允许依赖 `actions`**（v1.2 修正：原文写“只依赖 config/util/storage”，但 `llm.ts:174/185` 用了 `ENGINE.signals` / `ENGINE.tooSimilar`，`llm.ts:312` 还调了 `ACTIONS.llmTryConsume`。后者只要换成 `STORE.llmConsume` 就等价，且这一步是 A6 能否收敛的前提）。
- `render` 依赖 `config`、`util`、`storage`、`state`、`derive`，**不依赖 actions / init**（v1.2 修正：`render.ts:1028` 用了 `STORE.byteLength` 算存储占用，原规则漏了 `storage`；漏了它，照规则改会编译不过）。
- `init` 作为编排层，允许依赖全部。

做完 **A1 + R1**（R1 得把 `llm` 的 `ACTIONS.llmTryConsume` 换成 `STORE.llmConsume`）之后，剩下的边才构成这条链；`render` 仍依赖 `init` 的 `renderNotices`，需把 `renderNotices` 下移到 `render` 或上移到独立的小模块，见 A4。**光做 A1 不够**——`actions → init` 的 4 条边和 `llm → actions` 的 1 条边都不是“未使用导入”，删不掉。

### 6.3 A3 UTIL / STATE 解耦

**现状**：`UTIL.today()` 读 `STATE.ui.demoOffset`，而 `demoOffset` 全项目从未被赋值（只在 `init.ts:72` 被判断过）。

**方案**：

1. 删除 `STATE.ui.demoOffset` 与 `init.ts:72` 的相关判断（demo 偏移模式已废弃）。
2. `UTIL.today()` 改为不读任何状态的纯函数。
3. `util.ts` 去掉对 `STATE` 的导入，纯函数层彻底干净。

### 6.4 A4 持久化与渲染的边界

- **`INIT.settle` → `ACTIONS.settle`**：把 `STORE.sweep + save` 的组合搬进 ACTIONS，INIT 只负责调用与提示。这是全项目唯一一处“非 ACTIONS 的业务写”。
- **`RENDER.renderNotices`**：把 notice 渲染留在 `RENDER`（标题是渲染），由 INIT 调用 `RENDER.renderNotices()` 取代 `INIT.renderNotices()`，从而切断 `render → init` 这条反向边。
- **`RENDER.tds` 不再写 STATE**（见 T7）。

### 6.5 A5 路由收敛

现状两套导航并存：

- `App.vue` 注入 `setNavigator` → `router.push`；
- `router.afterEach` 反过来回调 `INIT.setPage`；
- `goPage` 无人调用。

**方案（v1.2 修正，与 R2 对齐）**：只保留一条链——`router` 是唯一入口，`afterEach` 调 `INIT.setPage`；`App.vue` 的 `setNavigator` **删除**，nav 点击改调 `goPage`，`goPage` **保留并复活**（内部 `router.push`）。页面可见性仍由 `INIT.setPage` 控制（本轮不改）。

> **v1.2 说明**：v1.0 这里写的是“`goPage` 删除”，而附二 R2 的落地方案恰恰需要 `goPage` 当唯一跳转入口 —— 两处约定相反，按本节修正后的写法为准。另外 R2 要解决的“URL 与界面脱钩”不在本节射程内：本节只是拆掉 `setNavigator`，真正的 4 个 `INIT.setPage` 调用点仍要按 R2 改成 `goPage`。

### 6.6 A6 类型收口（分三步，别一次开）

1. **第一步**：`domain/` 与 `advice/` 打开 `strict`（这两个目录改动面小、有明确入参出参）。
2. **第二步**：`ui/dom.ts` 的 `el()` 改成泛型 `el<T extends HTMLElement = HTMLElement>(id: string): T | null`，把调用处的 `any` 收窄。
3. **第三步**：`render.ts` 的 `RENDER.node` 返回 `HTMLElement`，`STATE` 用 `Readonly` 包装渲染层可见的部分。

**验收**：`npm run typecheck` 通过，且新增的 `any` 为 0（存量允许保留，但需在同一文件改动时顺手收窄）。

> **v1.2 实测：这一步的规模被严重低估，且顺序不能反**
>
> 我在 `D:\EvolveLog` 的副本上按本节写了一份 `include: ["src/domain/**/*.ts", "src/advice/**/*.ts"]` + `strict: true` 的配置实跑，结果：
>
> | 状态 | strict 报错数 | 分布 |
> |---|---|---|
> | 现状直接开 | **502** | 全项目 8 个文件（`actions 122`、`derive 108`、`engine 75`、`render 53`、`init 52`、`llm 36`、`db 32`、`util 24`） |
> | 删完 A1 的 48 个导入后 | **502** | 同上，没变 |
> | 再把 `ACTIONS.llmTryConsume` 换成 `STORE.llmConsume` | **275** | `derive 108`、`engine 75`、`llm 36`、`util 24`、`db 32` |
>
> 两条结论：
>
> 1. **`include` 只决定入口文件**，被 import 的文件一样按 strict 检查。`config.ts` 现在 import 了 9 个模块，所以“只给 `domain/` 开 strict”在 A1 之前等于给全项目开。
> 2. 即使 A1 做完，`llm.ts` 还 import `ACTIONS`，从那里又拖进 `actions → render → init`。**A6 的入口必须排在 A1 和 R1 之后**，并且要先做 §6.2 里那条 `llm` 改 `STORE.llmConsume`。
>
> 另外 `storage/db.ts` 的 32 个错误会被连带检查（它在 `advice/llm.ts` 的依赖链上），预算里要算进去，别按“`domain/` + `advice/` 改动面小”估。

### 6.7 A7 死代码清理

| 位置 | 内容 |
|---|---|
| ~~`router/index.ts:35-41`~~ | ~~`goPage`~~ **不删**（v1.2 修正：A5/R2 要把它复活成唯一跳转入口） |
| `stores/state.ts:16,55`、`util.ts:36`、`init.ts:72` | `demoOffset` |
| `derive.ts:464-465,538-539` | `leftCount` / `rightCount`（视图未消费） |
| `package.json` | `pinia`（若确定不做 §6.9 的选项 B） |

### 6.8 A8 其他一致性

- `index.html` 内联脚本硬编码了 6 个主题 id，与 `CONFIG.THEMES` 重复，建议改为从同一份常量生成，或在注释里标注“改动必须同步”。
- `legacy/index.legacy.html`（223KB）与 `src/` 是同一逻辑的两份拷贝，长期并存必然漂移。建议归档到一个明确标注“只读参考”的位置，并在 README 式注释里写清不再维护。

### 6.9 A9 Vue 定位决策（需要你拍板）

| 选项 | 内容 | 收益 | 代价 |
|---|---|---|---|
| **A（推荐，短期）** | 冻结外壳：Vue 只做挂载 + 路由，明确禁止新增响应式逻辑；重心放在 TD 修复与分层收口 | 风险最低，1-2 天量级改动 | Vue 的价值只剩路由 |
| B（中期） | 真正 Vue 化：`STATE` 改 `reactive`，逐页把 `RENDER` 换成组件 | 长期可维护性 | 要重写 52KB 渲染层，回归面极大 |
| C | 回归纯原生单文件，删 Vue/Vite | 体积与依赖最干净 | 丢掉路由与构建，前面迁移白做 |

**倾向 A**。理由：当前 UI 已经稳定，TD 的问题是“命中与反馈”，不是“渲染技术栈”；在引入响应式之前，必须先解决“两个渲染源并存”的隐患（否则 Vue 一重渲染就会把命令式 DOM 抹掉）。

---

## 7. 流程健壮性

### 7.1 F1 `applyModelAdvices` 真值误判

`init.ts:188` 用 `if (ACTIONS.applyModelAdvices(...))`，而该函数返回 `{ok:false, reason}` 这样的对象，恒为真。改为 `result && result.ok === true`。

### 7.2 F2 结算的未来日期死锁

`STORE.sweep` 用“今天 < 最大日期”判断时钟回退。一旦导入或历史数据里存在未来日期，结算会永久停摆，且提示语会误导用户（提示“设备日期被回退”）。

**方案**：

- 区分两种情形：数据里存在未来日期（数据问题）与今天 < 最近一次结算日（时钟问题）。
- 数据侧：导入时对 `> today` 的日期给出提示，但**不为它停摆全局结算**；结算只跳过未来日期那一天的建议过期。
- 时钟侧：保留现有「本次不做结算」的行为。

> **v1.2 补充：这条缺一个“怎么区分”的落点**
>
> 要判断是“数据里有未来日期”还是“时钟被回退”，必须有一个**持久化**的“上次见到的今天”。现在 `STATE.ui.settledOn` 只活在内存里（`state.ts:56`），刷新即丢，只看 `todayKey < maxDayKey` 这一条判断根本分不出两者——这正是 F2 的死结所在。
>
> §3 又限定“不改数据结构”，所以判别依据只能落在 DB 之外，例如独立的 `evolve-log.last-seen` 键；或者退一步：**只要存在 `> today` 的日期就按数据问题处理，结算继续跑，只是跳过那几天的建议过期**（推荐这个，改动最小，也不用新增存储键）。
>
> 这个决定要先落，否则 R4 的导入提示和 F2 的结算判断会写成两套互相打架的逻辑。

### 7.3 F3 全量写盘节流

`ACTIONS.persist` 每次都 `JSON.stringify(整个 DB)`。建议：

- 输入类动作（改草稿）不落盘（现在也没落）。
- 高频动作（打分、切主线、筛选）合并到 200-300ms 的防抖写盘。
- 保留“立刻写盘”版本给关键动作（接受建议、建边、导入、清空）。

**验收**：2000 条记录下连续操作 10 次，主线程无明显掉帧（可用 `performance.now()` 手工测）。

### 7.4 F4 跨零点

`INIT.settle` 只在启动时跑一次。建议加一个轻量的 `visibilitychange` / 5 分钟定时器检查 `UTIL.today()` 是否变化，变了就重新 `settle + setPage(当前页)`。

### 7.5 F5 接受上限配置化

新增 `CONFIG.ACCEPT_LIMIT = 2`，替换 `render.ts:202` 与 `actions.ts:165` 里的硬编码 `2`。

### 7.6 F6 启动重复渲染

`INIT.start` 里 `setPage()` 已经渲染当前页，紧接着 `RENDER.all()` 又全量重建一次。建议 `setPage` 增加 `silent` 参数，启动时只调 `RENDER.all()` 一次。

---

## 8. 实施顺序与里程碑

| 里程碑 | 内容 | 退出条件 |
|---|---|---|
| **M0 环境** | R6 git 基线 + README + 发布脚本；R8 环境写进 README（本机已具备 Node 22 / npm 10，不必再“恢复”）；把 TD 验收清单落成手工回归步骤 | `git log` 有基线提交；`typecheck` / `build` / `build:single` 三条命令都能跑通（已实测 `typecheck` 与 `build:single`） |
| **M1 TD 可用** | T1 投放判定、T2 失败反馈、T3 示例数据、T7 渲染副作用上移、R3 硬编码收敛 | §5.9 全部 10 项通过（第 7 项限周二至周日） |
| **M2 TD 一致性** | T4 解析口径、T5 左链窗口、T6 键盘/触屏、R9 焦点管理 | 跨周点击不跳（用周一日期的数据验）、键盘可切中心与建边 |
| **M3 架构卫生** | A1 删导入、A2 依赖收敛、A3 UTIL 解耦、A4 边界、A5 路由收敛、A7 死代码、R1 反向边 | 符号审计未使用数 0；9 模块不再强连通；`grep "INIT\." src/stores/actions.ts` 为 0 |
| **M4 流程健壮** | F1–F6、R2 URL 收敛、R4 导入版本 | 导入含未来日期的数据后，结算仍正常；跨零点建议更新；URL 与界面不再脱钩 |
| **M5 类型收口** | A6 三步（domain → util/db → `el()`/`RENDER.node`），**必须排在 M3 之后** | 两份 tsconfig 都通过；新增 `any` 为 0 |

**v1.2 对顺序的修正**：M5 不能提前。A6 的 502 个错误里有 300 多个是“A1 没做 + `llm` 还依赖 `actions`”造成的假象，先把 M3 做完，M5 的真实工作量才是那 275 个（其中 219 个在 `advice/`、32 个在 `db.ts`）。

**并行建议**：M1 是纯 TD 改动，M3 是纯机械改动（删导入、删死代码），两者可以并行；A2/A4 必须等 M1 结束后做，否则会和 TD 改动冲突。R5（快照回滚）建议放到 M4 之后，它与 F3 的防抖写盘在同一个函数里，先做 F3 再做 R5 能少返工一次。

---

## 9. 回归验证清单

每次改动后至少跑一遍：

**数据流**

1. 首次打开 → 引导 → 「先看看示例」→ 今日/日志流/周回顾/TD 四页均有内容。
2. 「一键清除」后示例内容消失，手动新增的记录保留。
3. 导出 JSON → 清空 → 导入，记录、建议状态、周评、手工边全部还原；导出文件里 `modelKey` 为空。
4. 导入一个非法 JSON、一个含未来日期的 JSON，现有数据零改动。

**建议流**

5. 记 1 条 → 打分 5 → 生成建议 → 接受 1 条 → 明日提醒出现（可用改系统日期或直接改 `remindDate` 验证）。
6. 不填 key 时，生成建议全程无网络请求（DevTools Network 为空）。
7. 填一个错误 key → 生成建议时提示「已切到本地分析」，记录与建议不受影响。

**TD**

8. §5.9 全 10 项（第 7、8 项按 §5.9 末尾的“数据前置”执行，否则示例数据下验不出来）。

**视觉**

9. 六套主题切换全部生效，无硬编码颜色残留（搜索 `#` 十六进制只应出现在变量层）。

---

## 10. 风险与回滚

| 风险 | 触发条件 | 应对 |
|---|---|---|
| TD 投放判定改动误伤自动派生 | 把 `data-drop-node` 加到卡片本体后，自动渲染的节点也被当作目标 | 只有拖拽态才启用目标；非拖拽态 `tdsDropAt` 不返回任何结果 |
| 删除未使用导入时误删真实依赖 | 注释里的同名符号骗过审计 | 删除后必须跑 `typecheck` + TD 手工回归 |
| `n-ent` 全库解析带来性能问题 | 数据量上千天 | `entryDayKey` 已是线性，可加一层“本周/近 30 天优先、命中即返回”的短路 |
| 示例数据调整引发老用户数据异常 | 老用户 `sampleDays` 已含旧边 | 只改新注入的示例；老数据靠 `clearSample` 的现有过滤清理 |
| 路由收敛后深链失效 | 静态托管无 SPA 回退 | 保持 `dist` 的 history 模式说明；离线包继续用 hash |

**回滚**：本次所有改动都在 `src/` 内部，没有数据结构变更（除示例边）。回滚只需还原文件；`localStorage` 中的 `evolve-log.broken` / `evolve-log.pre-clean` 备份机制不受影响。

---

## 11. 待决策

1. §6.9 的技术路线选 A / B / C（建议 A）。
2. T3 的示例数据方案选 a（只锁一侧）还是 b（完全不预置）。
3. 是否接受新增 `CONFIG.TDS_CAUSE_WINDOW`、`CONFIG.ACCEPT_LIMIT` 这类“修复型常量”（不涉及数据版本升级）。
4. ~~M0 的环境恢复由谁执行~~ **已解决**：本机已有 Node 22.23.2 / npm 10.9.8，`typecheck` 与 `build:single` 实测可跑，M0 只剩 git 基线与 README。
5. **新增**：T6 的触屏走哪条路——卡片上静态 `touch-action`（代价是卡片区域不能滑动滚页），还是长按 300ms 进入拖拽（体验更接近原生，但要处理长按与点击的冲突）。
6. **新增**：F2 的“上次见到的今天”放在独立的 `evolve-log.last-seen` 键，还是退一步“存在未来日期就按数据问题处理、结算继续”。后者零新增存储，推荐。

---

## 附：一句话版本

先把 TD 从“必须瞄准卡片边缘 24px 且失败无反馈”改成“拖到卡面上就行、失败必有说明、示例里拖得动”，再机械清掉 48 个无用导入并把 9 个模块的强连通拆开，最后补上结算与跨零点的健壮性；Vue 要不要真化，等 TD 稳了再决定。

---

## 附二：其他问题的解决方案（v1.1 追加，2026-12-15）

> 追加说明：本段在评审 v1.0 之后写成，**前文未做任何修改**。凡 §4 问题总表已列出且结论正确的，这里不重复；本段只处理三类内容：① §4 完全没列的问题；② 前文结论需要修正的；③ 前文只给了方向、落地方式不成立的。

### 对应关系（便于回填 §4）

| 补充项 | 处理的缺口 | 与前文关系 |
|---|---|---|
| R1 | `ACTIONS → INIT` 的 4 条反向边 | 修正 §6.2 的结论 |
| R2 | URL 与页面状态脱钩 | 补充 A5 |
| R3 | 20 字上限 / 接受上限 / 主题 id 三处硬编码 | 合并 F5 与 A8 |
| R4 | 导入不看 `version` | 新增 |
| R5 | 写盘失败不回滚内存态 | 补充 F1 |
| R6 | git 基线 / README / 发布脚本 | 补充 M0 与 §10 |
| R7 | 死代码补遗 + 分目录 strict 的落地方式 | 补充 A6 与 A7 |
| R8 | 环境结论与换行符 | 修正 §2.2 |
| R9 | 弹层焦点管理 | 补充 T6 |

### R1 `ACTIONS → INIT` 的反向边（修正 §6.2）

**现状**：§6.2 断言“做完 A1 之后，剩下的边本身就构成这条链”。核对后不成立——`actions.ts` 有 4 条真实的 `INIT` 调用，A1 删不掉它们。

| 位置 | 调用 | A4 是否已处理 |
|---|---|---|
| `actions.ts:20` | `INIT.renderNotices()` | 是（渲染侧归位） |
| `actions.ts:24-25` | `INIT.addNotice()` + `INIT.renderNotices()` | 否 |
| `actions.ts:256` | `INIT.applyTheme()` | 否 |
| `actions.ts:477` | `INIT.settle()` | 是（搬进 ACTIONS） |

**方案**：

1. `addNotice` 下移。它现在只是数组 push 加去重（`init.ts:23-25`），把这段逻辑变成 `STATE.ui.notices` 的纯操作，放 `stores/state.ts`（`pushNotice(message)`）。
2. 把 `init.ts:32-41` 的 `renderNotices` 搬进 `RENDER`；`ACTIONS.persist` 改调 `RENDER.renderNotices()`。`actions → render` 属于链上正向边，允许，不成环。
3. `ACTIONS.setTheme` 删掉 `INIT.applyTheme()`，只写 db + persist；由 `init.ts:820-824` 的 `theme-pick` 分支在 `ACTIONS.setTheme()` 返回 `true` 之后再调 `INIT.applyTheme()`。业务写入口从此不碰 DOM。
4. `importData` 里的 `INIT.settle()` 按 A4 的结论改为 `ACTIONS.settle()`（A4 已把 `STORE.sweep + save` 搬进 ACTIONS），`INIT.settle` 只保留调用与提示。

**验收**：

- `grep "INIT\." src/stores/actions.ts` → 0 条。
- `grep "INIT\." src/ui/render.ts` → 0 条。
- 依赖图不再是强连通：`actions` 的最长可达链停在 `render`，不再回到自己。
- 行为不变：保存失败仍出顶部提示；换色调仍即时生效。

**风险**：`setTheme` 的调用点不止 `theme-pick` 一处，改完后要确认上游都补了 `applyTheme`，否则会出现“色调存下来了但界面没换”。

> **v1.2 修正**：实测 `ACTIONS.setTheme` **只有 `init.ts:821` 一个调用点**（其余 377/386/854 三处 `applyTheme` 分别属于导入、清空、启动，与 `setTheme` 无关）。所以这条改造比原文估计的安全得多，只剩一个约束：必须等 `setTheme` 返回 `true` 再调 `applyTheme`，否则会变成“界面换了但没存上”。

### R2 URL 与页面状态脱钩（补充 A5）

**现状**：A5 只删代码，不解决症状。`INIT.setPage` 仍被 4 处业务代码直接调用，绕过 router：

| 位置 | 场景 | 症状 |
|---|---|---|
| `init.ts:657` | TD 页「回看那天」 | 界面切到日志流，地址栏仍是 `/td`，刷新跳回 TD |
| `init.ts:610` | 日志流空态「去记一行」 | 同上 |
| `init.ts:301` | 引导结束 | 若在 `/weekly` 完成引导，界面是今天页、URL 还是 weekly |
| `init.ts:387` | 清空数据后 | 同上 |

**方案**：确立“router 是唯一入口”，`INIT.setPage` 退化为纯渲染函数。

1. `INIT.setPage(page)` 只做三件事：切 `.nav__item` 选中态、切 `.page.is-active`、渲染当前页。不再被业务代码直接调用。
2. 保留 `router/index.ts:35` 的 `goPage`——A5 原计划是删除它，这里改为**复活**：`goPage(page)` 内部 `router.push('/' + page)`；`afterEach` 里调 `INIT.setPage`，这条链保持不变。
3. 4 处调用点改为 `goPage(...)`。其中 `tdsOpenDay` 要额外处理：`router.push` 是异步的，渲染发生在 `afterEach` 里，滚动必须等渲染完成：

```
// tdsOpenDay 改后：先写会话状态，再推路由，最后等渲染完再滚动
STATE.ui.streamFilter = 'all';
STATE.ui.expandedDates = [key];
router.push('/stream').then(function () {
  window.requestAnimationFrame(function () {
    var row = document.querySelector('#streamList .stream-day__row[data-date="' + key + '"]');
    if (row) row.scrollIntoView({ block: 'center' });
  });
});
```

4. `router/index.ts:21-32` 的 `syncing` 标志可以保留，但含义要改写清楚：它现在防的是“`afterEach → setPage` 又触发路由”的回环，而 `setPage` 不再发路由后这条环已不存在，可简化为“同一 page 不重复渲染”。

**验收**：

- TD 点「回看那天」→ URL 变 `/stream`，刷新后仍在日志流且那天是展开的。
- 设置页清空 → URL 变 `/today`。
- 浏览器后退能从 stream 回到 td，界面跟随。
- `grep "INIT.setPage" src` 只剩 `router/index.ts` 一处 + `App.vue` 启动一次。

**风险**：`dist` 是 history 模式，静态托管必须有 SPA 回退，否则深链 404（`router/index.ts:16` 的注释已写明）；离线包（single 模式）继续用 hash，不受影响。

### R3 三处硬编码收敛（合并 F5 与 A8）

**现状**：

| 常量 | 硬编码位置 | 应改为 |
|---|---|---|
| 20 字上限 | `db.ts:90`（`truncate(text, 20)`）、`render.ts:270`（`' / 20 字'`）、`render.ts:274`（`'到 20 字了'`）、`render.ts:279`（placeholder）、`TodayView.vue:17/18/31` | `CONFIG.MAX_ENTRY` |
| 接受上限 2 | `render.ts:202`、`actions.ts:165`（即 F5） | `CONFIG.ACCEPT_LIMIT` |
| 主题 id | `index.html:16` 的 `['warm','cream',...]` | `CONFIG.THEMES` |

**方案**：

1. `render.ts:270/274/279` 三处改用 `CONFIG.MAX_ENTRY` 拼串，不再写字面量。
2. `db.ts:90` 的 `20` 改为 `CONFIG.MAX_ENTRY`（该文件已 import CONFIG，无需新增依赖）。这是**最危险的一处**：它是导入/读取时的静默截断，改了 `MAX_ENTRY` 却没改它，老数据会被裁掉。
3. `TodayView.vue` 的三个字面量不要删，只在行尾加注释“由 `RENDER.inputMeta` 覆盖；改上限只改 `CONFIG.MAX_ENTRY`”。它们是首帧占位，`render.ts:270-279` 每次输入都会重新覆盖，删掉反而会让首帧闪一版空文本。
4. 主题 id：`index.html` 是构建入口，构建期拿不到 `CONFIG`，所以**不要试图运行时生成**。改为加一条零依赖的一致性闸门——`scripts/check-theme-ids.mjs` 用正则分别读 `index.html` 的 `known` 数组与 `config.ts` 的 `THEMES` id，不一致就 `process.exit(1)`；挂到 `package.json` 的 `prebuild`。加第七套主题忘了同步时，构建直接失败。

> **v1.2 补充**：npm 只会为**同名**脚本跑 `pre` 钩子，`prebuild` 不会在 `npm run build:single` 之前触发。R6 的 `release.ps1` 先跑 `build` 再跑 `build:single`，所以发布链路是被覆盖住的；但如果有人直接跑 `npm run build:single`，闸门会被绕过。要么再加一个 `prebuild:single`，要么在 README 里写明“发版只走 `npm run release`”。

**验收**：

- 把 `MAX_ENTRY` 改成 30，不改任何其他文件，计数、警告、placeholder、`sanitize` 截断全部自动变 30。
- 把 `ACCEPT_LIMIT` 改成 1，按钮禁用阈值与 `accept()` 的拒绝阈值同步变 1。
- 往 `CONFIG.THEMES` 加一个主题但不同步 `index.html`，`npm run build` 报错退出。

### R4 导入的版本口径（新增）

**现状**：`db.ts:342-347` 只校验 `version` 键存在，不校验值；`sanitize`（`db.ts:46-220`）全程不读 `source.version`（全项目 0 处引用）。后果是 v1/v2/v3 的文件会被“成功导入”，不认识的字段静默丢弃，用户以为数据完整迁过来了。

**方案**（推荐 2 + 3 组合）：

1. 显式迁移表：当前没有历史迁移函数可写，属于提前投资，暂不做。
2. **未来版本直接拒绝**：`Number(version) > CONFIG.VERSION` 时返回 `{ ok: false, error: '这份数据来自更新的版本（v' + version + '），当前是 v4，导入会丢字段' }`。这条必须做，否则新版本导出的文件在旧代码里会被误解。
3. **旧版本允许但必须提示**：`version < CONFIG.VERSION` 时照常走 `sanitize`，成功后 `pushNotice('这份数据是 v' + version + ' 导出的，已按 v4 结构重新整理，个别字段可能没有保留')`。有 `evolve-log.pre-clean` 兜底，风险可控。
4. **版本号必须单独带出来**（v1.2 补，否则第 3 条写不出来）：`STORE.sanitize` 用 `emptyDB()` 做骨架，`version` 会被重置成 `CONFIG.VERSION`（`db.ts:28`），而 `STATE.ui.importPending` 存的正是 sanitize 后的对象 —— 等用户点“导入”时，原始版本早就没了。做法：`parseImport` 的返回值加一个 `sourceVersion`，随 `importPending` 一起存进 `STATE.ui`，`import-confirm` 里再从它取。

**验收**：

- 导入 `version: 3` 的文件 → 成功 + 顶部提示。
- 导入 `version: 99` 的文件 → 拒绝，零写入，现有数据不动。
- 导入当前版本 → 成功、无提示。

### R5 写盘失败的最小回滚（补充 F1）

**现状**：F1 只修了“提示真假”，不解决“内存已改、磁盘没写”。目前只有 6 个动作自带回滚（`link` 手动 filter、`applyModelAdvices` 备份 `before`、`finishOnboarding` / `importData` / `clearData` / `clearSample` 各存 `before`）；其余 **16** 个（`record` / `deleteEntry` / `setMain` / `setScore` / `setCause` / `setBlank` / `seal` / `accept` / `skip` / `dismiss` / `completeAdvice` / `setWeeklyWill` / `setTheme` / `setModelKey` / `clearModelKey` / `unlink`）失败后内存照改不误。其中 `setModelKey` / `clearModelKey` 已经检查了 `persist` 返回值并在 `init.ts:161/168` 提示失败，属于“提示对了但内存没回滚”；剩下 14 个连提示都是成功。

> **v1.2 修正**：原文写“15 个”，漏了 `seal()`（`actions.ts:125-147`，写 `day.sealed` 后直接 `persist()` 不看返回值）；同时原文说 `setModelKey` / `clearModelKey`“界面照常显示成功”也不准确，这两个的失败路径是有提示的。

**方案**（两步，先做 1）：

1. **可见性**：`ACTIONS.persist` 失败时把 notice 升级为阻断式——notice 区加 `role="alert"`，文案改为“本次改动**没有保存**，关掉页面会丢失”，且不被后续成功保存自动清除（现在 `actions.ts:17-21` 会自动清）；同时在 `window.beforeunload` 挂一次性确认，仅在“有未落盘改动”标志为真时触发。
2. **快照回滚**：给 `ACTIONS` 加一个包装，只用于 6 个高频动作：

```
mutate: function (fn) {
  var snapshot = JSON.parse(JSON.stringify(STATE.db));   // 或 structuredClone
  var result = fn();
  if (!ACTIONS.persist()) {
    STATE.db = snapshot;
    RENDER.all();
    return { ok: false, reason: 'persist' };
  }
  return result;
}
```

不要给这 16 个动作各写一遍手写回滚——`link` 已经手写过一次，重复代码的维护成本高于一次深拷贝。

**验收**：临时把 `STORE.save` 覆盖成 `() => false`，依次执行“记一条 / 删一条 / 打分 / 设主线 / 接受建议 / 略过建议”，界面出阻断提示，且刷新后数据与操作前一致。

**风险**：`JSON.parse(JSON.stringify())` 在 2000 条记录下约 1-2ms，且只作用在 6 个动作上，可接受。若后续接 F3 的防抖写盘，快照要在防抖回调里取，不能放在动作入口，否则会拍到“尚未落盘但已合并”的中间态。

### R6 工程底座：git 基线 / README / 发布脚本（补充 M0 与 §10）

**现状**：

- `D:\EvolveLog` 已 `git init`，但**零提交**（`git log` 报 “does not have any commits yet”）。§10 写的“回滚只需还原文件”目前不成立——没有基线，被覆盖的文件回不来。
- 根目录没有 `README.md`；`doc/维护阶段-Prompt.md:12-13` 仍在描述“正式代码只有一个文件 `index.html`，约 226KB，无框架、无构建”，与现状矛盾，而 §3 又规定不改 `doc/`。
- `dist` / `dist-offline` / `release` 被 `.gitignore:1-4` 排除，发布靠手工压缩。

**方案**：

1. **M0 第一条，排在所有代码改动之前**：`git add -A` → 核对 35 个未跟踪文件（含本方案文档）、不含 `node_modules`/`dist`/`release` → `git commit -m "chore: 建立仓库基线"` → `git tag -a v3.1.0`。之后每完成一个 T/A/F/R 项提交一次，提交信息带编号（如 `fix(T1): 卡片本体可作为投放目标`），这样 §8 的里程碑能直接对应到提交历史。
2. **根目录 `README.md`**（不碰 `doc/`），至少写三块：
   - 产物：`dist` = history 模式托管用；`dist-offline` = 单文件离线（hash 模式，`file://` 可开，需 < 300KB）；`release` = 打包产物。
   - 命令：`dev` / `build` / `build:single` / `typecheck` / `release`。
   - 一句声明：`doc/维护阶段-Prompt.md` 描述的是 legacy 单文件版，已被本仓库取代，改代码请以 `src/` 与本文档为准。**这一段同时解开了 §3“不许改 doc/”的死结**——不改原文，只在新文件里声明它已过期。
3. **发布脚本** `scripts/release.ps1`：`build` → `build:single` → 断言 `dist-offline/index.html` 字节数 < 300KB → `Compress-Archive` 出 `release/evolve-log-offline-<yyyyMMdd>.zip`，挂到 `npm run release`。这样 §9 里“单文件 < 300KB”从人工检查变成闸门。

**验收**：

- `git log --oneline` 有基线提交；随便改一行 → `git checkout -- .` 能干净还原。
- 新同事只读 README 就能分清三个产物目录。
- `npm run release` 一条命令出包；把体积上限临时调小能触发报错退出。

### R7 死代码补遗 + 分目录 strict 的落地方式（补充 A6 / A7）

**A7 漏掉的死代码**：

| 位置 | 内容 | 处理建议 |
|---|---|---|
| `types.ts:4` | `Entry.time` 从未被写入 | 删除 |
| `types.ts:27` | `Advice.ruleCard` 从未被写入或读取 | 删除 |
| `advice.expireAt` | 4 处写入（`llm.ts:211`、`engine.ts:293`、`actions.ts:169/381`）+ `sanitize` 透传，**0 处读取**（过期判定实际用 `remindDate` 字符串比较） | 保留但标注 `@deprecated 过期判定不看这个字段`；删除属于数据结构变更，违反 §3 |
| `router/index.ts:8` | `PageStub` 占位组件 | 随 A5 收敛一并删除 |
| `router/index.ts:5` 与 `config.ts:27` | `PAGES` 定义了两遍 | 以 `CONFIG.PAGES` 为准，router 从这里派生 |

**A6 第一步的落地方式**：单 `tsconfig.json` 无法按目录开关 `strict`。两条可行路径：

1. **第二份配置（推荐）**：新增 `tsconfig.strict.json`，`extends` 主配置、`include` 只放 `src/domain/**/*.ts` 与 `src/advice/**/*.ts`、`compilerOptions.strict: true`；`typecheck` 改为 `vue-tsc -p tsconfig.json --noEmit && vue-tsc -p tsconfig.strict.json --noEmit`。零新依赖。
2. 项目引用（`references` + `composite`）：成本更高，收益是增量构建，当前规模不需要。

**要修正 A6 的工作量估计**：`advice/` 三个文件合计约 1250 行（`derive.ts` 548 / `engine.ts` 374 / `llm.ts` 327），开 `strict` 会一次性暴露大量“可能为 null”（`db.days[key]` 这种索引访问到处都是）。建议按 `derive → engine → llm` 顺序逐个开、每开一个提一次，不要一次开三个。

> **v1.2 实测补充**：`include` 只决定入口文件，被 import 的文件同样按 strict 检查。所以“只对 `domain/` 开 strict”在 A1 之前等于对全项目开（实测 502 个错误）；`advice/` 还会把 `storage/db.ts` 带进来（32 个）。完整数据与结论见 §6.6 末尾。

**验收**：`npm run typecheck` 两份都通过；`src/domain` 与 `src/advice` 下新增 `any` 为 0。

### R8 环境结论与换行符（修正 §2.2）

**修正**：§2.2 说“当前环境 PATH 中没有 node / npm，`typecheck`、`build:single` 均无法执行”。这在当前这台机器（Windows，`D:\EvolveLog`）上不成立——`npm run typecheck` 已跑通，实测版本为 vue-tsc 2.2.12 / vite 6.4.6 / vue 3.5.47 / typescript 5.9.3，`node_modules` 完整。

因此 M0 的“恢复 Node”应改写为：

1. 把基线写进 README（Node 主版本、`npm ci` 可用、`package-lock.json` 已入库），保证换机能复现。
2. `git config core.autocrlf` 当前是 `true`（Windows 默认），仓库里存 LF、工作区 CRLF。单人 Windows 开发无碍；一旦要在 macOS 演示或多人协作，加 `.gitattributes`：

```
* text=auto eol=lf
*.png binary
*.jpg binary
*.zip binary
```

**验收**：clone 到另一台机器 → `npm ci` → `npm run typecheck && npm run build && npm run build:single` 全部通过。

### R9 弹层焦点管理（补充 T6）

**现状**：`render.ts` 的四个弹层（`modal` 193-250、`settingsModal` 1072-1134、`onboarding` 1135-1179、`themePanel` 1180-1224）都声明了 `role="dialog" aria-modal="true"`，但都没有焦点陷阱，关闭后焦点也不还原（打开时部分弹层会 focus 关闭按钮，如 `settingsModal:1133`、`themePanel:1223`、`onboarding:1178`、`init.ts:115` 的建议卡，仅此而已）；`aria-modal` 声明了却没有 `inert` / `aria-hidden` 屏蔽背景。

**方案**：抽一个 `ui/focus.ts`（约 40 行）：

- `trapFocus(root)`：拦截 Tab / Shift+Tab，首尾循环，并记录 `document.activeElement`。
- `releaseFocus()`：弹层关闭时把焦点还给记录的元素。
- 四个弹层在 `replaceChildren` 之后调 `trapFocus`，在清空 `root` 之前调 `releaseFocus`。

**验收**：打开建议卡 → Tab 只在弹层内循环 → Esc 关闭 → 焦点回到「生成建议」按钮；色调面板同理。

### 汇总执行顺序（与 §8 对齐）

| 补充项 | 排入哪个阶段 | 理由 |
|---|---|---|
| R6 | M0 第一条 | 没有基线，后面所有改动都无法回滚 |
| R8 | M0 | 与 R6 同一批做完 |
| R3 | 与 M1 并行 | 纯字符串与常量替换，不碰 TD 逻辑 |
| R1 | M3 内，排在 A2 之前 | 否则 A2 的退出条件“9 模块不再强连通”达不到 |
| R2 / R4 | M4 | 属于流程健壮性 |
| R5 / R9 | M4 之后 | 改动面大、收益中等，不阻塞主链路 |
| R7 | 随 A6 / A7 一起 | 本来就是同一批工作 |

---

## 12. 核验记录（v1.2，2026-12-15）

> 按附二以来的追加惯例，本节放在文末，章号接 §11。

### 12.1 手段

| 手段 | 用途 |
|---|---|
| 逐条代码定位 | 核对 19 个 T/A/F 项与 9 个 R 项的位置、逻辑与行号 |
| TypeScript 编译器 API | 统计导入符号与实际使用；按 `@/*` 解析模块图；Tarjan 求强连通分量 |
| esbuild + Node | 把 `domain/`、`advice/` 打成 ESM，直接调 `ACTIONS.sampleDB` / `GRAPH.view` / `GRAPH.resolve`，绕开浏览器复现 TD 数据层 |
| 项目副本 + `vue-tsc` | 在副本上试删 48 个导入、试开 strict，量化改动后的真实报错数 |
| 实跑命令 | `npm run typecheck`、`vite build --mode single`（输出到临时目录，没有覆盖 `dist/`） |

约束：所有验证都在副本或内存里做，`D:\EvolveLog` 的源码、`dist`、`dist-offline` 未改动，`git status` 与核验前一致。

### 12.2 逐项结论

| 项 | 成立 | 关键证据 |
|---|---|---|
| T1 | ✓ | `.tds-drop` 宽 24px、`left:-17px`，实际只覆盖卡片内侧 7px；卡片本体只有 `data-drag`/`data-node` |
| T2 | ✓ | `init.ts:777-787` 只处理 `ok` 与 `persist` 两个分支 |
| T3 | ⚠ 6/7 天 | 周二至周日中心 0 个投放区；周一不生成 cause 边，有 1 个 |
| T4 | ✓ | 周一示例数据必然出现：右列 `n-ent:sample-e32` 可见但 `resolve` 为 null；构造数据同样可复现 |
| T5 | ✓ | 周一 `weekMains` 只有今天一条，`left=[]`，只渲染空槽 |
| T6 | ✓ | 全项目 4 处 `keydown` 没有一处处理卡片；全项目无 `touch-action` |
| T7 | ✓ | `render.ts:811/813-814/820`；`RENDER.tds()` 共 10 个调用点 |
| A1 | ✓ | 未使用 48 个，逐文件与 §6.1 清单一致；副本上删完 `vue-tsc` 通过 |
| A2 | ✓ | Tarjan 结果：1 个 9 元 SCC（config/util/db/actions/engine/llm/derive/render/init），`state` 是叶子 |
| A3 | ✓ | `demoOffset` 4 处引用、0 处赋值 |
| A4 | ✓ | `init.ts:74-82` 直连 `STORE`；`render.ts:40` 反向调 `INIT` |
| A5 | ✓ | `goPage` 零引用；`setNavigator` + `afterEach` 双链并存 |
| A6 | ✓ | `strict:false`；`el()` 与 `RENDER.node()` 都返回 `any` |
| F1 | ✓ | `init.ts:188` 用 `if (ACTIONS.applyModelAdvices(...))`，对象恒为真 |
| F2 | ✓ | `db.ts:270` 的 `todayKey < maxDayKey` 一旦命中就永久停摆 |
| F3 | ✓ | 每个写动作都 `JSON.stringify` 整个 DB，无防抖 |
| F4 | ✓ | `settle` 只在 `INIT.start` 跑一次，无定时器、无 `visibilitychange` |
| F5 | ✓ | `render.ts:202`、`actions.ts:165` 硬编码 `2` |
| F6 | ✓ | `init.ts:858` `setPage` 之后 859 又 `RENDER.all()` |
| R1 | ✓ | `actions.ts` 有 4 处 `INIT.`（20 / 24-25 / 256 / 477），A1 删不掉 |
| R2 | ✓ | 业务侧 `INIT.setPage` 4 处（301 / 387 / 610 / 657），URL 不跟随 |
| R3 | ✓ | 三处硬编码全部定位到：`db.ts:90`、`render.ts:270/274/279`、`TodayView.vue:17/18/31`、`index.html:16` |
| R4 | ✓ | `parseImport` 只验键存在不验值；`sanitize` 全程不读 `version` |
| R5 | ✓ | 6 个动作有回滚；无回滚的是 16 个（原文 15，漏 `seal`） |
| R6 | ✓ | `git log` 无提交；未跟踪文件 35 个；无 README；`doc/维护阶段-Prompt.md` 仍称“只有一个 `index.html`，226KB” |
| R7 | ✓ | `leftCount/rightCount` 只写不读；`expireAt` 4 写 0 读；`ruleCard` 只存在于类型里 |
| R8 | ✓ | node 22.23.2 / npm 10.9.8；`typecheck` 退出码 0；`build:single` 235.73 kB |
| R9 | ✓ | 4 个 `role="dialog"`，无焦点陷阱、无 `inert`、关闭不还原焦点 |

### 12.3 关键数字

- 示例数据视图：**5 节点 / 4 边 / 3 投放区 / 中心 0 个**（与 §2.1 的浏览器观测一致）
- 未使用导入：**48**（导入符号总数 104）
- 强连通分量：**1 个 9 元**
- strict 报错：现状 **502** → 删完 A1 仍 **502** → 再改掉 `llm → ACTIONS` 降到 **275**（其中 `advice/` 219、`db.ts` 32、`util.ts` 24）
- 单文件构建：**235.73 kB**（gzip 76.52 kB），成品 230.2 KiB

### 12.4 必须换数据才能验收的三项

| 项 | 示例数据为什么验不出来 | 怎么验 |
|---|---|---|
| T3 第 7 项 | 周一示例本身就有 cause 投放区 | 周二至周日打开 TD |
| T4 第 8 项 | 周二至周日右列节点全在本周内 | 把日期设为周一，或用“本周一条卡点 + 6 天前同样字眼”的构造数据 |
| T5 全部 | 示例的主线都落在本周内 | 用“上周标过主线”的真实数据或构造数据 |

### 12.5 本轮没验的部分

- 浏览器里的真实拖拽：Pointer Events 时序、`elementFromPoint` 在页面缩放/滚动下的行为、`dragClickGuard` 与长按的冲突。
- `file://` 直接打开离线包。
- 真实 key 的模型调用与“已切到本地分析”降级路径。
- 无障碍：读屏播报、焦点顺序、键盘走查。
