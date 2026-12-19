// STORE · 唯一持久化出口、v5 清理与惰性结算
// 由 legacy/index.legacy.html 的 S3 段平移而来
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import type { Advice, Day, DB, Entry, GraphNode, GraphRole, GraphMark } from '@/domain/types'


export const STORE = {
    emptyDay: function (key: string): Day {
      return {
        date: key,
        entries: [],
        score: null,
        cause: '',
        blank: '',
        advices: [],
        sealed: false
      };
    },
    emptyDB: function (): DB {
      return {
        version: CONFIG.VERSION,
        days: {},
        weeklies: {},
        settings: {
          theme: 'warm',
          onboarded: false,
          sampleInjected: false,
          sampleDays: [],
          sampleWeeks: [],
          dismissed: [],
          modelKey: '',
          modelName: '',
          modelEndpoint: '',
          modelEnhance: true
        },
        graph: { nodes: [] },
        meta: { nextEntryId: 1, nextGraphId: 1 }
      };
    },
    isObject: function (value: unknown): value is Record<string, unknown> {
      return value !== null && typeof value === 'object' && !Array.isArray(value);
    },
    sanitize: function (input: unknown): DB {
      var source: Record<string, unknown> = STORE.isObject(input) ? input : {};
      var clean = STORE.emptyDB();
      var rawDays: Record<string, unknown> = STORE.isObject(source.days) ? source.days : {};
      var reservedEntryIds: Record<string, boolean> = Object.create(null);
      var emittedEntryIds: Record<string, boolean> = Object.create(null);
      var usedAdviceIds: Record<string, boolean> = Object.create(null);
      var maxEntryId = 0;

      Object.keys(rawDays).forEach(function (key: string) {
        var rawDay: Record<string, unknown> = STORE.isObject(rawDays[key]) ? rawDays[key] : {};
        var entries: unknown[] = Array.isArray(rawDay.entries) ? rawDay.entries : [];
        entries.forEach(function (entry: unknown) {
          if (!STORE.isObject(entry) || typeof entry.id !== 'string' || !entry.id) return;
          reservedEntryIds[entry.id] = true;
          var match = /^e(\d+)$/.exec(entry.id);
          if (match) maxEntryId = Math.max(maxEntryId, Number(match[1]));
        });
      });

      var requestedNextRaw = STORE.isObject(source.meta) ? source.meta.nextEntryId : null;
      var requestedNext = typeof requestedNextRaw === 'number' &&
        Number.isSafeInteger(requestedNextRaw) && requestedNextRaw > 0
        ? requestedNextRaw
        : 1;
      var nextEntryNumber = Math.max(requestedNext, maxEntryId + 1);

      function freshEntryId() {
        while (reservedEntryIds['e' + nextEntryNumber] || emittedEntryIds['e' + nextEntryNumber]) {
          nextEntryNumber += 1;
        }
        var id = 'e' + nextEntryNumber;
        nextEntryNumber += 1;
        emittedEntryIds[id] = true;
        return id;
      }

      Object.keys(rawDays).forEach(function (key: string) {
        if (!UTIL.isDayKey(key)) return;
        var rawDay: Record<string, unknown> = STORE.isObject(rawDays[key]) ? rawDays[key] : {};
        var day = STORE.emptyDay(key);
        var rawEntries: unknown[] = Array.isArray(rawDay.entries) ? rawDay.entries : [];

        var entries: Entry[] = [];
        rawEntries.forEach(function (rawEntry: unknown) {
          if (!STORE.isObject(rawEntry)) return;
          var text = UTIL.truncate(rawEntry.text, CONFIG.MAX_ENTRY);
          if (!text) return;

          var id = typeof rawEntry.id === 'string' && rawEntry.id && !emittedEntryIds[rawEntry.id]
            ? rawEntry.id
            : freshEntryId();
          emittedEntryIds[id] = true;
          var sourceName = rawEntry.source === 'advice' ? 'advice' : 'manual';

          entries.push({
            id: id,
            text: text,
            at: typeof rawEntry.at === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(rawEntry.at) ? rawEntry.at : '',
            source: sourceName,
            adviceId: sourceName === 'advice' && typeof rawEntry.adviceId === 'string' ? rawEntry.adviceId : ''
          });
        });
        day.entries = entries;

        var rawScore = rawDay.score;
        day.score = typeof rawScore === 'number' && Number.isInteger(rawScore) && rawScore >= 1 && rawScore <= 5
          ? rawScore
          : null;
        var rawCause = typeof rawDay.cause === 'string' ? rawDay.cause : '';
        day.cause = day.score !== null && day.score <= 2 && CONFIG.CAUSES.indexOf(rawCause) > -1 ? rawCause : '';
        var rawBlank = typeof rawDay.blank === 'string' ? rawDay.blank : '';
        day.blank = CONFIG.BLANK_REASONS.indexOf(rawBlank) > -1 ? rawBlank : '';
        day.sealed = rawDay.sealed === true;

        var rawAdvices: unknown[];
        if (Array.isArray(rawDay.advices)) rawAdvices = rawDay.advices;
        else if (STORE.isObject(rawDay.advice)) rawAdvices = [rawDay.advice];
        else rawAdvices = [];

        var advices: Advice[] = [];
        rawAdvices.forEach(function (rawAdvice: unknown, index: number) {
          if (!STORE.isObject(rawAdvice)) return;
          var datePart = key.replace(/-/g, '');
          var fallbackId = 'a-' + datePart + '-' + (index + 1);
          var id = typeof rawAdvice.id === 'string' && rawAdvice.id && !usedAdviceIds[rawAdvice.id]
            ? rawAdvice.id
            : fallbackId;
          var suffix = index + 1;
          while (usedAdviceIds[id]) {
            suffix += 1;
            id = 'a-' + datePart + '-' + suffix;
          }
          usedAdviceIds[id] = true;

          var rawState = typeof rawAdvice.state === 'string' ? rawAdvice.state : '';
          var state = rawState === 'pending' ? 'expired' : rawState;
          if (CONFIG.ADVICE_STATES.indexOf(state) === -1) state = 'expired';
          var text = UTIL.truncate(rawAdvice.text, 40);
          var rawRemind = typeof rawAdvice.remindDate === 'string' ? rawAdvice.remindDate : '';
          var remindDate = UTIL.isDayKey(rawRemind) ? rawRemind : '';
          if (state === 'accepted' && !remindDate) remindDate = UTIL.dayKey(UTIL.addDays(UTIL.parseDayKey(key), 1));
          var expireKey = state === 'accepted' && remindDate ? remindDate : key;

          var basis: string[] = [];
          if (Array.isArray(rawAdvice.basis)) {
            rawAdvice.basis.forEach(function (item: unknown) {
              if (UTIL.isDayKey(item)) basis.push(String(item));
            });
          }
          var rawSkip = typeof rawAdvice.skipReason === 'string' ? rawAdvice.skipReason : '';
          var skipReason = state === 'skipped' && rawSkip && CONFIG.SKIP_REASONS.indexOf(rawSkip) > -1 ? rawSkip : '';

          advices.push({
            id: id,
            text: text,
            action: UTIL.truncate(rawAdvice.action || text, 20),
            kind: rawAdvice.kind === 'content' ? 'content' : 'method',
            duration: typeof rawAdvice.duration === 'string' && rawAdvice.duration ? rawAdvice.duration : '15 分钟',
            success: typeof rawAdvice.success === 'string' && rawAdvice.success ? rawAdvice.success : '写完一行',
            reason: typeof rawAdvice.reason === 'string' ? rawAdvice.reason : '',
            basis: basis,
            anchor: typeof rawAdvice.anchor === 'string' && rawAdvice.anchor ? rawAdvice.anchor : 'fallback',
            tdsMarkNode: typeof rawAdvice.tdsMarkNode === 'string' ? rawAdvice.tdsMarkNode : '',
            state: state,
            remindDate: remindDate,
            expireAt: typeof rawAdvice.expireAt === 'string' && rawAdvice.expireAt
              ? rawAdvice.expireAt
              : UTIL.endOfDayISO(expireKey),
            skipReason: skipReason,
            doneEntryId: typeof rawAdvice.doneEntryId === 'string' ? rawAdvice.doneEntryId : '',
            createdAt: typeof rawAdvice.createdAt === 'string' ? rawAdvice.createdAt : ''
          });
        });
        day.advices = advices;

        clean.days[key] = day;
      });

      var rawWeeklies: Record<string, unknown> = STORE.isObject(source.weeklies) ? source.weeklies : {};
      Object.keys(rawWeeklies).forEach(function (key: string) {
        var weekly = rawWeeklies[key];
        if (!/^\d{4}-W\d{2}$/.test(key) || !STORE.isObject(weekly)) return;
        var will = weekly.will;
        if (typeof will === 'number' && Number.isInteger(will) && will >= 1 && will <= 3) {
          clean.weeklies[key] = { will: will };
        }
      });

      var settings: Record<string, unknown> = STORE.isObject(source.settings) ? source.settings : {};
      var themeIds = CONFIG.THEMES.map(function (theme) { return theme.id; });
      var themeId = typeof settings.theme === 'string' ? settings.theme : '';
      clean.settings.theme = themeIds.indexOf(themeId) > -1 ? themeId : 'warm';
      clean.settings.onboarded = settings.onboarded === true;
      clean.settings.sampleInjected = settings.sampleInjected === true;
      clean.settings.sampleDays = Array.isArray(settings.sampleDays)
        ? settings.sampleDays.filter(function (key: unknown, index: number, list: unknown[]) {
            return UTIL.isDayKey(key) && list.indexOf(key) === index;
          }).map(function (key: unknown) { return String(key); })
        : [];
      clean.settings.sampleWeeks = Array.isArray(settings.sampleWeeks)
        ? settings.sampleWeeks.filter(function (key: unknown, index: number, list: unknown[]) {
            return typeof key === 'string' && /^\d{4}-W\d{2}$/.test(key) && list.indexOf(key) === index;
          }).map(function (key: unknown) { return String(key); })
        : [];
      clean.settings.dismissed = Array.isArray(settings.dismissed)
        ? settings.dismissed.filter(function (id: unknown, index: number, list: unknown[]) {
            return typeof id === 'string' && !!id && list.indexOf(id) === index;
          }).map(function (id: unknown) { return String(id); })
        : [];
      clean.settings.modelKey = typeof settings.modelKey === 'string' ? settings.modelKey : '';
      clean.settings.modelName = typeof settings.modelName === 'string' ? settings.modelName.trim() : '';
      clean.settings.modelEndpoint = typeof settings.modelEndpoint === 'string' &&
        /^https?:\/\/\S+$/i.test(settings.modelEndpoint.trim()) ? settings.modelEndpoint.trim() : '';
      clean.settings.modelEnhance = settings.modelEnhance !== false;
      // 旧数据迁移：旧版存过 key 但没有 modelName → 视为「自己的模型 = 当初那个方舟 lite」
      if (clean.settings.modelKey && !clean.settings.modelName) clean.settings.modelName = CONFIG.LLM_MODEL;

      var rawGraph: Record<string, unknown> = STORE.isObject(source.graph) ? source.graph : {};
      var rawNodes: unknown[] = Array.isArray(rawGraph.nodes) ? rawGraph.nodes : [];
      var existingIds: Record<string, boolean> = {};
      var nodes: GraphNode[] = [];
      var maxGraphId = 0;
      rawNodes.forEach(function (raw: unknown, index: number) {
        if (!STORE.isObject(raw)) return;
        var id = typeof raw.id === 'string' && raw.id ? raw.id : '';
        if (!id || existingIds[id]) { id = 'gn-' + (index + 1); }
        existingIds[id] = true;
        var numMatch = /^\D+(\d+)$/.exec(id);
        if (numMatch) maxGraphId = Math.max(maxGraphId, Number(numMatch[1]));

        var parentId = typeof raw.parentId === 'string' ? raw.parentId : '';
        if (parentId && !existingIds[parentId]) {
          // 引用了不存在的 parentId：根节点处理（安全降级）
          parentId = '';
        }

        var text = UTIL.truncate(raw.text, 40);
        if (!text) return;

        var role: GraphRole = (raw.role === 'D' || raw.role === 'L') ? raw.role : 'S';
        if (parentId && role !== 'L') {
          // 有 parentId 的非 L 节点保持原样即可；L 必须指向 D
          // 校验留到 actions 层创建时处理，这里信任已有数据
        }
        var markRaw = typeof raw.mark === 'string' ? raw.mark : '';
        var mark: GraphMark = (markRaw === 'key' || markRaw === 'unmastered' || markRaw === 'mastered') ? markRaw : '';
        if (role !== 'D') mark = ''; // mark 只在 D 上

        var collapsed = raw.collapsed === true;

        nodes.push({
          id: id,
          parentId: parentId,
          text: text,
          role: role,
          mark: mark,
          collapsed: collapsed,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : ''
        });
      });

      // 二次校验：parentId 必须指向列表中存在的节点
      var validIds: Record<string, boolean> = {};
      nodes.forEach(function (n) { validIds[n.id] = true; });
      nodes.forEach(function (n) {
        if (n.parentId && !validIds[n.parentId]) n.parentId = '';
      });
      clean.graph.nodes = nodes;

      var rawMeta = STORE.isObject(source.meta) ? source.meta : {};
      var rawNextGraphId = typeof rawMeta.nextGraphId === 'number' && Number.isSafeInteger(rawMeta.nextGraphId) && rawMeta.nextGraphId > 0
        ? rawMeta.nextGraphId
        : maxGraphId + 1;
      clean.meta.nextEntryId = Math.max(nextEntryNumber, maxEntryId + 1);
      clean.meta.nextGraphId = Math.max(rawNextGraphId, maxGraphId + 1);
      return clean;
    },
    writeKey: function (key: string, value: string): boolean {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch (error) {
        return false;
      }
    },
    save: function (db: DB): boolean {
      return STORE.writeKey(CONFIG.STORAGE_KEY, JSON.stringify(db));
    },
    load: function (): { db: DB; notices: string[] } {
      var raw: string | null;
      try {
        raw = localStorage.getItem(CONFIG.STORAGE_KEY);
      } catch (error) {
        return {
          db: STORE.emptyDB(),
          notices: ['浏览器存储当前不可用，本次只能保留在页面内，先别关页面。']
        };
      }

      if (!raw) return { db: STORE.emptyDB(), notices: [] };

      var parsed: unknown;
      try {
        parsed = JSON.parse(raw);
        if (!STORE.isObject(parsed)) throw new Error('Invalid database root');
      } catch (error) {
        var backedUp = STORE.writeKey(CONFIG.BROKEN_KEY, raw);
        return {
          db: STORE.emptyDB(),
          notices: [backedUp
            ? '数据读不出来，原始内容已备份到 evolve-log.broken。'
            : '数据读不出来，浏览器也未能写入备份，先别关页面。']
        };
      }

      var clean = STORE.sanitize(parsed);
      var notices: string[] = [];
      if (JSON.stringify(parsed) !== JSON.stringify(clean)) {
        STORE.writeKey(CONFIG.PRE_CLEAN_KEY, raw);
        if (!STORE.save(clean)) notices.push(CONFIG.SAVE_FAIL_NOTICE);
      }
      return { db: clean, notices: notices };
    },
    sweep: function (db: DB, todayKey: string): { changed: boolean; futureDays: number } {
      var keys = Object.keys(db.days).sort();
      var changed = false;
      var adviceById: Record<string, Advice> = Object.create(null);
      var futureDays = 0;

      keys.forEach(function (key: string) {
        db.days[key].advices.forEach(function (advice: Advice) {
          adviceById[advice.id] = advice;
        });
      });

      keys.forEach(function (key: string) {
        // F2 · 未来日期只按数据问题处理：跳过那一天的建议过期，不阻断全局结算。
        // 时钟回退由 ACTIONS.settle 依会话内的「上次结算日」判断，这里不再用 maxDayKey 判死。
        if (key > todayKey) {
          futureDays += 1;
          return;
        }
        if (key === todayKey) return;
        db.days[key].advices.forEach(function (advice: Advice) {
          if (advice.state === 'offered') {
            advice.state = 'skipped';
            changed = true;
          } else if (advice.state === 'accepted' && advice.remindDate < todayKey) {
            advice.state = 'expired';
            changed = true;
          }
        });
      });

      var remainingDismissed = db.settings.dismissed.filter(function (id: string) {
        var advice = adviceById[id];
        return !advice || ['expired', 'done', 'skipped'].indexOf(advice.state) === -1;
      });
      if (remainingDismissed.length !== db.settings.dismissed.length) {
        db.settings.dismissed = remainingDismissed;
        changed = true;
      }
      return { changed: changed, futureDays: futureDays };
    },
    byteLength: function (text: unknown): number {
      return new Blob([String(text == null ? '' : text)]).size;
    },
    llmUsage: function (todayKey: string): number {
      var raw: string | null;
      try {
        raw = localStorage.getItem(CONFIG.LLM_KEY);
      } catch (error) {
        return 0;
      }
      if (!raw) return 0;
      var parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        return 0;
      }
      if (!STORE.isObject(parsed) || parsed.date !== todayKey) return 0;
      var count = parsed.count;
      return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : 0;
    },
    llmConsume: function (todayKey: string): { ok: boolean; used: number } {
      // 不限制调用次数：仅尽力记录当天调用次数，写盘失败也不拦截请求
      var used = STORE.llmUsage(todayKey);
      STORE.writeKey(CONFIG.LLM_KEY, JSON.stringify({ date: todayKey, count: used + 1 }));
      return { ok: true, used: used + 1 };
    },
    exportText: function (db: DB): string {
      var copy: DB = JSON.parse(JSON.stringify(db));
      copy.settings = copy.settings || STORE.emptyDB().settings;
      copy.settings.modelKey = '';
      return JSON.stringify(copy, null, 2);
    },
    parseImport: function (text: unknown): { ok: boolean; db?: DB; error?: string; sourceVersion?: number } {
      if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '这里没有可导入的 JSON 内容。' };
      if (STORE.byteLength(text) > CONFIG.IMPORT_LIMIT) return { ok: false, error: '内容超过 10 MB，没有导入。' };
      var parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (error) {
        return { ok: false, error: '这份内容不是合法的 JSON，现有数据没有改动。' };
      }
      if (!STORE.isObject(parsed) ||
          !Object.prototype.hasOwnProperty.call(parsed, 'version') ||
          !Object.prototype.hasOwnProperty.call(parsed, 'days') ||
          !STORE.isObject(parsed.days)) {
        return { ok: false, error: '这不是 Evolve Log 的数据文件，现有数据没有改动。' };
      }
      var rawDays = parsed.days;
      var keys = Object.keys(rawDays);
      for (var i = 0; i < keys.length; i += 1) {
        if (!UTIL.isDayKey(keys[i])) return { ok: false, error: '数据里有无法识别的日期，现有数据没有改动。' };
      }
      // R4 · version 必须在 sanitize 之前读出来：sanitize 用 emptyDB() 做骨架会把 version 重置成当前版本
      var sourceVersion = Number(parsed.version);
      if (!Number.isFinite(sourceVersion)) {
        return { ok: false, error: '这份数据的版本号读不出来，现有数据没有改动。' };
      }
      if (sourceVersion > CONFIG.VERSION) {
        return {
          ok: false,
          error: '这份数据来自更新的版本（v' + String(parsed.version) + '），当前是 v' + CONFIG.VERSION + '，导入会丢字段'
        };
      }
      try {
        return { ok: true, db: STORE.sanitize(parsed), sourceVersion: sourceVersion };
      } catch (error) {
        return { ok: false, error: '这份数据无法清理，现有数据没有改动。' };
      }
    }
  };
