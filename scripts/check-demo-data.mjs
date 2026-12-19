// 演示数据校验：npm run check:demo
// 用 esbuild 把 src/demo 与 engine / derive / db 打成临时 ESM，在 Node 里对固定日期（2026-12-19 周六）
// 实跑断言，锁定「Java 后端冲刺 · 8 周」这套数据的今日建议、信号、周评、日志流与 TDS 结构。
// 任何一项红了都说明演示数据或引擎行为漂了：先看是哪一项，再决定改数据还是改期望。
import { build } from 'esbuild'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TODAY = '2026-12-19'

const entry = `
export { UTIL } from '@/domain/util'
export { STORE } from '@/storage/db'
export { ENGINE } from '@/advice/engine'
export { DERIVE, GRAPH } from '@/advice/derive'
export { buildDemoDB, hasUserData } from '@/demo/build'
export { DEMO_DAYS, DEMO_GRAPH, DEMO_WEEKLY_WILLS } from '@/demo/dataset'
`

async function loadModules() {
  const result = await build({
    stdin: { contents: entry, resolveDir: root, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    alias: { '@': resolve(root, 'src') },
    define: {
      'import.meta.env.VITE_LLM_PROXY_URL': '""',
      'import.meta.env.VITE_LLM_PROXY_TOKEN': '""'
    }
  })
  const dir = mkdtempSync(join(tmpdir(), 'evolve-log-check-demo-'))
  const file = join(dir, 'bundle.mjs')
  writeFileSync(file, result.outputFiles[0].text, 'utf8')
  try {
    return await import(pathToFileURL(file).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const mod = await loadModules()
const { UTIL, STORE, ENGINE, DERIVE, GRAPH, buildDemoDB, hasUserData, DEMO_DAYS } = mod

let failed = 0
let passed = 0
function check(cond, message) {
  if (cond) {
    passed += 1
    console.log('  ✓ ' + message)
  } else {
    failed += 1
    console.error('  ✗ ' + message)
  }
}
function eq(actual, expected, message) {
  check(JSON.stringify(actual) === JSON.stringify(expected), message + (JSON.stringify(actual) === JSON.stringify(expected) ? '' : '（实际 ' + JSON.stringify(actual) + '）'))
}
function section(title) {
  console.log('\n' + title)
}

const D = (n) => UTIL.dayKey(UTIL.addDays(UTIL.parseDayKey(TODAY), -n))
const db = buildDemoDB(TODAY)
const dayKeys = Object.keys(db.days).sort()
const allEntries = dayKeys.flatMap((k) => db.days[k].entries)
const allAdvices = dayKeys.flatMap((k) => db.days[k].advices)

section('01 确定性')
check(JSON.stringify(buildDemoDB(TODAY)) === JSON.stringify(db), '同一 todayKey 两次构建逐字节一致')

section('02 契约与清洗（无截断 / 无降级 / 幂等）')
const seedEntries = DEMO_DAYS.reduce((n, d) => n + (d.entries ? d.entries.length : 0), 0)
const seedAdvices = DEMO_DAYS.reduce((n, d) => n + (d.advices ? d.advices.length : 0), 0)
const seedDays = DEMO_DAYS.filter((d) => (d.entries && d.entries.length) || d.blank || typeof d.score === 'number').length
eq(dayKeys.length, seedDays, '入库天数与种子一致（' + seedDays + '）')
eq(allEntries.length, seedEntries, '入库条目数与种子一致（' + seedEntries + ' 条，无被截断丢弃）')
eq(allAdvices.length, seedAdvices, '入库建议数与种子一致（' + seedAdvices + ' 条）')
check(allEntries.every((e) => e.text && UTIL.charCount(e.text) <= 20), '每条记录正文 ≤ 20 字')
check(allEntries.every((e) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(e.at || '') && parseInt(String(e.at).split(':')[0], 10) < 23), '记录时间合法且不晚于 22 点段')
check(dayKeys.every((k) => db.days[k].entries.length <= 3), '单日记录 ≤ 3 条')
check(allAdvices.every((a) => UTIL.charCount(a.text) <= 40), '建议 text ≤ 40 字')
check(allAdvices.every((a) => UTIL.charCount(a.action) <= 20 && a.action), '建议 action ≤ 20 字')
check(allAdvices.every((a) => !/[?？]/.test(a.text) && !/[?？]/.test(a.action)), '建议文案不含问号')
check(allAdvices.every((a) => !['加油', '坚持', '自律', '懒', '天赋', '你应该', '建议你', '不妨', '相信你', '一定能'].some((w) => a.text.includes(w))), '建议文案不含禁用词')
check(db.graph.nodes.every((n) => n.text && UTIL.charCount(n.text) <= 40), 'TDS 节点文本 ≤ 40 字')
const roundtrip = STORE.sanitize(JSON.parse(JSON.stringify(db)))
check(JSON.stringify(roundtrip) === JSON.stringify(db), 'sanitize 幂等：sanitize(clean) 与原 DB 逐字节一致')
check(hasUserData(db) === false, '新构建的演示库 hasUserData 为 false')

section('03 ID 契约')
check(allEntries.every((e) => e.id.indexOf('sample-e') === 0), '记录 id 均以 sample-e 开头')
check(new Set(allEntries.map((e) => e.id)).size === allEntries.length, '记录 id 唯一')
check(allAdvices.every((a) => a.id.indexOf('sample-a-') === 0), '建议 id 均以 sample-a- 开头')
check(new Set(allAdvices.map((a) => a.id)).size === allAdvices.length, '建议 id 唯一')
check(db.graph.nodes.every((n) => n.id.indexOf('sample-gn-') === 0), '节点 id 均以 sample-gn- 开头')
check(new Set(db.graph.nodes.map((n) => n.id)).size === db.graph.nodes.length, '节点 id 唯一')
const doneAdvice = allAdvices.find((a) => a.id === 'sample-a-done')
const doneEntry = allEntries.find((e) => e.id === 'sample-e-done')
check(!!doneAdvice && !!doneEntry && doneAdvice.doneEntryId === 'sample-e-done', 'sample-a-done.doneEntryId 指向 sample-e-done')
check(!!doneEntry && doneEntry.adviceId === 'sample-a-done' && doneEntry.source === 'advice' && doneEntry.text === doneAdvice.action, '来自建议的记录：source=advice、adviceId 对齐、正文 === 对应建议 action')
const adviceEntries = allEntries.filter((e) => e.source === 'advice')
eq(adviceEntries.length, 1, '「来自建议」的记录恰好 1 条')
check(adviceEntries.every((e) => { const a = allAdvices.find((x) => x.id === e.adviceId); return !!a && a.action === e.text }), '所有来源为 advice 的记录都能找到对应建议且正文一致')

section('04 日期锚定与今日态')
check(dayKeys.every((k) => k <= TODAY), '没有今天之后的日期')
const today = db.days[TODAY]
check(!!today && today.sealed === false && today.advices.length === 0 && today.entries.length === 2 && today.score === 4, '今天：未封存 / 无建议 / 2 条记录 / 4 分')
const reminders = DERIVE.reminderList(db, TODAY)
check(reminders.length === 1 && reminders[0].advice.id === 'sample-a-remind' && reminders[0].advice.remindDate === TODAY && reminders[0].advice.action === '默写线程池的七个参数', '今日提醒卡唯一来源：sample-a-remind（默写线程池的七个参数）')
const states = Object.fromEntries(allAdvices.map((a) => [a.id, a.state]))
eq(states, { 'sample-a-expired': 'expired', 'sample-a-done': 'done', 'sample-a-remind': 'accepted', 'sample-a-skip': 'skipped' }, '静态建议状态：expired / done / accepted / skipped 齐全且未被 sanitize 改写')
check(allAdvices.every((a) => a.state !== 'offered'), '没有任何 offered 建议（历史日都是终态）')

section('05 首次打开无副作用（sweep）')
const sweepCopy = JSON.parse(JSON.stringify(db))
const swept = STORE.sweep(sweepCopy, TODAY)
check(swept.changed === false && swept.futureDays === 0, 'sweep(today).changed === false 且无未来日期')
check(JSON.stringify(sweepCopy) === JSON.stringify(db), 'sweep 前后 DB 逐字节一致')

section('06 今日信号（ENGINE.signals）')
const sig = ENGINE.signals(db, TODAY)
const tds = sig.tds
check(!!tds.maybe && tds.maybe.node.id === 'sample-gn-9' && !!tds.maybe.next && tds.maybe.next.id === 'sample-gn-12' && tds.maybe.parent && tds.maybe.parent.id === 'sample-gn-7' && tds.maybe.term === '线程池', 'maybe：线程池（sample-gn-9）→ 下一格 JUC 工具类（sample-gn-12），父节点 并发')
eq(tds.maybe.nextLs.map((n) => n.text), ['并发容器', '阻塞队列'], 'maybe.nextLs = 并发容器、阻塞队列')
check(!!tds.next && tds.next.from.id === 'sample-gn-3' && tds.next.to.id === 'sample-gn-4' && tds.next.parent && tds.next.parent.id === 'sample-gn-2', 'next：集合（sample-gn-3）已掌握 → 下一格 IO 与 NIO（sample-gn-4），父节点 Java 基础')
eq(tds.next.toLs.map((n) => n.text), ['字节流', 'NIO 通道'], 'next.toLs = 字节流、NIO 通道')
check(!!tds.unmastered && tds.unmastered.node.id === 'sample-gn-32' && tds.unmastered.ls.map((n) => n.text).join('、') === '反转、环检测', 'unmastered：链表（sample-gn-32），细项 反转、环检测')
check(!!tds.key && tds.key.node.id === 'sample-gn-17' && tds.key.ls.map((n) => n.text).join('、') === 'G1 收集器、可达性分析', 'key：垃圾回收（sample-gn-17），细项 G1 收集器、可达性分析')
check(tds.climb === null, 'climb：无命中（没有「D 全部已掌握」的来源）')
check(sig.point === '' && sig.pointCount === 0, "point 为空（今日末条的结尾不与近 6 天重复）")
check(sig.lowDays === 2 && sig.late === false && sig.inputOnly === false, 'lowDays=2、late=false、inputOnly=false')
eq(sig.recentDates, [D(2), D(1), D(0)], 'recentDates = D-2、D-1、D0')
eq(sig.recentAdviceTexts.length, 4, 'recentAdviceTexts 收录近 7 天 4 条建议文案')

section('07 今日建议（ENGINE.build 实测原文）')
const cards = ENGINE.build(db, TODAY)
check(cards.length === 2, 'ENGINE.build 返回恰好 2 条')
const c1 = cards[0] || {}
const c2 = cards[1] || {}
eq([c1.anchor, c2.anchor], ['tds-maybe', 'tds-next'], '顺序：tds-maybe → tds-next')
check(c1.text === '「线程池」可能学完了，去学下一格「JUC 工具类」', '卡 1 text 锁定：' + c1.text)
check(c1.action === '学「JUC 工具类」' && c1.kind === 'content' && c1.duration === '25 分钟' && c1.success === '能合上书讲清这一格', '卡 1 action / kind / duration / success 对齐')
check(c1.reason === '今天写到了「线程池」，系统判断这一格可能学完了；同属「并发」的下一格是「JUC 工具类」，它下面有细项：并发容器、阻塞队列', '卡 1 reason 对齐')
check(c1.tdsMarkNode === 'sample-gn-9', '卡 1 tdsMarkNode = sample-gn-9（接受后把「线程池」记为已掌握）')
eq(c1.basis, [TODAY], '卡 1 basis = [今天]')
check(c2.text === '下一格学「IO 与 NIO」，先点名细项「字节流」', '卡 2 text 锁定：' + c2.text)
check(c2.action === '学「IO 与 NIO」' && c2.kind === 'content' && c2.duration === '25 分钟' && c2.success === '学完并写一行记录', '卡 2 action / kind / duration / success 对齐')
check(c2.reason === '「集合」已掌握，同属「Java 基础」的下一格是「IO 与 NIO」，它下面有细项：字节流、NIO 通道', '卡 2 reason 对齐')
eq(c2.basis, [TODAY], '卡 2 basis = [今天]')
eq([c1.id, c2.id], ['a-20261219-1', 'a-20261219-2'], 'id 由引擎生成：a-20261219-1 / a-20261219-2')
check(tds.maybe && tds.next && tds.maybe.parent.id !== tds.next.parent.id, '两张卡引用不同来源分支（并发 vs Java 基础）')

section('08 交互后仍稳定')
{
  const copy = JSON.parse(JSON.stringify(db))
  const rem = DERIVE.reminderList(copy, TODAY)[0]
  rem.advice.state = 'done'
  rem.advice.doneEntryId = 'e1'
  copy.days[TODAY].entries.push({ id: 'e1', text: rem.advice.action, at: '21:30', source: 'advice', adviceId: rem.advice.id })
  const again = ENGINE.build(copy, TODAY)
  check(again.length === 2 && again[0].text === c1.text && again[1].text === c2.text, '模拟提醒卡点「已完成」后，今日建议仍是同一对')
}
{
  const copy = JSON.parse(JSON.stringify(db))
  copy.days[TODAY].entries.push({ id: 'e2', text: '把线程池那节例题又做了一遍', at: '21:00', source: 'manual', adviceId: '' })
  const again = ENGINE.build(copy, TODAY)
  check(again.length === 2 && again[0].text === c1.text && again[1].text === c2.text, '自加一条含「线程池」的记录后，今日建议仍是同一对')
}
{
  const copy = JSON.parse(JSON.stringify(db))
  copy.graph.nodes = []
  const again = ENGINE.build(copy, TODAY)
  check(again.length === 2 && again[0].anchor === 'push' && again[1].anchor === 'fallback', '对照：清空 TDS 树后回落到日志规则（push + fallback），说明默认两张卡确由 TDS 信号占据名额')
}

section('09 周评（weeklies）与周回顾')
const weekKeys = Object.keys(db.weeklies).sort()
check(weekKeys.length === 5 && weekKeys.every((k) => /^\d{4}-W\d{2}$/.test(k)), 'weeklies 共 5 个合法周键')
const curWeek = UTIL.isoWeek(UTIL.parseDayKey(TODAY))
check(!(curWeek in db.weeklies), '本周（' + curWeek + '）的意愿留空，交给体验者点')
eq(db.settings.sampleWeeks.slice().sort(), weekKeys, 'settings.sampleWeeks 与 weeklies 键一一对应')
const stats0 = DERIVE.weeklyStats(db, TODAY, 0)
check(stats0.weekKey === curWeek && stats0.dayCount === 6 && stats0.scoredCount === 6 && stats0.avgText === '3.0' && stats0.will === 0, '本周：6 天有记录 / 6 天有分 / 日均 3.0 / will=0')
eq(stats0.distribution, [0, 2, 2, 2, 0], '本周分数分布：2 分×2、3 分×2、4 分×2')
const wills = []
for (let k = 1; k <= 5; k += 1) wills.push(DERIVE.weeklyStats(db, TODAY, -k).will)
eq(wills, [3, 1, 2, 2, 2], '前 5 周 will（由近到远）= 想 / 不想 / 一般 / 一般 / 一般')
check(DERIVE.weeklyStats(db, TODAY, -6).will === 0, '第 6 周起意愿未填')
const range = DERIVE.weeklyOffsetRange(db, TODAY)
check(range.min === -7 && range.max === 0, '周回顾可翻范围 = [-7, 0]')
const emptyWeeks = []
for (let off = range.min; off <= 0; off += 1) {
  if (DERIVE.weeklyStats(db, TODAY, off).dayCount < 1) emptyWeeks.push(off)
}
eq(emptyWeeks, [], '[-7, 0] 内每个可达周都至少有 1 天已登记（不会翻出空白周）')

section('10 日志流与事实卡')
const allDays = DERIVE.streamDays(db, TODAY, 'all')
const blankDays = DERIVE.streamDays(db, TODAY, 'blank')
const lowDays = DERIVE.streamDays(db, TODAY, 'low')
eq([allDays.length, blankDays.length, lowDays.length], [48, 10, 12], '日志流：全部 48 天 / 空白 10 天 / 低分 12 天')
eq(allEntries.length, 62, '记录总数 62 条')
const factBlank = allDays.filter((k) => db.days[k].blank).length
eq(factBlank, blankDays.length, '事实卡「空白」计数（blank 非空）与空白筛选数一致')
check(blankDays.every((k) => db.days[k].blank && db.days[k].entries.length === 0), '空白日全部带原因且无记录')
const blankReasons = {}
const causes = new Set()
const scores = new Set()
allDays.forEach((k) => {
  const d = db.days[k]
  if (d.blank) blankReasons[d.blank] = (blankReasons[d.blank] || 0) + 1
  if (d.cause) causes.add(d.cause)
  if (d.score !== null) scores.add(d.score)
})
const blankExpect = { 太累: 4, 没时间: 2, 忘了: 2, 不想学: 2 }
check(Object.keys(blankExpect).every((k) => blankReasons[k] === blankExpect[k]) && Object.keys(blankReasons).length === 4, '空白原因分布：太累×4、没时间×2、忘了×2、不想学×2')
const expectedCauses = ['难度卡住', '状态不佳', '方向偏了', '在探索']
check(expectedCauses.every((c) => causes.has(c)) && causes.size === expectedCauses.length, '四类归因（难度卡住 / 状态不佳 / 方向偏了 / 在探索）各出现至少一次')
eq([...scores].sort(), [1, 2, 3, 4, 5], '1–5 分档位齐全')
const lowWithCause = allDays.filter((k) => db.days[k].score !== null && db.days[k].score <= 2).every((k) => !!db.days[k].cause)
check(lowWithCause, '每个低分日（≤2）都带归因')

section('11 TDS 来源树')
const nodes = db.graph.nodes
const countRole = (role) => nodes.filter((n) => n.role === role).length
const countMark = (mark) => nodes.filter((n) => n.mark === mark).length
eq(nodes.length, 36, '节点总数 36')
eq([countRole('S'), countRole('D'), countRole('L')], [7, 14, 15], '角色计数：S 7 / D 14 / L 15')
eq([countMark('mastered'), countMark('key'), countMark('unmastered')], [6, 2, 1], '标记计数：已掌握 6 / 重点 2 / 未掌握 1')
const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
const lNodes = nodes.filter((n) => n.role === 'L')
check(lNodes.every((n) => byId[n.parentId] && byId[n.parentId].role === 'D'), '每个 L 的父节点都是 D')
check(lNodes.every((n) => !nodes.some((c) => c.parentId === n.id)), 'L 下面没有子节点')
check(nodes.every((n) => !n.parentId || !!byId[n.parentId]), 'parentId 全部存在')
eq(GRAPH.roots(nodes).length, 1, '根节点只有 1 个')
check(nodes.filter((n) => n.role !== 'D').every((n) => n.mark === ''), '非 D 节点没有标记')
const collapsed = nodes.filter((n) => n.collapsed)
check(collapsed.length === 1 && collapsed[0].id === 'sample-gn-27' && GRAPH.hiddenCount(nodes, collapsed[0].id) === 3, '折叠节点唯一：Redis（sample-gn-27），隐藏 3 格')
check(nodes.filter((n) => n.role !== 'S' || n.parentId).every((n) => UTIL.charCount(n.text) <= 8) && nodes.every((n) => UTIL.charCount(n.text) <= 8 || n.id === 'sample-gn-1'), '除根节点外全部节点文本 ≤ 8 字（建议文案不会出现省略号）')

section('12 体积')
const bytes = STORE.byteLength(JSON.stringify(db))
check(bytes <= 40 * 1024, '演示数据 JSON 体积 ' + bytes + ' 字节 ≤ 40KB')

section('13 多锚点抽查（隔天重载 / 跨年周键）')
for (const anchor of ['2026-12-20', '2027-01-01', '2027-01-05']) {
  const copy = buildDemoDB(anchor)
  const keys = Object.keys(copy.days).sort()
  const weeks = Object.keys(copy.weeklies).sort()
  const rem = DERIVE.reminderList(copy, anchor)
  check(keys.length === 48 && keys[keys.length - 1] === anchor && copy.days[anchor].sealed === false && copy.days[anchor].entries.length === 2, '锚点 ' + anchor + '：48 天、不越界、当天未封存 2 条')
  check(weeks.length === 5 && new Set(weeks).size === 5 && weeks.every((k) => /^\d{4}-W\d{2}$/.test(k)) && !(UTIL.isoWeek(UTIL.parseDayKey(anchor)) in copy.weeklies), '锚点 ' + anchor + '：5 个唯一周键且不含当周')
  check(rem.length === 1 && rem[0].advice.id === 'sample-a-remind', '锚点 ' + anchor + '：当天仍有 1 条提醒（sample-a-remind）')
  check(JSON.stringify(buildDemoDB(anchor)) === JSON.stringify(copy), '锚点 ' + anchor + '：构建确定')
}

console.log('\n' + (failed ? '✗ 失败 ' + failed + ' 项 / 通过 ' + passed + ' 项' : '✓ 全部通过：' + passed + ' 项'))
process.exit(failed ? 1 : 0)