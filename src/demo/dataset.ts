// DEMO DATASET · 「Java 后端冲刺 · 8 周」演示数据种子（纯数据，不含逻辑）
// 日期锚定、ID 生成与 sanitize 在 build.ts；期望输出与约束由 scripts/check-demo-data.mjs 锁定。
//
// 8 个滚动周（从早到晚；偏移相对注入日 D0）：
//   W1 D-55..D-49 随手记        3 天有记录 / 2 天空白 / 2 天无数据
//   W2 D-48..D-42 时断时续      4 / 2 / 1
//   W3 D-41..D-35 卡点开始重复  5 / 1 / 1
//   W4 D-34..D-28 稳下来        6 / 1 / 0
//   W5 D-27..D-21 开始画 TDS    5 / 0 / 2
//   W6 D-20..D-14 回落          3 / 2 / 2
//   W7 D-13..D-7  回升          6 / 1 / 0
//   W8 D-6..D0    收口          6 / 1 / 0（逐日细节固定在 DEMO_DAYS 末尾，任何改动先跑 npm run check:demo）
// 合计：48 个有数据日（38 天有记录 + 10 天带原因空白日）、62 条记录、低分 12 天。
// 立场：保留空白日与低分日；不写真实人名 / 学校 / 公司；不写「加油 / 坚持 / 自律」式文案；时间不晚于 22:50。

export type DemoRole = 'S' | 'D' | 'L'
export type DemoMark = '' | 'key' | 'unmastered' | 'mastered'

/** TDS 来源树节点种子：[父节点序号（从 1 起，0 = 根）, 角色, 文本, 标记（仅 D 生效）, 折叠]
 *  数组顺序 = 树上顺序 = 引擎 nextD 的扫描顺序，不要随意重排。 */
export type DemoNodeSeed = [number, DemoRole, string, DemoMark?, boolean?]

export const DEMO_GRAPH: DemoNodeSeed[] = [
  [0, 'S', 'Java 后端实习'],
  [1, 'S', 'Java 基础'],
  [2, 'D', '集合', 'mastered'],
  [2, 'D', 'IO 与 NIO'],
  [4, 'L', '字节流'],
  [4, 'L', 'NIO 通道'],
  [1, 'S', '并发'],
  [7, 'D', '线程基础', 'mastered'],
  [7, 'D', '线程池'],
  [9, 'L', '核心参数'],
  [9, 'L', '拒绝策略'],
  [7, 'D', 'JUC 工具类'],
  [12, 'L', '并发容器'],
  [12, 'L', '阻塞队列'],
  [1, 'S', 'JVM'],
  [15, 'D', '内存区域', 'mastered'],
  [15, 'D', '垃圾回收', 'key'],
  [17, 'L', 'G1 收集器'],
  [17, 'L', '可达性分析'],
  [1, 'S', 'MySQL'],
  [20, 'D', '索引', 'mastered'],
  [21, 'L', 'B+ 树'],
  [21, 'L', '最左前缀'],
  [20, 'D', '事务隔离', 'key'],
  [24, 'L', 'MVCC'],
  [24, 'L', '间隙锁'],
  [1, 'S', 'Redis', '', true],
  [27, 'D', '数据类型与编码', 'mastered'],
  [27, 'D', 'RDB、AOF'],
  [27, 'D', '缓存穿透与雪崩'],
  [1, 'S', '算法'],
  [31, 'D', '链表', 'unmastered'],
  [32, 'L', '反转'],
  [32, 'L', '环检测'],
  [31, 'D', '二叉树', 'mastered'],
  [35, 'L', '层序遍历']
]

/** 一条记录：[时间, 正文] 为普通记录；四元组 [时间, 正文, id, adviceId] 为「来自建议」的记录。
 *  普通记录的 id 由 build.ts 按时间顺序生成 sample-e1、sample-e2…… */
export type DemoEntrySeed =
  | [at: string, text: string]
  | [at: string, text: string, id: string, adviceId: string]

export interface DemoAdviceSeed {
  id: string
  text: string
  action: string
  state: 'offered' | 'accepted' | 'skipped' | 'done' | 'expired'
  /** 提醒日相对 D0 的偏移；省略则没有提醒日（skipped / 历史过期样本） */
  remindOffset?: number
  skipReason?: string
  doneEntryId?: string
  kind?: 'content' | 'method'
  duration?: string
  success?: string
  reason?: string
  basisOffsets?: number[]
  anchor?: string
}

export interface DemoDaySeed {
  offset: number
  score?: number
  cause?: string
  blank?: string
  /** 省略时：offset > 0 视为已封存，offset 0（今天）留给体验者点「生成建议」 */
  sealed?: boolean
  entries?: DemoEntrySeed[]
  advices?: DemoAdviceSeed[]
}

export const DEMO_DAYS: DemoDaySeed[] = [
  // ===== W1 · D-55..D-49 随手记（3 / 2 / 2，4 条）=====
  { offset: 55 },
  { offset: 54, score: 3, entries: [['20:40', '看了两节异常处理网课'], ['21:20', '整理异常类的继承关系']] },
  { offset: 53, blank: '忘了' },
  { offset: 52, score: 2, cause: '在探索', entries: [['20:10', '画出线程的五种状态']] },
  { offset: 51 },
  { offset: 50, score: 2, cause: '状态不佳', blank: '太累' },
  { offset: 49, score: 4, entries: [['21:10', '把泛型通配符抄了一遍']] },

  // ===== W2 · D-48..D-42 时断时续（4 / 2 / 1，6 条）=====
  { offset: 48, score: 3, entries: [['20:10', '看懂链表节点的引用']] },
  { offset: 47, blank: '没时间' },
  { offset: 46, score: 2, cause: '难度卡住', entries: [['21:00', '链表反转还是写不出来']] },
  { offset: 45 },
  { offset: 44, score: 4, entries: [['19:50', '照题解抄了一遍反转'], ['20:30', '把双指针的移动条件标出来']] },
  { offset: 43, blank: '不想学' },
  { offset: 42, score: 3, entries: [['20:40', '整理集合的三种遍历方式'], ['21:10', '写了两个遍历的小例子']] },

  // ===== W3 · D-41..D-35 卡点开始重复（5 / 1 / 1，8 条）=====
  { offset: 41, score: 3, entries: [['20:10', '翻了一遍线程池的讲义'], ['21:00', '抄下线程池的七个参数']] },
  { offset: 40, score: 2, cause: '方向偏了', entries: [['21:30', '线程池参数怎么都对不上']] },
  { offset: 39, score: 2, cause: '状态不佳', blank: '太累' },
  { offset: 38, score: 4, entries: [['19:40', '看完索引那一章的网课'], ['20:20', '画了一遍 B+ 树的结构']] },
  { offset: 37 },
  { offset: 36, score: 2, cause: '状态不佳', entries: [['22:00', '翻了两页就看不进去了']] },
  { offset: 35, score: 3, entries: [['20:30', '给室友讲了一遍集合框架'], ['21:10', '整理线程池的七个参数']] },

  // ===== W4 · D-34..D-28 稳下来（6 / 1 / 0，10 条）=====
  { offset: 34, score: 3, entries: [['20:40', '写完索引那一页笔记']] },
  { offset: 33, score: 4, entries: [['19:40', '给室友讲了一遍 MVCC'], ['20:20', '列了事务隔离的四个级别']] },
  { offset: 32, score: 3, entries: [['20:00', '跑了两个索引的查询例子'], ['20:40', '对着执行计划看了一遍']] },
  { offset: 31, blank: '没时间' },
  { offset: 30, score: 4, entries: [['21:00', '画出 JVM 内存区域的图']] },
  { offset: 29, score: 3, entries: [['20:10', '看懂垃圾回收的几种算法'], ['20:50', '记了可达性分析的步骤']] },
  { offset: 28, score: 4, entries: [['19:30', '讲了线程池参数怎么配'], ['20:10', '写完垃圾回收那一节']] },

  // ===== W5 · D-27..D-21 开始画 TDS（5 / 0 / 2，8 条）=====
  { offset: 27 },
  { offset: 26, score: 3, entries: [['20:30', '把 Java 后端实习拆成六个来源'], ['21:10', '给并发挂上三个待办']] },
  { offset: 25, score: 4, entries: [['19:40', '看完了 MySQL 索引那章']] },
  { offset: 24 },
  { offset: 23, score: 4, entries: [['20:00', '给 Redis 画了三个分支'], ['20:40', '给算法挂上链表和二叉树']] },
  { offset: 22, score: 3, entries: [['21:20', '把图里的节点过了一遍']] },
  { offset: 21, score: 5, entries: [['19:30', '把六个来源都挂上了待办'], ['20:10', '给索引点了已掌握']] },

  // ===== W6 · D-20..D-14 回落（3 / 2 / 2，4 条；四类归因各出现一次）=====
  { offset: 20 },
  { offset: 19, score: 2, cause: '难度卡住', entries: [['21:40', '链表反转又写错了指针'], ['22:10', '看了半天也没找出原因']] },
  { offset: 18, score: 1, cause: '状态不佳', blank: '太累' },
  { offset: 17, score: 1, cause: '方向偏了', entries: [['21:50', '翻了三章 Redis 又放下了']] },
  { offset: 16 },
  { offset: 15, blank: '忘了' },
  { offset: 14, score: 2, cause: '在探索', entries: [['20:20', '不知道该先看哪一科']] },

  // ===== W7 · D-13..D-7 回升（6 / 1 / 0，11 条）=====
  { offset: 13, score: 4, entries: [['19:50', '把线程池参数讲了一遍'], ['20:30', '查了线程池源码的注释']] },
  { offset: 12, score: 3, entries: [['20:10', '整理了 JUC 的并发容器']] },
  { offset: 11, score: 5, entries: [['19:40', '写完索引的复盘'], ['20:20', '给事务隔离标了重点']] },
  { offset: 10, score: 4, entries: [['20:00', '跑通层序遍历的模板题'], ['20:40', '写了二叉树的层序输出']] },
  { offset: 9, blank: '不想学' },
  { offset: 8, score: 3, entries: [['21:00', '背完 Redis 的数据类型'], ['21:40', '看了 RDB 和 AOF 的区别']] },
  { offset: 7, score: 4, entries: [['19:30', '给内存区域点了已掌握'], ['20:10', '又读了一遍 IO 的字节流']] },

  // ===== W8 · D-6..D0 收口（6 / 1 / 0，11 条）—— 以下逐日内容是 TODAY 建议的实测基准，勿动 =====
  { offset: 6, score: 3, entries: [['20:30', '背完 MVCC 的版本链'], ['21:10', '整理间隙锁的加锁范围']] },
  { offset: 5, score: 4, entries: [['19:40', '跑通一道链表反转题']] },
  { offset: 4, score: 2, cause: '状态不佳', blank: '太累' },
  {
    offset: 3, score: 2, cause: '难度卡住',
    entries: [['22:30', '线程池的参数又配错了'], ['22:50', '翻了一遍线程池源码']],
    advices: [
      {
        id: 'sample-a-expired', state: 'expired', remindOffset: 2,
        text: '把索引的最左前缀讲成三句话', action: '讲三句最左前缀',
        duration: '15 分钟', success: '讲完三句话',
        reason: '同一个卡点在近几天出现过', basisOffsets: [3], anchor: 'point', kind: 'method'
      }
    ]
  },
  {
    offset: 2, score: 3,
    entries: [['09:10', '背完 JVM 内存区域']],
    advices: [
      {
        id: 'sample-a-done', state: 'done', remindOffset: 1, doneEntryId: 'sample-e-done',
        text: '回到「MVCC」，只做前 10 分钟那一步，结束写一行结论', action: '写三行 MVCC 笔记',
        duration: '10 分钟', success: '写完那一行结论',
        reason: '同一个卡点在近几天出现过', basisOffsets: [2], anchor: 'point', kind: 'method'
      }
    ]
  },
  {
    offset: 1, score: 3,
    entries: [
      ['20:30', '重看线程池参数那节课'],
      ['21:10', '写三行 MVCC 笔记', 'sample-e-done', 'sample-a-done'],
      ['22:40', '线程池参数总是配错']
    ],
    advices: [
      {
        id: 'sample-a-remind', state: 'accepted', remindOffset: 0,
        text: '回到「线程池参数」，只做前 10 分钟那一步，结束写一行结论', action: '默写线程池的七个参数',
        duration: '10 分钟', success: '写完那一行结论',
        reason: '同一个卡点在过去 7 天出现过 3 次', basisOffsets: [3, 1], anchor: 'point', kind: 'method'
      },
      {
        id: 'sample-a-skip', state: 'skipped', skipReason: '太难',
        text: '把线程池的拒绝策略讲成三句话', action: '讲三句拒绝策略',
        duration: '15 分钟', success: '讲完三句话',
        reason: '同一个卡点又出现了，讲一遍试试', basisOffsets: [1], anchor: 'point', kind: 'method'
      }
    ]
  },
  {
    offset: 0, score: 4, sealed: false,
    entries: [['10:20', '对照源码梳理线程池参数'], ['15:40', '整理拒绝策略的四种场景']]
  }
]

/** 注入日前第 1–5 个自然周（由近到远）的「这周还想继续吗」答案：想 / 不想 / 一般 / 一般 / 一般；本周留空 */
export const DEMO_WEEKLY_WILLS: number[] = [3, 1, 2, 2, 2]