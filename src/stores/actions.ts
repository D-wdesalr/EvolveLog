// ACTIONS · 唯一业务写入口，写盘统一回到 STORE
// 由 legacy/index.legacy.html 的 S5 段平移而来
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { STATE, pushNotice } from '@/stores/state'
import { ENGINE } from '@/advice/engine'
import { DERIVE, GRAPH } from '@/advice/derive'
import { RENDER } from '@/ui/render'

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
        if (options.main === true) {
          day.entries.forEach(function (entry) { entry.main = false; });
        }
        var fromAdvice = options.source === 'advice';
        var entry = {
          id: ACTIONS.freshEntryId(),
          text: clean,
          main: options.main === true,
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
    setMain: function (id) {
      var day = STATE.db.days[UTIL.today()];
      if (!day) return;
      var target = null;
      day.entries.forEach(function (entry) {
        if (entry.id === id) target = entry;
      });
      if (!target) return;
      ACTIONS.mutate(function () {
        if (target.main) {
          target.main = false;
        } else {
          day.entries.forEach(function (entry) { entry.main = entry.id === id; });
        }
        return true;
      }, { defer: true });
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
        return { ok: true, advice: found.advice };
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
    setWeeklyWill: function (will) {
      if (!Number.isInteger(will) || will < 1 || will > 3) return { ok: false, reason: 'value' };
      var weekKey = UTIL.isoWeek(UTIL.parseDayKey(UTIL.today()));
      STATE.db.weeklies[weekKey] = { will: will };
      ACTIONS.persist();
      return { ok: true, weekKey: weekKey, will: will };
    },
    link: function (from, to, kind) {
      if (kind !== 'cause' && kind !== 'expand') return { ok: false, reason: 'kind' };
      if (typeof from !== 'string' || !from || typeof to !== 'string' || !to) return { ok: false, reason: 'node' };
      if (from === to) return { ok: false, reason: 'node' };
      var view = GRAPH.view(STATE.db, STATE.ui, UTIL.today());
      if (!view.nodeById[from] || !view.nodeById[to]) return { ok: false, reason: 'node' };

      var edges = STATE.db.graph.edges;
      var occupied = null;
      for (var i = 0; i < edges.length; i += 1) {
        if (edges[i].from === from && edges[i].kind === kind) {
          occupied = edges[i];
          break;
        }
      }
      if (occupied) {
        if (occupied.to === to) return { ok: true, edge: occupied, noop: true };
        return { ok: false, reason: 'occupied' };
      }

      var edge = {
        id: UTIL.uid('g'),
        from: from,
        to: to,
        kind: kind,
        locked: true,
        createdAt: UTIL.nowISO()
      };
      edges.push(edge);
      // R5 · 写盘失败由 persist 统一回滚到基线与阻断提示，这里不再手写 filter
      if (!ACTIONS.persist()) return { ok: false, reason: 'persist' };
      return { ok: true, edge: edge };
    },
    unlink: function (edgeId) {
      if (typeof edgeId !== 'string' || !edgeId) return false;
      var before = STATE.db.graph.edges.length;
      STATE.db.graph.edges = STATE.db.graph.edges.filter(function (edge) {
        return edge.id !== edgeId;
      });
      if (STATE.db.graph.edges.length === before) return false;
      ACTIONS.persist();
      return true;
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
      var mondayKey = UTIL.dayKey(UTIL.startOfWeek(base));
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
      var keyByOffset = {};
      var entryByOffset = {};

      offsets.forEach(function (offset, index) {
        var key = UTIL.dayKey(UTIL.addDays(base, -offset));
        var day = STORE.emptyDay(key);
        var entryId = 'sample-e' + UTIL.pad(index + 1);
        var isMain = offset === 0 || ([1, 2, 3, 4].indexOf(offset) > -1 && key >= mondayKey);
        day.entries.push({
          id: entryId,
          text: texts[index],
          main: isMain,
          at: UTIL.pad(20 + (index % 4)) + ':' + (index % 2 ? '10' : '40'),
          source: 'manual',
          adviceId: ''
        });
        day.score = scores[index];
        if (day.score <= 2) day.cause = CONFIG.CAUSES[index % CONFIG.CAUSES.length];
        day.sealed = offset > 0;
        sample.days[key] = day;
        keyByOffset[offset] = key;
        entryByOffset[offset] = entryId;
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
          main: false,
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

      var centerNode = GRAPH.mainNodeId(entryByOffset[0]);
      var previousMains = [1, 2, 3, 4].filter(function (offset) {
        return keyByOffset[offset] >= mondayKey;
      });
      if (previousMains.length) {
        var causeOffset = previousMains.length >= 2 ? 2 : 1;
        sample.graph.edges.push({
          id: 'sample-g-cause',
          from: centerNode,
          to: GRAPH.mainNodeId(entryByOffset[causeOffset]),
          kind: 'cause',
          locked: true,
          createdAt: UTIL.endOfDayISO(todayKey)
        });
      }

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
        sample.graph.edges.forEach(function (edge) {
          if (GRAPH.resolve(next, UTIL.today(), edge.from) && GRAPH.resolve(next, UTIL.today(), edge.to)) {
            next.graph.edges.push(edge);
          }
        });
        next.settings.sampleDays = next.settings.sampleDays.concat(injectedDays);
        next.settings.sampleInjected = injectedDays.length > 0;
        next.meta.nextEntryId = Math.max(next.meta.nextEntryId, sample.meta.nextEntryId);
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
      var daySet = {};
      var sampleAdviceIds = {};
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
      function isSampleNode(id) {
        if (typeof id !== 'string') return false;
        if (id.indexOf('n-ent:sample-e') === 0 || id.indexOf('n-adv:sample-a-') === 0) return true;
        if (id.indexOf('n-pt:') !== 0) return false;
        var rest = id.slice(5);
        var split = rest.indexOf(':');
        return split > -1 && daySet[rest.slice(0, split)] === true;
      }
      next.graph.edges = next.graph.edges.filter(function (edge) {
        return !isSampleNode(edge.from) && !isSampleNode(edge.to);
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
