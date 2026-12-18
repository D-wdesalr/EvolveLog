// DERIVE · 只读 db，给出提醒列表与建议计数，不写数据
// 由 legacy/index.legacy.html 的 S8 段平移而来
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import type {
  Advice,
  Day,
  DB,
  Entry,
  GraphCenterState,
  GraphEdge,
  GraphEdgeView,
  GraphNode,
  GraphView
} from '@/domain/types'


export const DERIVE = {
    findAdvice: function (db: DB, id: unknown): { advice: Advice; dayKey: string } | null {
      if (typeof id !== 'string' || !id) return null;
      var keys = Object.keys(db.days).sort();
      for (var i = 0; i < keys.length; i += 1) {
        var advices = db.days[keys[i]].advices;
        for (var j = 0; j < advices.length; j += 1) {
          if (advices[j].id === id) return { advice: advices[j], dayKey: keys[i] };
        }
      }
      return null;
    },
    acceptedCount: function (day: Day | null | undefined): number {
      if (!day) return 0;
      return day.advices.filter(function (advice) {
        return advice.state === 'accepted' || advice.state === 'done';
      }).length;
    },
    offeredCount: function (day: Day | null | undefined): number {
      if (!day) return 0;
      return day.advices.filter(function (advice) { return advice.state === 'offered'; }).length;
    },
    reminderList: function (db: DB, todayKey: string): { advice: Advice; dayKey: string }[] {
      var dismissed = db.settings.dismissed;
      var list: { advice: Advice; dayKey: string }[] = [];
      Object.keys(db.days).sort().forEach(function (key) {
        db.days[key].advices.forEach(function (advice) {
          if (advice.state !== 'accepted') return;
          if (advice.remindDate !== todayKey) return;
          if (dismissed.indexOf(advice.id) > -1) return;
          list.push({ advice: advice, dayKey: key });
        });
      });
      return list;
    },
    entryExists: function (db: DB, entryId: unknown): boolean {
      if (typeof entryId !== 'string' || !entryId) return false;
      return Object.keys(db.days).some(function (key) {
        return db.days[key].entries.some(function (entry) { return entry.id === entryId; });
      });
    },
    streamDays: function (db: DB, todayKey: string, filter: string): string[] {
      var keys = Object.keys(db.days).filter(function (key) {
        if (key > todayKey) return false;
        var day = db.days[key];
        var hasEntries = day.entries.length > 0;
        if (!hasEntries && day.score === null && !day.blank && !day.sealed) return false;
        if (filter === 'low') return day.score !== null && day.score <= 2;
        if (filter === 'blank') return !hasEntries;
        return true;
      });
      return keys.sort().reverse();
    },
    weekBounds: function (todayKey: string): { weekKey: string; monday: string; sunday: string; keys: string[] } {
      var monday = UTIL.startOfWeek(UTIL.parseDayKey(todayKey));
      var keys: string[] = [];
      for (var i = 0; i < 7; i += 1) keys.push(UTIL.dayKey(UTIL.addDays(monday, i)));
      return {
        weekKey: UTIL.isoWeek(UTIL.parseDayKey(todayKey)),
        monday: keys[0],
        sunday: keys[6],
        keys: keys
      };
    },
    isRegisteredDay: function (day: Day | null | undefined): boolean {
      return !!day && (day.entries.length > 0 || day.blank !== '' || day.score !== null);
    },
    weeklyStats: function (db: DB, todayKey: string) {
      var bounds = DERIVE.weekBounds(todayKey);
      var dayCount = 0;
      var scoredCount = 0;
      var sum = 0;
      var distribution = [0, 0, 0, 0, 0];
      var mains: { key: string; text: string; score: number | null }[] = [];

      bounds.keys.forEach(function (key) {
        var day = db.days[key];
        if (!day) return;
        if (day.entries.length > 0 || day.blank !== '' || day.score !== null) dayCount += 1;
        if (day.score !== null) {
          scoredCount += 1;
          sum += day.score;
          distribution[day.score - 1] += 1;
        }
        day.entries.forEach(function (entry) {
          if (entry.main === true) mains.push({ key: key, text: entry.text, score: day.score });
        });
      });

      var weekly = db.weeklies[bounds.weekKey];
      var willRaw = weekly ? weekly.will : null;
      var will = typeof willRaw === 'number' && Number.isInteger(willRaw) && willRaw >= 1 && willRaw <= 3
        ? willRaw
        : 0;
      var avg = scoredCount ? sum / scoredCount : null;

      return {
        weekKey: bounds.weekKey,
        monday: bounds.monday,
        sunday: bounds.sunday,
        keys: bounds.keys,
        dayCount: dayCount,
        scoredCount: scoredCount,
        distribution: distribution,
        mains: mains,
        will: will,
        avg: avg,
        avgText: avg === null ? '—' : avg.toFixed(1)
      };
    },
    chartPoints: function (db: DB, todayKey: string): { key: string; score: number | null }[] {
      var end = UTIL.parseDayKey(todayKey);
      var start = UTIL.addDays(end, -13);
      var earliest = '';

      Object.keys(db.days).forEach(function (key) {
        if (key > todayKey) return;
        if (!DERIVE.isRegisteredDay(db.days[key])) return;
        if (!earliest || key < earliest) earliest = key;
      });
      if (earliest && earliest > UTIL.dayKey(start)) start = UTIL.parseDayKey(earliest);

      var points: { key: string; score: number | null }[] = [];
      var cursor = start;
      while (points.length < 14) {
        var key = UTIL.dayKey(cursor);
        if (key > todayKey) break;
        var day = db.days[key];
        points.push({ key: key, score: day && day.score !== null ? day.score : null });
        cursor = UTIL.addDays(cursor, 1);
      }
      return points;
    }
  };

  /* S8b GRAPH：TDS 图派生（纯函数）。节点只能由 db 派生，这里没有任何节点构造函数 */
export const GRAPH = {
    mainNodeId: function (entryId: string): string {
      return 'n-ent:' + entryId;
    },
    adviceNodeId: function (adviceId: string): string {
      return 'n-adv:' + adviceId;
    },
    pointNodeId: function (key: string, fragment: string): string {
      return 'n-pt:' + key + ':' + fragment;
    },
    recentDays: function (todayKey: string, count: number): string[] {
      var base = UTIL.parseDayKey(todayKey);
      var keys: string[] = [];
      for (var i = count - 1; i >= 0; i -= 1) keys.push(UTIL.dayKey(UTIL.addDays(base, -i)));
      return keys;
    },
    entryDayKey: function (db: DB, entryId: unknown): string {
      if (typeof entryId !== 'string' || !entryId) return '';
      var keys = Object.keys(db.days).sort();
      for (var i = 0; i < keys.length; i += 1) {
        var entries = db.days[keys[i]].entries;
        for (var j = 0; j < entries.length; j += 1) {
          if (entries[j].id === entryId) return keys[i];
        }
      }
      return '';
    },
    findEntry: function (db: DB, key: string, entryId: string): Entry | null {
      var day = db.days[key];
      if (!day) return null;
      for (var i = 0; i < day.entries.length; i += 1) {
        if (day.entries[i].id === entryId) return day.entries[i];
      }
      return null;
    },
    /* 7.1 卡点口径：句尾 3–6 字，且在这个日期之前的 6 天记录里出现过 */
    pointOf: function (db: DB, key: string, text: string): string {
      var chars = Array.from(UTIL.stripNoise(text));
      if (chars.length < 3) return '';
      var priorTexts: string[] = [];
      var base = UTIL.parseDayKey(key);
      for (var i = 6; i >= 1; i -= 1) {
        var item = db.days[UTIL.dayKey(UTIL.addDays(base, -i))];
        if (!item) continue;
        item.entries.forEach(function (entry) {
          priorTexts.push(UTIL.stripNoise(entry.text));
        });
      }
      if (!priorTexts.length) return '';
      for (var len = Math.min(6, chars.length); len >= 3; len -= 1) {
        var candidate = chars.slice(-len).join('');
        if (CONFIG.STOP_WORDS.indexOf(candidate) > -1) continue;
        if (priorTexts.some(function (line) { return line.indexOf(candidate) > -1; })) return candidate;
      }
      return '';
    },
    /* 可动手：≤20 字、命中动作词，且带时长或明确对象 */
    canAct: function (text: unknown): boolean {
      var raw = String(text == null ? '' : text);
      if (UTIL.charCount(raw) > 20) return false;
      var hit = CONFIG.ACTION_WORDS.some(function (word) { return raw.indexOf(word) > -1; });
      if (!hit) return false;
      if (/\d{1,3}\s*(分钟|分|小时)/.test(raw)) return true;
      var rest = raw;
      CONFIG.ACTION_WORDS.forEach(function (word) { rest = rest.split(word).join(''); });
      return Array.from(UTIL.stripNoise(rest)).length >= 2;
    },
    entryNode: function (db: DB, key: string, entry: Entry): GraphNode {
      var day = db.days[key];
      var scoreText = day && day.score !== null ? day.score + ' 分' : '没打分';
      return {
        id: GRAPH.mainNodeId(entry.id),
        origin: 'main',
        text: entry.text,
        sub: UTIL.monthDay(key) + ' · ' + scoreText,
        solid: true,
        dayKey: key,
        entryId: entry.id,
        adviceId: '',
        state: '',
        main: entry.main === true
      };
    },
    adviceNodeInfo: function (db: DB, key: string, advice: Advice): GraphNode {
      var done = advice.state === 'done';
      var doneKey = done ? GRAPH.entryDayKey(db, advice.doneEntryId) : '';
      var sub: string;
      if (done) {
        if (doneKey) sub = '已记成 ' + UTIL.monthDay(doneKey) + ' 的一行';
        else if (advice.doneEntryId) sub = '记录已删除';
        else sub = '已记成一行';
      } else {
        sub = '接于 ' + UTIL.monthDay(key);
      }
      return {
        id: GRAPH.adviceNodeId(advice.id),
        origin: 'advice',
        text: advice.action || advice.text,
        sub: sub,
        solid: done,
        dayKey: key,
        entryId: done ? (advice.doneEntryId || '') : '',
        adviceId: advice.id,
        state: advice.state,
        main: false
      };
    },
    pointNode: function (key: string, fragment: string): GraphNode {
      return {
        id: GRAPH.pointNodeId(key, fragment),
        origin: 'point',
        text: fragment,
        sub: '来自 ' + UTIL.monthDay(key) + '那条记录',
        solid: false,
        dayKey: key,
        entryId: '',
        adviceId: '',
        state: '',
        main: false
      };
    },
    weekKeys: function (todayKey: string): string[] {
      var bounds = DERIVE.weekBounds(todayKey);
      var keys = bounds.keys.slice();
      if (keys.indexOf(todayKey) === -1) keys.push(todayKey);
      return keys;
    },
    weekEntries: function (db: DB, todayKey: string): GraphNode[] {
      var list: GraphNode[] = [];
      GRAPH.weekKeys(todayKey).forEach(function (key) {
        var day = db.days[key];
        if (!day) return;
        day.entries.forEach(function (entry) {
          list.push(GRAPH.entryNode(db, key, entry));
        });
      });
      return list;
    },
    weekMains: function (db: DB, todayKey: string): GraphNode[] {
      var bounds = DERIVE.weekBounds(todayKey);
      var list: GraphNode[] = [];
      bounds.keys.slice().reverse().forEach(function (key) {
        var day = db.days[key];
        if (!day) return;
        for (var i = day.entries.length - 1; i >= 0; i -= 1) {
          if (day.entries[i].main !== true) continue;
          list.push(GRAPH.entryNode(db, key, day.entries[i]));
        }
      });
      return list;
    },
    /* 最近 N 天的主线（新→旧），只给 causeStep 用；band 的「这一周还标过」仍走 weekMains，
       窗口一放宽语义就变成两周，所以不能直接改 weekMains */
    mainsWithin: function (db: DB, todayKey: string, days: number): GraphNode[] {
      var base = UTIL.parseDayKey(todayKey);
      var list: GraphNode[] = [];
      for (var d = 0; d < days; d += 1) {
        var key = UTIL.dayKey(UTIL.addDays(base, -d));
        var day = db.days[key];
        if (!day) continue;
        for (var i = day.entries.length - 1; i >= 0; i -= 1) {
          if (day.entries[i].main !== true) continue;
          list.push(GRAPH.entryNode(db, key, day.entries[i]));
        }
      }
      return list;
    },
    adviceNodes: function (db: DB, todayKey: string): GraphNode[] {
      var list: GraphNode[] = [];
      GRAPH.recentDays(todayKey, CONFIG.TDS_ADVICE_WINDOW).forEach(function (key) {
        var day = db.days[key];
        if (!day) return;
        day.advices.forEach(function (advice) {
          if (advice.state !== 'accepted' && advice.state !== 'done') return;
          list.push(GRAPH.adviceNodeInfo(db, key, advice));
        });
      });
      return list;
    },
    /* 「今天这一格」：今天该提醒的建议，含已经落档的（留痕不消失） */
    adviceSlots: function (db: DB, todayKey: string): GraphNode[] {
      var list: GraphNode[] = [];
      var dismissed = db.settings.dismissed;
      Object.keys(db.days).sort().forEach(function (key) {
        db.days[key].advices.forEach(function (advice) {
          if (advice.remindDate !== todayKey) return;
          if (advice.state !== 'accepted' && advice.state !== 'done') return;
          if (dismissed.indexOf(advice.id) > -1) return;
          list.push(GRAPH.adviceNodeInfo(db, key, advice));
        });
      });
      return list;
    },
    resolve: function (db: DB, todayKey: string, id: unknown): GraphNode | null {
      if (typeof id !== 'string' || !id) return null;
      var sep = id.indexOf(':');
      if (sep < 0) return null;
      var kind = id.slice(0, sep);
      var rest = id.slice(sep + 1);
      var i: number;
      if (kind === 'n-ent') {
        // 全库解析：右列可能落在上周（firstEntryWith 的 recentDays 7 天窗口），
        // 只在本周找会让这些节点点击后 resolve 不到、图跳回默认中心
        var entryKey = GRAPH.entryDayKey(db, rest);
        if (!entryKey) return null;
        var entry = GRAPH.findEntry(db, entryKey, rest);
        if (!entry) return null;
        return GRAPH.entryNode(db, entryKey, entry);
      }
      if (kind === 'n-adv') {
        var advices = GRAPH.adviceNodes(db, todayKey);
        for (i = 0; i < advices.length; i += 1) {
          if (advices[i].adviceId === rest) return advices[i];
        }
        return null;
      }
      if (kind === 'n-pt') {
        var split = rest.indexOf(':');
        if (split < 0) return null;
        var key = rest.slice(0, split);
        var fragment = rest.slice(split + 1);
        if (!fragment || !db.days[key]) return null;
        if (GRAPH.recentDays(todayKey, CONFIG.TDS_ADVICE_WINDOW).indexOf(key) === -1) return null;
        var found = db.days[key].entries.some(function (entry) {
          return GRAPH.pointOf(db, key, entry.text) === fragment;
        });
        return found ? GRAPH.pointNode(key, fragment) : null;
      }
      return null;
    },
    defaultCenter: function (db: DB, todayKey: string): GraphNode | null {
      var day = db.days[todayKey];
      if (day && day.entries.length) {
        for (var i = day.entries.length - 1; i >= 0; i -= 1) {
          if (day.entries[i].main === true) return GRAPH.entryNode(db, todayKey, day.entries[i]);
        }
        return GRAPH.entryNode(db, todayKey, day.entries[day.entries.length - 1]);
      }
      var reminders = DERIVE.reminderList(db, todayKey);
      if (reminders.length) {
        return GRAPH.adviceNodeInfo(db, reminders[0].dayKey, reminders[0].advice);
      }
      return null;
    },
    manualEdge: function (db: DB, from: string, kind: string): GraphEdge | null {
      var edges = db.graph && Array.isArray(db.graph.edges) ? db.graph.edges : [];
      for (var i = 0; i < edges.length; i += 1) {
        if (edges[i].from === from && edges[i].kind === kind) return edges[i];
      }
      return null;
    },
    causeStep: function (
      db: DB,
      node: GraphNode,
      used: Record<string, boolean>,
      todayKey: string
    ): { node: GraphNode; locked: boolean } | null {
      var manual = GRAPH.manualEdge(db, node.id, 'cause');
      if (manual) {
        var fixed = GRAPH.resolve(db, todayKey, manual.to);
        if (fixed && !used[fixed.id]) return { node: fixed, locked: true };
        return null;
      }
      var candidates = GRAPH.mainsWithin(db, todayKey, CONFIG.TDS_CAUSE_WINDOW).filter(function (item) {
        return item.dayKey < node.dayKey && !used[item.id];
      });
      if (!candidates.length) return null;
      var word = GRAPH.pointOf(db, node.dayKey, node.text);
      var best = candidates[0];
      var bestScore = word && best.text.indexOf(word) > -1 ? 1 : 0;
      candidates.forEach(function (item) {
        var score = word && item.text.indexOf(word) > -1 ? 1 : 0;
        if (score > bestScore) {
          best = item;
          bestScore = score;
        }
      });
      return { node: best, locked: false };
    },
    firstEntryWith: function (
      db: DB,
      fragment: string,
      ownKey: string,
      todayKey: string,
      used: Record<string, boolean>
    ): GraphNode | null {
      var keys = GRAPH.recentDays(todayKey, CONFIG.TDS_ADVICE_WINDOW).slice().reverse();
      for (var i = 0; i < keys.length; i += 1) {
        var key = keys[i];
        if (key === ownKey) continue;
        var day = db.days[key];
        if (!day) continue;
        for (var j = day.entries.length - 1; j >= 0; j -= 1) {
          if (UTIL.stripNoise(day.entries[j].text).indexOf(fragment) === -1) continue;
          var node = GRAPH.entryNode(db, key, day.entries[j]);
          if (!used[node.id]) return node;
        }
      }
      return null;
    },
    expandStep: function (
      db: DB,
      node: GraphNode,
      used: Record<string, boolean>,
      todayKey: string
    ): { node: GraphNode; locked: boolean } | null {
      var manual = GRAPH.manualEdge(db, node.id, 'expand');
      if (manual) {
        var fixed = GRAPH.resolve(db, todayKey, manual.to);
        if (fixed && !used[fixed.id]) return { node: fixed, locked: true };
        return null;
      }
      if (node.origin === 'advice') {
        if (node.state !== 'done' || !node.entryId) return null;
        var doneKey = GRAPH.entryDayKey(db, node.entryId);
        if (!doneKey) return null;
        var entry = GRAPH.findEntry(db, doneKey, node.entryId);
        if (!entry) return null;
        var entryNode = GRAPH.entryNode(db, doneKey, entry);
        if (used[entryNode.id]) return null;
        return { node: entryNode, locked: false };
      }
      if (node.origin === 'point') {
        var other = GRAPH.firstEntryWith(db, node.text, node.dayKey, todayKey, used);
        if (!other) return null;
        return { node: other, locked: false };
      }
      var fragment = GRAPH.pointOf(db, node.dayKey, node.text);
      if (!fragment) return null;
      var point = GRAPH.pointNode(node.dayKey, fragment);
      if (used[point.id]) return null;
      return { node: point, locked: false };
    },
    view: function (db: DB, ui: GraphCenterState, todayKey: string): GraphView {
      var trail = Array.isArray(ui.centerTrail) ? ui.centerTrail.slice(-CONFIG.TDS_LEFT_DEPTH) : [];
      var center = GRAPH.resolve(db, todayKey, ui.center);
      var centerReset = false;
      if (!center) {
        center = GRAPH.defaultCenter(db, todayKey);
        trail = [];
        centerReset = true;
      }
      if (!center) {
        return {
          center: null,
          nodes: [],
          edges: [],
          band: [],
          left: [],
          right: [],
          adviceSlots: [],
          hints: { leftEmpty: false, rightStuck: false, sourceEnd: false, both: false },
          nodeById: {},
          rightEndId: '',
          centerReset: false,
          trail: []
        };
      }

      var used: Record<string, boolean> = {};
      // 收窄成一个不可再赋值的变量，闭包里引用时不会被重新放宽成 null
      var start: GraphNode = center;
      used[start.id] = true;
      var edges: GraphEdgeView[] = [];
      var left: GraphNode[] = [];
      var cursor = start;
      for (var depth = 0; depth < CONFIG.TDS_LEFT_DEPTH; depth += 1) {
        var cause = GRAPH.causeStep(db, cursor, used, todayKey);
        if (!cause) break;
        left.push(cause.node);
        edges.push({ from: cursor.id, to: cause.node.id, kind: 'cause', locked: cause.locked });
        used[cause.node.id] = true;
        cursor = cause.node;
      }

      var slots: GraphNode[] = [];
      if (start.origin !== 'advice' && start.dayKey === todayKey) {
        GRAPH.adviceSlots(db, todayKey).forEach(function (node) {
          if (used[node.id]) return;
          slots.push(node);
          used[node.id] = true;
          edges.push({ from: start.id, to: node.id, kind: 'expand', locked: false });
        });
      }

      var right: GraphNode[] = [];
      var budget = Math.max(0, CONFIG.TDS_RIGHT_DEPTH - slots.length);
      cursor = start;
      for (var step = 0; step < budget; step += 1) {
        if (GRAPH.canAct(cursor.text)) break;
        var expand = GRAPH.expandStep(db, cursor, used, todayKey);
        if (!expand) break;
        right.push(expand.node);
        edges.push({ from: cursor.id, to: expand.node.id, kind: 'expand', locked: expand.locked });
        used[expand.node.id] = true;
        cursor = expand.node;
      }

      var band = GRAPH.weekMains(db, todayKey).filter(function (node) {
        return !used[node.id] && node.dayKey <= todayKey;
      });

      var lastRight = right.length
        ? right[right.length - 1]
        : (slots.length ? slots[slots.length - 1] : start);
      var rightStuck = !GRAPH.canAct(lastRight.text);
      var hints = {
        leftEmpty: left.length === 0,
        rightStuck: rightStuck,
        sourceEnd: left.length > 0,
        both: left.length > 0 && !rightStuck && (right.length + slots.length) > 0
      };

      var nodes = left.concat([start], slots, right);
      var nodeById: Record<string, GraphNode> = {};
      nodes.concat(band).forEach(function (node) { nodeById[node.id] = node; });

      return {
        center: start,
        nodes: nodes,
        edges: edges,
        band: band,
        left: left,
        right: right,
        adviceSlots: slots,
        hints: hints,
        nodeById: nodeById,
        rightEndId: lastRight.id,
        centerReset: centerReset,
        trail: trail
      };
    }
  };
