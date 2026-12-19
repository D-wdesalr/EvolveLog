// DEMO BUILD · 把静态种子按注入日锚定成一份可直接入库的 DB（纯函数，出口过 STORE.sanitize）
// 同一 todayKey 输出逐字节一致：不读 Date.now()、不用随机数。
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { DEMO_DAYS, DEMO_GRAPH, DEMO_WEEKLY_WILLS } from '@/demo/dataset'
import type { DemoAdviceSeed } from '@/demo/dataset'
import type { Advice, DB, Day, GraphMark, GraphNode, GraphRole } from '@/domain/types'

function buildAdvice(seed: DemoAdviceSeed, dayKey: string, keyAt: (offset: number) => string): Advice {
  const remindDate = typeof seed.remindOffset === 'number' ? keyAt(seed.remindOffset) : ''
  const expireKey = seed.state === 'accepted' && remindDate ? remindDate : dayKey
  return {
    id: seed.id,
    text: seed.text,
    action: seed.action,
    kind: seed.kind || 'method',
    duration: seed.duration || '15 分钟',
    success: seed.success || '写完一行',
    reason: seed.reason || '',
    basis: (seed.basisOffsets || []).map(keyAt),
    anchor: seed.anchor || 'point',
    tdsMarkNode: '',
    state: seed.state,
    remindDate: remindDate,
    expireAt: UTIL.endOfDayISO(expireKey),
    skipReason: seed.skipReason || '',
    doneEntryId: seed.doneEntryId || '',
    createdAt: UTIL.endOfDayISO(dayKey)
  }
}

/** 以 todayKey 为 D0（演示里的「今天」）构建整套演示数据；onboarded / sampleInjected 置 true。 */
export function buildDemoDB(todayKey: string): DB {
  const base = UTIL.parseDayKey(todayKey)
  const keyAt = (offset: number): string => UTIL.dayKey(UTIL.addDays(base, -offset))
  const db = STORE.emptyDB()

  let entrySeq = 1
  DEMO_DAYS.forEach(function (seed) {
    // 既没记录、也没分数 / 空白 / 建议 / 封存的种子日 = 真实产品里「那天没打开」，不建 day 记录
    const untouched = !(seed.entries || []).length && !seed.blank && typeof seed.score !== 'number' && !(seed.advices || []).length && seed.sealed === undefined
    if (untouched) return
    const key = keyAt(seed.offset)
    const day: Day = STORE.emptyDay(key)
    day.score = typeof seed.score === 'number' ? seed.score : null
    day.cause = seed.cause || ''
    day.blank = seed.blank || ''
    day.sealed = seed.sealed === undefined ? seed.offset > 0 : seed.sealed
    ;(seed.entries || []).forEach(function (item) {
      if (item.length === 4) {
        day.entries.push({ id: item[2], text: item[1], at: item[0], source: 'advice', adviceId: item[3] })
      } else {
        day.entries.push({ id: 'sample-e' + entrySeq, text: item[1], at: item[0], source: 'manual', adviceId: '' })
        entrySeq += 1
      }
    })
    day.advices = (seed.advices || []).map(function (advice) { return buildAdvice(advice, key, keyAt) })
    db.days[key] = day
  })

  const nodes: GraphNode[] = DEMO_GRAPH.map(function (seed, index): GraphNode {
    const role: GraphRole = seed[1]
    const mark: GraphMark = role === 'D' ? (seed[3] || '') : ''
    return {
      id: 'sample-gn-' + (index + 1),
      parentId: seed[0] > 0 ? 'sample-gn-' + seed[0] : '',
      text: seed[2],
      role: role,
      mark: mark,
      collapsed: seed[4] === true,
      createdAt: ''
    }
  })
  db.graph.nodes = nodes

  const weekBase = UTIL.startOfWeek(base)
  const weekKeys: string[] = []
  DEMO_WEEKLY_WILLS.forEach(function (will, index) {
    const key = UTIL.isoWeek(UTIL.addDays(weekBase, -7 * (index + 1)))
    if (db.weeklies[key]) return
    db.weeklies[key] = { will: will }
    weekKeys.push(key)
  })

  db.settings.onboarded = true
  db.settings.sampleInjected = true
  db.settings.sampleDays = Object.keys(db.days).sort()
  db.settings.sampleWeeks = weekKeys.slice().sort()
  db.meta.nextEntryId = 1
  db.meta.nextGraphId = 100
  return STORE.sanitize(db)
}

/** 库里是否存在用户自己的内容（演示之外）。只读纯函数：
 *  - 任一记录 id 不以 sample-e 开头；
 *  - 非演示日里有任何内容（记录 / 分数 / 空白 / 封存 / 建议）；
 *  - 任一 TDS 节点不以 sample-gn- 开头；
 *  - 任一 weeklies 的键不在 settings.sampleWeeks 里。 */
export function hasUserData(db: DB): boolean {
  const sampleDays: Record<string, boolean> = Object.create(null)
  ;(db.settings.sampleDays || []).forEach(function (key) { sampleDays[key] = true })
  const sampleWeeks: Record<string, boolean> = Object.create(null)
  ;(db.settings.sampleWeeks || []).forEach(function (key) { sampleWeeks[key] = true })

  const dayKeys = Object.keys(db.days)
  for (let i = 0; i < dayKeys.length; i += 1) {
    const key = dayKeys[i]
    const day = db.days[key]
    for (let j = 0; j < day.entries.length; j += 1) {
      if (day.entries[j].id.indexOf('sample-e') !== 0) return true
    }
    if (sampleDays[key]) continue // 演示日上的分数 / 空白 / 封存 / 建议都算演示内容
    if (day.entries.length || day.score !== null || day.blank || day.sealed || day.advices.length) return true
  }

  for (let i = 0; i < db.graph.nodes.length; i += 1) {
    if (db.graph.nodes[i].id.indexOf('sample-gn-') !== 0) return true
  }

  const weekKeys = Object.keys(db.weeklies)
  for (let i = 0; i < weekKeys.length; i += 1) {
    if (!sampleWeeks[weekKeys[i]]) return true
  }
  return false
}