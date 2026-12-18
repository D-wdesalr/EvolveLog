// ACTIONS · 唯一业务写入口，写盘统一回到 STORE
// 由 legacy/index.legacy.html 的 S5 段平移而来
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { STATE, pushNotice } from '@/stores/state'
import { ENGINE } from '@/advice/engine'
import { DERIVE, GRAPH } from '@/advice/derive'
import { RENDER } from '@/ui/render'
import type { GraphMark, GraphNode, GraphRole } from '@/domain/types'

// F3/R5 · 节流计时器、失败标志与回滚快照只活在内存里，不进 localStorage
var saveTimer: number | null = null;
var saveFailed = false;
var baseline: any = null;
var invalidate: () => void = function () {};
var unloadBound = false;

function snapshot(db: any) {
  return db ? JSON.parse(JSON.stringify(db)) : null;
}

// 整页重绘由 INIT 在启动时注入，避免 actions → init 反向依赖
function refresh() {
  if (invalidate) invalidate();
  else RENDER.renderNotices();
}

function bindUnloadGuard() {
  if (unloadBound) return;
  unloadBound = true;
  window.addEventListener('beforeunload', function (event) {
    // 防抖窗口内的改动先同步落盘，落不下去再交给阻断确认
    if (saveTimer !== null) ACTIONS.flush();
    if (!saveFailed) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

function markFailed() {
  saveFailed = true;
  pushNotice(CONFIG.SAVE_FAIL_NOTICE);
  bindUnloadGuard();
  refresh();
}


export const ACTIONS = {
    persist: function () {
      ACTIONS.cancelScheduled();
      return ACTIONS.commit();
    },
    // 真正写盘：成功后刷新回滚基线；失败回滚到最近一次成功落盘的状态
    commit: function () {
      if (STORE.save(STATE.db)) {
        saveFailed = false;
        baseline = snapshot(STATE.db);
        return true;
      }
      if (baseline) STATE.db = snapshot(baseline);
      markFailed();
      return false;
    },
    // F3 · 高频动作合并到防抖窗口；窗口内多次改动只写一次（全量写天然合并）
    scheduleSave: function () {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(function () {
        saveTimer = null;
        ACTIONS.commit();
      }, CONFIG.SAVE_DEBOUNCE_MS);
      return true;
    },
    cancelScheduled: function () {
      if (saveTimer === null) return;
      window.clearTimeout(saveTimer);
      saveTimer = null;
    },
    flush: function () {
      ACTIONS.cancelScheduled();
      return ACTIONS.commit();
    },
    // R5 · 高频写动作的统一包装：defer 走防抖，其余立刻写盘；写盘失败回滚并返回 fallback
    mutate: function (fn: () => any, options?: { defer?: boolean; fallback?: any }) {
      options = options || {};
      var result = fn();
      var saved = options.defer === true ? ACTIONS.scheduleSave() : ACTIONS.persist();
      if (!saved && Object.prototype.hasOwnProperty.call(options, 'fallback')) return options.fallback;
      return result;
    },
    resetBaseline: function () {
      baseline = snapshot(STATE.db);
      saveFailed = false;
    },
    setInvalidate: function (fn: () => void) {
      invalidate = typeof fn === 'function' ? fn : function () {};
    },
    // A4 · 惰性结算的写盘组合归 ACTIONS；INIT 只负责调用与提示
    // F2 · 未来日期按数据问题处理（sweep 跳过那几天），时钟回退只在同一会话内判定
    settle: function () {
      var todayKey = UTIL.today();
      if (STATE.ui.settledOn === todayKey) return { changed: false, clockBack: false, saved: true, futureDays: 0 };
      if (STATE.ui.settledOn && todayKey < STATE.ui.settledOn) {
        return { changed: false, clockBack: true, saved: true, futureDays: 0 };
      }
      var result = STORE.sweep(STATE.db, todayKey);
      STATE.ui.settledOn = todayKey;
      var saved = true;
      if (result.changed) saved = ACTIONS.persist();
      return { changed: result.changed, clockBack: false, saved: saved, futureDays: result.futureDays };
    },
    todayDay: function () {
      var key = UTIL.today();
      if (!STATE.db.days[key]) STATE.db.days[key] = STORE.emptyDay(key);
      return STATE.db.days[key];
    },
    freshEntryId: function () {
      var days = STATE.db.days;
      var next = Number.isSafeInteger(STATE.db.meta.nextEntryId) && STATE.db.meta.nextEntryId > 0
        ? STATE.db.meta.nextEntryId
        : 1;
      var taken = function (id) {
        return Object.keys(days).some(function (key) {
          return days[key].entries.some(function (entry) { return entry.id === id; });
        });
      };
      while (taken('e' + next)) next += 1;
      STATE.db.meta.nextEntryId = next + 1;
      return 'e' + next;
    },
    record: function (text, options) {
      options = options || {};
      var clean = UTIL.truncate(String(text == null ? '' : text).trim(), CONFIG.MAX_ENTRY);
      if (!clean) return null;
      return ACTIONS.mutate(function () {
        var day = ACTIONS.todayDay();
        var fromAdvice = options.source === 'advice';
        var entry = {
          id: ACTIONS.freshEntryId(),
          text: clean,
          at: UTIL.nowHM(),
          source: fromAdvice ? 'advice' : 'manual',
          adviceId: fromAdvice && typeof options.adviceId === 'string' ? options.adviceId : ''
        };
        day.entries.push(entry);
        if (day.entries.length) day.blank = '';
        return entry;
      }, { fallback: null });
    },
    deleteEntry: function (id) {
      if (typeof id !== 'string' || !id) return false;
      var keys = Object.keys(STATE.db.days);
      var target = null;
      for (var i = 0; i < keys.length; i += 1) {
        var day = STATE.db.days[keys[i]];
        if (day.entries.some(function (entry) { return entry.id === id; })) {
          target = day;
          break;
        }
      }
      if (!target) return false;
      return ACTIONS.mutate(function () {
        target.entries = target.entries.filter(function (entry) { return entry.id !== id; });
        return true;
      }, { fallback: false });
    },
    setScore: function (score) {
      if (!Number.isInteger(score) || score < 1 || score > 5) return;
      ACTIONS.mutate(function () {
        var day = ACTIONS.todayDay();
        day.score = score;
        if (score >= 3) day.cause = '';
        return true;
      }, { defer: true });
    },
    setCause: function (cause) {
      if (CONFIG.CAUSES.indexOf(cause) === -1) return;
      var day = ACTIONS.todayDay();
      if (day.score !== 1 && day.score !== 2) return;
      day.cause = cause;
      ACTIONS.persist();
    },
    setBlank: function (reason) {
      if (CONFIG.BLANK_REASONS.indexOf(reason) === -1) return;
      var day = ACTIONS.todayDay();
      if (day.entries.length > 0) return;
      day.blank = day.blank === reason ? '' : reason;
      ACTIONS.persist();
    },
    seal: function () {
      var key = UTIL.today();
      var day = STATE.db.days[key];
      if (!day) return { ok: false, reason: 'score' };
      if (day.score === null) return { ok: false, reason: 'score' };
      if (day.entries.length > 0 && day.score <= 2 && !day.cause) return { ok: false, reason: 'cause' };

      var advices = [];
      if (day.entries.length > 0) {
        try {
          advices = ENGINE.build(STATE.db, day.date);
        } catch (error) {
          advices = [];
        }
        if (!advices.length) advices = ENGINE.fallbackPair(day.date);
        advices.forEach(function (advice) { advice.createdAt = UTIL.nowISO(); });
      }

      day.sealed = true;
      ACTIONS.replaceOfferedAdvices(day, advices);
      if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
      return { ok: true, advices: day.advices, generated: advices.length, blank: !day.entries.length };
    },
    replaceOfferedAdvices: function (day, advices) {
      var kept = day.advices.filter(function (advice) { return advice.state !== 'offered'; });
      var used = Object.create(null);
      kept.forEach(function (advice) { used[advice.id] = true; });
      var datePart = String(day.date).replace(/-/g, '');
      var serial = 1;
      day.advices = kept.concat(advices.map(function (advice) {
        while (used['a-' + datePart + '-' + serial]) serial += 1;
        advice.id = 'a-' + datePart + '-' + serial;
        used[advice.id] = true;
        serial += 1;
        return advice;
      }));
    },
    accept: function (id) {
      var found = DERIVE.findAdvice(STATE.db, id);
      if (!found || found.advice.state !== 'offered') return { ok: false, reason: 'state' };
      if (DERIVE.acceptedCount(STATE.db.days[found.dayKey]) >= CONFIG.ACCEPT_LIMIT) return { ok: false, reason: 'limit' };
      return ACTIONS.mutate(function () {
        var remindDate = UTIL.nextDay(found.dayKey);
        found.advice.state = 'accepted';
        found.advice.remindDate = remindDate;
        found.advice.expireAt = UTIL.endOfDayISO(remindDate);
        found.advice.skipReason = '';
        /* 10.5 ·「可能学完了」的建议：用户接受才把对应 D 记为已掌握，不接受不改任何数据 */
        var marked = null;
        if (found.advice.anchor === 'tds-maybe' && found.advice.tdsMarkNode) {
          var tn = ACTIONS.graphFindNode(found.advice.tdsMarkNode);
          if (tn && tn.role === 'D' && tn.mark !== 'mastered') {
            tn.mark = 'mastered';
            marked = tn.text;
          }
        }
        return { ok: true, advice: found.advice, marked: marked };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    skip: function (id, reason) {
      if (CONFIG.SKIP_REASONS.indexOf(reason) === -1) return { ok: false, reason: 'reason' };
      var found = DERIVE.findAdvice(STATE.db, id);
      if (!found || found.advice.state !== 'offered') return { ok: false, reason: 'state' };
      return ACTIONS.mutate(function () {
        found.advice.state = 'skipped';
        found.advice.skipReason = reason;
        return { ok: true, advice: found.advice };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    dismiss: function (id) {
      if (!DERIVE.findAdvice(STATE.db, id)) return { ok: false, reason: 'missing' };
      if (STATE.db.settings.dismissed.indexOf(id) === -1) STATE.db.settings.dismissed.push(id);
      ACTIONS.persist();
      return { ok: true };
    },
    completeAdvice: function (id) {
      var found = DERIVE.findAdvice(STATE.db, id);
      if (!found || found.advice.state !== 'accepted') return null;
      if (found.advice.remindDate !== UTIL.today()) return null;
      var entry = ACTIONS.record(found.advice.action, { source: 'advice', adviceId: found.advice.id });
      if (!entry) return null;
      found.advice.state = 'done';
      found.advice.doneEntryId = entry.id;
      ACTIONS.persist();
      return entry;
    },
    // 第二参数只为「周回顾切到历史周」服务：不传仍写本周，旧调用零改动
    setWeeklyWill: function (will, weekKey?: string) {
      if (!Number.isInteger(will) || will < 1 || will > 3) return { ok: false, reason: 'value' };
      var current = UTIL.isoWeek(UTIL.parseDayKey(UTIL.today()));
      var key = typeof weekKey === 'string' && /^\d{4}-W\d{2}$/.test(weekKey) ? weekKey : current;
      if (key > current) return { ok: false, reason: 'week' };
      STATE.db.weeklies[key] = { will: will };
      ACTIONS.persist();
      return { ok: true, weekKey: key, will: will };
    },
    // ============ TDS 图节点操作 ============
    graphNewId: function () {
      var id = 'gn-' + STATE.db.meta.nextGraphId;
      STATE.db.meta.nextGraphId += 1;
      return id;
    },
    graphFindNode: function (id) {
      if (!id) return null;
      var nodes = STATE.db.graph.nodes;
      for (var i = 0; i < nodes.length; i += 1) {
        if (nodes[i].id === id) return nodes[i];
      }
      return null;
    },
    graphAddNode: function (parentId: string, role?: GraphRole, text?: string): { ok: boolean; reason?: string; node?: GraphNode } {
      var parent = parentId ? ACTIONS.graphFindNode(parentId) : null;
      if (parentId && !parent) return { ok: false, reason: 'parent' };
      if (parent && parent.role === 'L') return { ok: false, reason: 'parent-l' };
      var finalRole: GraphRole = (role === 'D' || role === 'L' || role === 'S') ? role : 'S';
      if (finalRole === 'L' && (!parent || parent.role !== 'D')) return { ok: false, reason: 'role-l' };
      var rawText = String(text == null ? '' : text).trim();
      var clean = UTIL.truncate(rawText || '新的一格', 40);
      var nodeId = ACTIONS.graphNewId();
      return ACTIONS.mutate(function () {
        var node: GraphNode = {
          id: nodeId,
          parentId: parentId || '',
          text: clean,
          role: finalRole,
          mark: '',
          collapsed: false,
          createdAt: UTIL.nowISO()
        };
        /* 新节点落在折叠的分支里时，把祖先一路展开，保证它看得见 */
        var cursor = node.parentId;
        while (cursor) {
          var ancestor = ACTIONS.graphFindNode(cursor);
          if (!ancestor) break;
          ancestor.collapsed = false;
          cursor = ancestor.parentId;
        }
        STATE.db.graph.nodes.push(node);
        return { ok: true, node: node };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    graphRenameNode: function (id: string, text: string): { ok: boolean; reason?: string; node?: GraphNode } {
      var node = ACTIONS.graphFindNode(id);
      if (!node) return { ok: false, reason: 'missing' };
      var clean = String(text == null ? '' : text).trim();
      if (!clean) return { ok: false, reason: 'empty' };
      if (UTIL.charCount(clean) > 40) return { ok: false, reason: 'long' };
      if (clean === node.text) return { ok: false, reason: 'same' };
      return ACTIONS.mutate(function () {
        node.text = clean;
        return { ok: true, node: node };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    graphSetRole: function (id: string, role: GraphRole): { ok: boolean; reason?: string; node?: GraphNode } {
      var node = ACTIONS.graphFindNode(id);
      if (!node) return { ok: false, reason: 'missing' };
      if (role !== 'S' && role !== 'D' && role !== 'L') return { ok: false, reason: 'invalid' };
      if (node.role === role) return { ok: false, reason: 'same' };
      var parent = node.parentId ? ACTIONS.graphFindNode(node.parentId) : null;
      var kids = STATE.db.graph.nodes.filter(function (n) { return n.parentId === node.id; });
      if (role === 'L') {
        if (!parent || parent.role !== 'D') return { ok: false, reason: 'parent-not-d' };
        if (kids.length) return { ok: false, reason: 'has-kids' };
      }
      if (role === 'D' && kids.some(function (c) { return c.role !== 'L'; })) {
        return { ok: false, reason: 'has-kids' };
      }
      if (role === 'S' && node.role === 'D' && kids.some(function (c) { return c.role === 'L'; })) {
        return { ok: false, reason: 'has-l' };
      }
      return ACTIONS.mutate(function () {
        node.role = role;
        if (role !== 'D') node.mark = '';
        return { ok: true, node: node };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    graphSetMark: function (id: string, mark: GraphMark): { ok: boolean; reason?: string; next?: GraphMark; node?: GraphNode } {
      var node = ACTIONS.graphFindNode(id);
      if (!node || node.role !== 'D') return { ok: false, reason: 'role' };
      var valid = ['', 'key', 'unmastered', 'mastered'];
      if (valid.indexOf(mark) === -1) return { ok: false, reason: 'invalid' };
      var next: GraphMark = node.mark === mark ? '' : mark;
      return ACTIONS.mutate(function () {
        node.mark = next;
        return { ok: true, next: next, node: node };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    graphToggleCollapse: function (id: string) {
      var node = ACTIONS.graphFindNode(id);
      if (!node) return false;
      var kids = STATE.db.graph.nodes.filter(function (n) { return n.parentId === node.id; });
      if (!kids.length) return false;
      return ACTIONS.mutate(function () {
        node.collapsed = !node.collapsed;
        return true;
      }, { defer: true, fallback: false });
    },
    graphMoveNode: function (id: string, dir: number): { ok: boolean; reason?: string } {
      var node = ACTIONS.graphFindNode(id);
      if (!node) return { ok: false, reason: 'missing' };
      var step = dir < 0 ? -1 : 1;
      var sibs = STATE.db.graph.nodes.filter(function (n) {
        return (n.parentId || '') === (node.parentId || '');
      });
      var pos = sibs.indexOf(node);
      var target = pos + step;
      if (target < 0 || target >= sibs.length) {
        return { ok: false, reason: step < 0 ? 'first' : 'last' };
      }
      var other = sibs[target];
      return ACTIONS.mutate(function () {
        var nodes = STATE.db.graph.nodes;
        var a = nodes.indexOf(node);
        var b = nodes.indexOf(other);
        nodes[a] = other;
        nodes[b] = node;
        return { ok: true };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    graphDeleteNode: function (id: string): { ok: boolean; reason?: string; removed?: number } {
      var node = ACTIONS.graphFindNode(id);
      if (!node) return { ok: false, reason: 'missing' };
      return ACTIONS.mutate(function () {
        var ids = GRAPH.subtreeIds(STATE.db.graph.nodes, id);
        var toDelete: Record<string, boolean> = {};
        ids.forEach(function (item) { toDelete[item] = true; });
        STATE.db.graph.nodes = STATE.db.graph.nodes.filter(function (n) {
          return !toDelete[n.id];
        });
        return { ok: true, removed: ids.length };
      }, { fallback: { ok: false, reason: 'persist' } });
    },
    graphSetSelected: function (id) {
      if (typeof id !== 'string') return;
      STATE.ui.graphSelectedId = id;
    },
    setTheme: function (themeId) {
      var exists = CONFIG.THEMES.some(function (theme) { return theme.id === themeId; });
      if (!exists) return false;
      STATE.db.settings.theme = themeId;
      ACTIONS.persist();
      return true;
    },
    setModelKey: function (value) {
      var key = String(value == null ? '' : value).trim();
      if (!key) return { ok: false, reason: 'empty' };
      if (key.length > 4096) return { ok: false, reason: 'long' };
      if (/\s/.test(key)) return { ok: false, reason: 'space' };
      STATE.db.settings.modelKey = key;
      if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
      return { ok: true };
    },
    clearModelKey: function () {
      STATE.db.settings.modelKey = '';
      if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
      return { ok: true };
    },
    applyModelAdvices: function (dayKey, advices) {
      var day = STATE.db.days[dayKey];
      if (!day || !day.sealed || !day.entries.length) return { ok: false, reason: 'day' };
      if (!Array.isArray(advices) || advices.length < CONFIG.LLM_MIN_ADVICE) {
        return { ok: false, reason: 'advice' };
      }
      if (!day.advices.some(function (advice) { return advice.state === 'offered'; })) {
        return { ok: false, reason: 'state' };
      }
      var createdAt = UTIL.nowISO();
      advices.forEach(function (advice) { advice.createdAt = createdAt; });
      ACTIONS.replaceOfferedAdvices(day, advices);
      if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
      return { ok: true, advices: day.advices };
    },
    sampleDB: function (todayKey) {
      var base = UTIL.parseDayKey(todayKey);
      var sample = STORE.emptyDB();
      var offsets = [55, 53, 51, 49, 47, 45, 43, 41, 39, 37, 35, 33, 31, 29, 27, 25, 23, 21, 19, 17, 15, 13, 11, 9, 7, 4, 3, 2, 1, 0];
      var texts = [
        '读完二叉树遍历的一节', '写出走查代码的三个问题', '看懂递归调用的返回路径',
        '整理虚拟内存的一页笔记', '复述进程和线程的区别', '画出生产者消费者关系',
        '背二十个英语核心词', '写完一篇阅读的结构', '改通动态规划的小例子',
        '看懂哈希冲突的链接法', '讲清 TCP 三次握手', '写一段 SQL 连接查询',
        '跑通线性回归的示例', '整理梯度下降的方向', '背十个日语常用句',
        '写完听写里的错句', '拆开作文的第一段', '看懂 HTTP 缓存头部',
        '写清事件循环的顺序', '复述闭包里的变量', '改好一个深拷贝例子',
        '跑出链表反转的结果', '看懂双指针的移动条件', '写下归并排序的两步',
        '看懂链表节点的引用', '拆出链表插入的三个动作', '回想链表插入的顺序',
        '头结点指针总是接错', '再读链表插入的示例', '链表插入卡在头结点指针'
      ];
      var scores = [4, 3, 5, 2, 4, 3, 1, 5, 4, 2, 3, 5, 4, 3, 2, 4, 5, 1, 3, 4, 2, 5, 4, 3, 5, 4, 3, 2, 4, 4];
      var keyByOffset: Record<number, string> = {};

      offsets.forEach(function (offset, index) {
        var key = UTIL.dayKey(UTIL.addDays(base, -offset));
        var day = STORE.emptyDay(key);
        var entryId = 'sample-e' + UTIL.pad(index + 1);
        day.entries.push({
          id: entryId,
          text: texts[index],
          at: UTIL.pad(20 + (index % 4)) + ':' + (index % 2 ? '10' : '40'),
          source: 'manual',
          adviceId: ''
        });
        day.score = scores[index];
        if (day.score <= 2) day.cause = CONFIG.CAUSES[index % CONFIG.CAUSES.length];
        day.sealed = offset > 0;
        sample.days[key] = day;
        keyByOffset[offset] = key;
      });

      var extraOffsets = [0, 1, 2, 3, 4, 7, 9, 11, 13, 15];
      var extraTexts = [
        '复述一次链表插入过程', '写三行头结点指针', '标出接错指针的位置',
        '写一行插入顺序', '背五个链表术语', '讲清节点引用的变化',
        '画出双指针的位置', '写一行归并的边界', '复述链表反转步骤', '改一个闭包的小例子'
      ];
      extraOffsets.forEach(function (offset, index) {
        var doneEntry = index === 1;
        sample.days[keyByOffset[offset]].entries.push({
          id: 'sample-e' + (31 + index),
          text: extraTexts[index],
          at: UTIL.pad(21 + (index % 3)) + ':20',
          source: doneEntry ? 'advice' : 'manual',
          adviceId: doneEntry ? 'sample-a-done' : ''
        });
      });

      [
        { offset: 18, reason: '' },
        { offset: 6, reason: '太累' }
      ].forEach(function (item, index) {
        var key = UTIL.dayKey(UTIL.addDays(base, -item.offset));
        var day = STORE.emptyDay(key);
        day.score = index + 1;
        day.blank = item.reason;
        day.sealed = true;
        sample.days[key] = day;
      });

      function advice(id, key, text, action, state, remindDate) {
        return {
          id: id,
          text: text,
          action: action,
          kind: 'method',
          duration: '15 分钟',
          success: '写完一行',
          reason: '同一个卡点在近几天的记录里出现过',
          basis: [key],
          anchor: 'point',
          state: state,
          remindDate: remindDate || '',
          expireAt: UTIL.endOfDayISO(remindDate || key),
          skipReason: '',
          doneEntryId: '',
          createdAt: UTIL.endOfDayISO(key)
        };
      }

      var yesterday = sample.days[keyByOffset[1]];
      var accepted = advice('sample-a-remind', keyByOffset[1],
        '回到头结点指针，只写一行插入顺序', '写一行头结点指针', 'accepted', todayKey);
      var skipped = advice('sample-a-skip', keyByOffset[1],
        '把链表插入的过程讲成三句话', '讲三句链表插入', 'skipped', '');
      skipped.skipReason = '不相关';
      var offered = advice('sample-a-offer', keyByOffset[1],
        '把接错的那一步拆成一个动作', '拆出接错的一步', 'offered', '');
      yesterday.advices = [accepted, skipped, offered];

      var done = advice('sample-a-done', keyByOffset[2],
        '回到头结点指针，留下一次回顾', '头结点指针回顾', 'done', keyByOffset[1]);
      done.doneEntryId = 'sample-e32';
      var expired = advice('sample-a-expired', keyByOffset[2],
        '把链表插入写成三行步骤', '写三行链表插入', 'expired', keyByOffset[1]);
      sample.days[keyByOffset[2]].advices = [done, expired];

      // 示例 TDS 图：Java实习（根） → 背八股（S） → 并发（D·unmastered）→ threadlocal（L）
      //                                            → 基本（D·mastered）
      sample.graph.nodes = [
        { id: 'sample-gn-1', parentId: '', text: 'Java实习', role: 'S', mark: '', collapsed: false },
        { id: 'sample-gn-2', parentId: 'sample-gn-1', text: '背八股', role: 'S', mark: '', collapsed: false },
        { id: 'sample-gn-3', parentId: 'sample-gn-2', text: '基本', role: 'D', mark: 'mastered', collapsed: false },
        { id: 'sample-gn-4', parentId: 'sample-gn-2', text: '并发', role: 'D', mark: 'unmastered', collapsed: false },
        { id: 'sample-gn-5', parentId: 'sample-gn-4', text: 'threadlocal', role: 'L', mark: '', collapsed: false },
        { id: 'sample-gn-6', parentId: 'sample-gn-4', text: 'synchronized', role: 'L', mark: '', collapsed: false },
        { id: 'sample-gn-7', parentId: 'sample-gn-1', text: '数据库', role: 'S', mark: '', collapsed: true },
        { id: 'sample-gn-8', parentId: 'sample-gn-7', text: '索引原理', role: 'D', mark: '', collapsed: false }
      ];
      sample.meta.nextGraphId = 100;

      sample.settings.onboarded = true;
      sample.settings.sampleInjected = true;
      sample.settings.sampleDays = Object.keys(sample.days).sort();
      sample.meta.nextEntryId = 41;
      return STORE.sanitize(sample);
    },
    finishOnboarding: function (withSample) {
      if (STATE.db.settings.onboarded) return { ok: false, reason: 'done' };
      var before = STATE.db;
      var next = STORE.sanitize(STATE.db);
      if (withSample) {
        var sample = ACTIONS.sampleDB(UTIL.today());
        var injectedDays = [];
        Object.keys(sample.days).forEach(function (key) {
          if (next.days[key]) return;
          next.days[key] = sample.days[key];
          injectedDays.push(key);
        });
        // 合并示例 graph.nodes（去重 id）
        var existingIds: Record<string, boolean> = {};
        next.graph.nodes.forEach(function (n) { existingIds[n.id] = true; });
        sample.graph.nodes.forEach(function (n) {
          if (!existingIds[n.id]) {
            next.graph.nodes.push(n);
            existingIds[n.id] = true;
          }
        });
        next.settings.sampleDays = next.settings.sampleDays.concat(injectedDays);
        next.settings.sampleInjected = injectedDays.length > 0;
        next.meta.nextEntryId = Math.max(next.meta.nextEntryId, sample.meta.nextEntryId);
        next.meta.nextGraphId = Math.max(next.meta.nextGraphId, sample.meta.nextGraphId);
      }
      next.settings.onboarded = true;
      STATE.db = STORE.sanitize(next);
      if (!ACTIONS.persist()) {
        STATE.db = before;
        return { ok: false, reason: 'persist' };
      }
      return { ok: true, sample: withSample };
    },
    importData: function (candidate) {
      var before = STATE.db;
      try {
        STATE.db = STORE.sanitize(candidate);
      } catch (error) {
        STATE.db = before;
        return false;
      }
      if (!ACTIONS.persist()) {
        STATE.db = before;
        return false;
      }
      STATE.ui.settledOn = '';
      ACTIONS.settle();
      return true;
    },
    clearData: function () {
      var before = STATE.db;
      var next = STORE.emptyDB();
      next.settings.theme = before.settings.theme;
      next.settings.onboarded = true;
      STATE.db = STORE.sanitize(next);
      if (!ACTIONS.persist()) {
        STATE.db = before;
        return false;
      }
      return true;
    },
    clearSample: function () {
      if (!STATE.db.settings.sampleInjected) return false;
      var before = STATE.db;
      var next = STORE.sanitize(STATE.db);
      var sampleDays = next.settings.sampleDays.slice();
      var daySet: Record<string, boolean> = {};
      var sampleAdviceIds: Record<string, boolean> = {};
      sampleDays.forEach(function (key) { daySet[key] = true; });
      Object.keys(next.days).forEach(function (key) {
        next.days[key].advices.forEach(function (item) {
          if (item.id.indexOf('sample-a-') === 0) sampleAdviceIds[item.id] = true;
        });
      });
      sampleDays.forEach(function (key) {
        var day = next.days[key];
        if (!day) return;
        day.entries = day.entries.filter(function (entry) { return entry.id.indexOf('sample-e') !== 0; });
        day.advices = day.advices.filter(function (item) { return item.id.indexOf('sample-a-') !== 0; });
        if (!day.entries.length && !day.advices.length) delete next.days[key];
      });
      // 清理示例 graph.nodes：id 以 sample-gn- 开头的
      next.graph.nodes = next.graph.nodes.filter(function (n) {
        return n.id.indexOf('sample-gn-') !== 0;
      });
      next.settings.dismissed = next.settings.dismissed.filter(function (id) {
        return !sampleAdviceIds[id] && id.indexOf('sample-a-') !== 0;
      });
      next.settings.sampleInjected = false;
      next.settings.sampleDays = [];
      STATE.db = STORE.sanitize(next);
      if (!ACTIONS.persist()) {
        STATE.db = before;
        return false;
      }
      return true;
    }
  };
