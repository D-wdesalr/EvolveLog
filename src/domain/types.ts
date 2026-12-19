// 领域类型：与 STORE.emptyDB / emptyDay 的结构一一对应
export interface Entry {
  id: string
  text: string
  at?: string
  createdAt?: string
  source?: string
  adviceId?: string
}

export interface Advice {
  id: string
  kind: string
  text: string
  action: string
  duration: string
  success: string
  reason: string
  basis: string[]
  anchor?: string
  /** 「tds-maybe」建议被接受时，要自动记为已掌握的 D 节点 id */
  tdsMarkNode?: string
  state: string
  remindDate: string
  skipReason?: string
  doneEntryId?: string
  /** @deprecated 仅用于模型建议的过期标记，当前无读取方；保留以兼容历史数据，去留留待 M3 之后决策 */
  expireAt?: string
  createdAt?: string
}

export interface Day {
  date: string
  entries: Entry[]
  score: number | null
  cause: string
  blank: string
  advices: Advice[]
  sealed: boolean
}

export interface Weekly {
  will: number | null
}

export interface Settings {
  theme: string
  onboarded: boolean
  sampleInjected: boolean
  sampleDays: string[]
  /** 演示数据写入过的 weeklies 键，清除演示数据时按它删 */
  sampleWeeks: string[]
  dismissed: string[]
  /** 自己接模型：key（沿用旧字段名，导出时清空） */
  modelKey: string
  /** 自己接模型：模型名称 */
  modelName: string
  /** 自己接模型：接口地址；空串 = 默认火山方舟 */
  modelEndpoint: string
  /** 模型增强开关：关闭后不发任何请求，只用本地规则 */
  modelEnhance: boolean
}

/** TDS 图用户自建节点 */
export type GraphRole = 'S' | 'D' | 'L'
/** D 节点标记状态 */
export type GraphMark = '' | 'key' | 'unmastered' | 'mastered'

export interface GraphNode {
  id: string
  parentId: string
  text: string
  role: GraphRole
  mark: GraphMark
  collapsed: boolean
  createdAt?: string
}

/** 10.5 TDS 推进建议的参照信号（只读派生） */
export interface TdsSignals {
  maybe: { node: GraphNode; next: GraphNode | null; parent: GraphNode | null; nextLs: GraphNode[]; term: string } | null
  next: { from: GraphNode; to: GraphNode; parent: GraphNode | null; toLs: GraphNode[] } | null
  unmastered: { node: GraphNode; ls: GraphNode[] } | null
  key: { node: GraphNode; ls: GraphNode[] } | null
  climb: { done: GraphNode; area: GraphNode; target: GraphNode } | null
}

/** ENGINE.signals 的输出：只读派生信号，喂给规则卡 */
export interface Signal {
  key: string
  score: number | null
  cause: string
  point: string
  pointCount: number
  pointDates: string[]
  lowDays: number
  lateCount: number
  late: boolean
  inputOnly: boolean
  recentDates: string[]
  recentAdviceTexts: string[]
  tds?: TdsSignals
}

/** 规则卡定义：字段可以是常量或按信号求值 */
export interface CardDef {
  anchor: string
  kind: string
  priority?: number
  usePoint?: boolean
  nodeId?: (sig: Signal) => string
  when?: (sig: Signal) => boolean
  text: (sig: Signal) => string
  action: (sig: Signal) => string
  duration: string
  success: string
  reason: (sig: Signal) => string
  basis?: (sig: Signal) => string[]
}

export interface DB {
  version: number
  days: Record<string, Day>
  weeklies: Record<string, Weekly>
  settings: Settings
  graph: { nodes: GraphNode[] }
  meta: { nextEntryId: number; nextGraphId: number }
}
