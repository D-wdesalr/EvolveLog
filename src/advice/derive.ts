// DERIVE · 只读 db，给出提醒列表、建议计数与 TDS 图树遍历工具
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import type {
  Advice,
  Day,
  DB,
  Entry,
  GraphNode,
  GraphRole,
  GraphMark,
  TdsSignals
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
    weekBounds: function (todayKey: string, offset?: number): { weekKey: string; monday: string; sunday: string; keys: string[]; offset: number } {
      var weeks = typeof offset === 'number' && Number.isInteger(offset) ? offset : 0;
      var monday = UTIL.addDays(UTIL.startOfWeek(UTIL.parseDayKey(todayKey)), weeks * 7);
      var keys: string[] = [];
      for (var i = 0; i < 7; i += 1) keys.push(UTIL.dayKey(UTIL.addDays(monday, i)));
      return {
        weekKey: UTIL.isoWeek(monday),
        monday: keys[0],
        sunday: keys[6],
        keys: keys,
        offset: weeks
      };
    },
    weeklyOffsetRange: function (db: DB, todayKey: string): { min: number; max: number } {
      var earliest = '';
      Object.keys(db.days).forEach(function (key) {
        if (key > todayKey) return;
        if (!DERIVE.isRegisteredDay(db.days[key])) return;
        if (!earliest || key < earliest) earliest = key;
      });
      if (!earliest) return { min: 0, max: 0 };
      var currentMonday = UTIL.startOfWeek(UTIL.parseDayKey(todayKey));
      var earliestMonday = UTIL.startOfWeek(UTIL.parseDayKey(earliest));
      var weeks = Math.round((Number(currentMonday) - Number(earliestMonday)) / (7 * 86400000));
      return { min: -Math.max(0, weeks), max: 0 };
    },
    clampWeeklyOffset: function (db: DB, todayKey: string, offset: unknown): number {
      var range = DERIVE.weeklyOffsetRange(db, todayKey);
      var value = typeof offset === 'number' && Number.isInteger(offset) ? offset : 0;
      if (value > range.max) value = range.max;
      if (value < range.min) value = range.min;
      return value;
    },
    isRegisteredDay: function (day: Day | null | undefined): boolean {
      return !!day && (day.entries.length > 0 || day.blank !== '' || day.score !== null);
    },
    weeklyStats: function (db: DB, todayKey: string, offset?: number) {
      var bounds = DERIVE.weekBounds(todayKey, offset);
      var dayCount = 0;
      var scoredCount = 0;
      var sum = 0;
      var distribution = [0, 0, 0, 0, 0];

      bounds.keys.forEach(function (key) {
        if (key > todayKey) return;
        var day = db.days[key];
        if (!day) return;
        if (day.entries.length > 0 || day.blank !== '' || day.score !== null) dayCount += 1;
        if (day.score !== null) {
          scoredCount += 1;
          sum += day.score;
          distribution[day.score - 1] += 1;
        }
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
        offset: bounds.offset,
        isCurrent: bounds.offset === 0,
        dayCount: dayCount,
        scoredCount: scoredCount,
        distribution: distribution,
        will: will,
        avg: avg,
        avgText: avg === null ? '—' : avg.toFixed(1)
      };
    },
    chartPoints: function (db: DB, todayKey: string, offset?: number): { key: string; score: number | null }[] {
      var bounds = DERIVE.weekBounds(todayKey, offset);
      var points: { key: string; score: number | null }[] = [];
      bounds.keys.forEach(function (key) {
        if (key > todayKey) return;
        var day = db.days[key];
        points.push({ key: key, score: day && day.score !== null ? day.score : null });
      });
      return points;
    }
  };

/* TDS 图树遍历工具 */
export const GRAPH = {
    /** 从 DB 取全部节点 */
    allNodes: function (db: DB): GraphNode[] {
      return (db.graph && db.graph.nodes) || [];
    },
    /** 按 parentId 分组：{ parentId: [children] } */
    childrenMap: function (nodes: GraphNode[]): Record<string, GraphNode[]> {
      var map: Record<string, GraphNode[]> = {};
      nodes.forEach(function (n) {
        var key = n.parentId || '';
        if (!map[key]) map[key] = [];
        map[key].push(n);
      });
      return map;
    },
    /** 根节点列表（parentId === ''） */
    roots: function (nodes: GraphNode[]): GraphNode[] {
      return nodes.filter(function (n) { return !n.parentId; });
    },
    /** 某节点的直接子节点 */
    childrenOf: function (nodes: GraphNode[], parentId: string): GraphNode[] {
      var map = GRAPH.childrenMap(nodes);
      return map[parentId] || [];
    },
    /** 某节点的所有后代（递归，不展开 collapsed 节点） */
    descendantsOf: function (nodes: GraphNode[], parentId: string, respectCollapsed?: boolean): GraphNode[] {
      var result: GraphNode[] = [];
      var direct = GRAPH.childrenOf(nodes, parentId);
      direct.forEach(function (child) {
        result.push(child);
        if (respectCollapsed && child.collapsed) return;
        var sub = GRAPH.descendantsOf(nodes, child.id, respectCollapsed);
        result = result.concat(sub);
      });
      return result;
    },
    /** 某节点是否有子节点 */
    hasChildren: function (nodes: GraphNode[], id: string): boolean {
      return GRAPH.childrenOf(nodes, id).length > 0;
    },
    /** D 节点的 L 细项列表 */
    leafChildrenOf: function (nodes: GraphNode[], dId: string): GraphNode[] {
      return GRAPH.childrenOf(nodes, dId).filter(function (n) { return n.role === 'L'; });
    },
    /** 找 D 节点的 S 父节点链（向上直到 D 或根） */
    ancestorSChain: function (nodes: GraphNode[], id: string): GraphNode[] {
      var chain: GraphNode[] = [];
      var node = GRAPH.findNode(nodes, id);
      while (node && node.parentId) {
        var parent = GRAPH.findNode(nodes, node.parentId);
        if (!parent) break;
        if (parent.role === 'S') chain.unshift(parent);
        // 如果 parent 是 D 且不是 L，则停止（L 只在 D 下）
        node = parent;
      }
      return chain;
    },
    /** 按 role 找子节点中的 D */
    siblingDs: function (nodes: GraphNode[], sId: string): GraphNode[] {
      return GRAPH.childrenOf(nodes, sId).filter(function (n) { return n.role === 'D'; });
    },
    findNode: function (nodes: GraphNode[], id: string): GraphNode | null {
      for (var i = 0; i < nodes.length; i += 1) {
        if (nodes[i].id === id) return nodes[i];
      }
      return null;
    },
    /** S 父节点下的 D 们：返回按顺序的列表和已掌握的 index */
    siblingDProgress: function (nodes: GraphNode[], dId: string): { siblings: GraphNode[]; masteredBefore: GraphNode[]; currentIndex: number | null } {
      var d = GRAPH.findNode(nodes, dId);
      if (!d) return { siblings: [], masteredBefore: [], currentIndex: null };
      var parentSId = d.parentId;
      var siblings = GRAPH.siblingDs(nodes, parentSId);
      var masteredBefore = siblings.filter(function (s) { return s.id !== dId && s.mark === 'mastered'; });
      var currentIndex = siblings.findIndex(function (s) { return s.id === dId; });
      return { siblings: siblings, masteredBefore: masteredBefore, currentIndex: currentIndex >= 0 ? currentIndex : null };
    },
    /** 节点文字截短，用于 toast、建议文案与确认句 */
    short: function (text: unknown, n?: number): string {
      var chars = Array.from(String(text == null ? '' : text));
      var max = n || 8;
      return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('');
    },
    /** 某节点下面藏着的全部后代数（折叠数字圈用） */
    hiddenCount: function (nodes: GraphNode[], nodeId: string): number {
      var count = 0;
      GRAPH.childrenOf(nodes, nodeId).forEach(function (child) {
        count += 1 + GRAPH.hiddenCount(nodes, child.id);
      });
      return count;
    },
    /** 某节点及其全部后代的 id */
    subtreeIds: function (nodes: GraphNode[], nodeId: string): string[] {
      var ids: string[] = [nodeId];
      GRAPH.childrenOf(nodes, nodeId).forEach(function (child) {
        ids = ids.concat(GRAPH.subtreeIds(nodes, child.id));
      });
      return ids;
    },
    /** 同一个父节点下，按顺序排在 node 后面的下一个未掌握 D */
    nextD: function (nodes: GraphNode[], node: GraphNode): GraphNode | null {
      var sibs = GRAPH.siblingDs(nodes, node.parentId);
      var idx = sibs.indexOf(node);
      for (var i = idx + 1; i < sibs.length; i += 1) {
        if (sibs[i].mark !== 'mastered') return sibs[i];
      }
      return null;
    },
    /** 子树里按顺序第一个未掌握的 D */
    firstUnmasteredD: function (nodes: GraphNode[], node: GraphNode | null, seen?: Record<string, boolean>): GraphNode | null {
      if (!node) return null;
      var flags = seen || {};
      if (flags[node.id]) return null;
      flags[node.id] = true;
      if (node.role === 'D' && node.mark !== 'mastered') return node;
      var kids = GRAPH.childrenOf(nodes, node.id);
      for (var i = 0; i < kids.length; i += 1) {
        var hit = GRAPH.firstUnmasteredD(nodes, kids[i], flags);
        if (hit) return hit;
      }
      return null;
    },
    /** 10.5 TDS 推进建议的参照信号；图里没有节点时全部为空 */
    adviceSignals: function (db: DB, key: string): TdsSignals {
      var out: TdsSignals = { maybe: null, next: null, unmastered: null, key: null, climb: null };
      var nodes = GRAPH.allNodes(db);
      if (!nodes.length) return out;

      /* 系统根据当天日志判断某一格可能已学完 */
      var day = db.days[key];
      if (day && typeof day.score === 'number' && day.score >= 3 && day.entries && day.entries.length) {
        for (var i = 0; i < nodes.length && !out.maybe; i += 1) {
          var n = nodes[i];
          if (n.role !== 'D') continue;
          if (n.mark === 'mastered' || n.mark === 'unmastered') continue;
          var names = [n.text].concat(GRAPH.leafChildrenOf(nodes, n.id).map(function (l) { return l.text; }));
          var hitName = '';
          var hit = day.entries.some(function (entry) {
            return names.some(function (nm) {
              if (UTIL.charCount(nm) >= 2 && String(entry.text).indexOf(nm) > -1) { hitName = nm; return true; }
              return false;
            });
          });
          if (hit) {
            var mbNext = GRAPH.nextD(nodes, n);
            out.maybe = {
              node: n,
              next: mbNext,
              parent: GRAPH.findNode(nodes, n.parentId),
              nextLs: mbNext ? GRAPH.leafChildrenOf(nodes, mbNext.id) : [],
              term: hitName
            };
          }
        }
      }

      /* 某个 D 已掌握 → 同一个父节点下按顺序下一个未掌握的 D */
      for (var j = 0; j < nodes.length && !out.next; j += 1) {
        var d = nodes[j];
        if (d.role !== 'D' || d.mark !== 'mastered') continue;
        var nxt = GRAPH.nextD(nodes, d);
        if (nxt) {
          out.next = {
            from: d,
            to: nxt,
            parent: GRAPH.findNode(nodes, d.parentId),
            toLs: GRAPH.leafChildrenOf(nodes, nxt.id)
          };
        }
      }

      /* D 带「未掌握」 */
      for (var k = 0; k < nodes.length && !out.unmastered; k += 1) {
        if (nodes[k].role === 'D' && nodes[k].mark === 'unmastered') {
          out.unmastered = { node: nodes[k], ls: GRAPH.leafChildrenOf(nodes, nodes[k].id) };
        }
      }

      /* D 带「重点」 */
      for (var m = 0; m < nodes.length && !out.key; m += 1) {
        if (nodes[m].role === 'D' && nodes[m].mark === 'key') {
          out.key = { node: nodes[m], ls: GRAPH.leafChildrenOf(nodes, nodes[m].id) };
        }
      }

      /* 同一个 S 下的 D 全部已掌握 → 往上一层，轮到兄弟子树里下一个未掌握的 D */
      for (var p = 0; p < nodes.length && !out.climb; p += 1) {
        var s = nodes[p];
        if (s.role !== 'S') continue;
        var ds = GRAPH.siblingDs(nodes, s.id);
        if (!ds.length) continue;
        if (ds.some(function (c) { return c.mark !== 'mastered'; })) continue;
        var siblings = GRAPH.childrenOf(nodes, s.parentId);
        var pos = siblings.indexOf(s);
        for (var q = pos + 1; q < siblings.length; q += 1) {
          var target = GRAPH.firstUnmasteredD(nodes, siblings[q]);
          if (target) { out.climb = { done: s, area: siblings[q], target: target }; break; }
        }
      }

      return out;
    }
  };
