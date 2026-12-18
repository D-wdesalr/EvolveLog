// 领域类型：与 STORE.emptyDB / emptyDay 的结构一一对应
export interface Entry {
  id: string
  text: string
  at?: string
  createdAt?: string
  main?: boolean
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
  dismissed: string[]
  modelKey: string
}

export interface GraphEdge {
  id?: string
  from: string
  to: string
  kind?: string
  locked?: boolean
  createdAt?: string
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
}

/** 规则卡定义：字段可以是常量或按信号求值 */
export interface CardDef {
  anchor: string
  kind: string
  priority?: number
  usePoint?: boolean
  when?: (sig: Signal) => boolean
  text: (sig: Signal) => string
  action: (sig: Signal) => string
  duration: string
  success: string
  reason: (sig: Signal) => string
  basis?: (sig: Signal) => string[]
}

/** TD 图节点：只能由 db 派生，没有外部构造函数 */
export interface GraphNode {
  id: string
  origin: string
  text: string
  sub: string
  solid: boolean
  dayKey: string
  entryId: string
  adviceId: string
  state: string
  main: boolean
}

/** TD 图里画出的线（含自动派生与手工锁定两种） */
export interface GraphEdgeView {
  from: string
  to: string
  kind: string
  locked: boolean
}

/** GRAPH.view 只读的两个会话状态字段 */
export interface GraphCenterState {
  center: string
  centerTrail: string[]
}

export interface GraphView {
  center: GraphNode | null
  nodes: GraphNode[]
  edges: GraphEdgeView[]
  band: GraphNode[]
  left: GraphNode[]
  right: GraphNode[]
  adviceSlots: GraphNode[]
  hints: { leftEmpty: boolean; rightStuck: boolean; sourceEnd: boolean; both: boolean }
  nodeById: Record<string, GraphNode>
  rightEndId: string
  centerReset: boolean
  trail: string[]
}

export interface DB {
  version: number
  days: Record<string, Day>
  weeklies: Record<string, Weekly>
  settings: Settings
  graph: { edges: GraphEdge[] }
  meta: { nextEntryId: number }
}
