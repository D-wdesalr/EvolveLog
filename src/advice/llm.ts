// LLM · 提示词、请求、解析校验与降级；规则轨始终是 baseline
// 由 legacy/index.legacy.html 的 S7 段平移而来
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { ENGINE } from '@/advice/engine'
import type { Advice, DB, Entry, Signal } from '@/domain/types'

/** 模型输出校验后、尚未落库的建议草稿 */
interface AdviceDraft {
  text: string
  action: string
  kind: string
  duration: string
  success: string
  reason: string
  basis: string[]
}

/** 单次请求的结果：只描述网络与解析，不带业务语义 */
interface SendResult {
  ok: boolean
  error?: string
  status?: number
  retryable?: boolean
  content?: string
}

/** 底层 POST JSON 的结果 */
interface PostResult {
  ok: boolean
  status?: number
  data?: unknown
  error?: string
  retryable?: boolean
}

/** 「自己接模型」的配置 */
interface CustomModel {
  modelName: string
  modelKey: string
  endpoint: string
}

/** LLM.run 的结果：model / local / skip 三种状态 */
interface RunResult {
  status: string
  reason?: string
  advices?: Advice[]
}


export const LLM = {
    recentAdviceTexts: function (db: DB, key: string): string[] {
      var base = UTIL.parseDayKey(key);
      var texts: string[] = [];
      for (var i = 7; i >= 1; i -= 1) {
        var day = db.days[UTIL.dayKey(UTIL.addDays(base, -i))];
        if (!day) continue;
        day.advices.forEach(function (advice: Advice) {
          if (advice.text) texts.push(advice.text);
        });
      }
      return texts;
    },
    prompt: function (db: DB, key: string): string {
      var day = db.days[key];
      if (!day) return '';
      var lines = [
        '你是一个学习日志分析器。用户给你当天的日志（若干条记录、一个 1–5 的自评分、可选的归因），以及最近 7 天的摘要（如果存在）。',
        '只输出 2-3 条明天可以执行的建议，JSON 数组，每条含 text / action / kind / duration / success / reason / basis。',
        '',
        '要求：',
        '- 只给 2-3 条；数组之外不要输出任何字符；不要说"还可以再来一批"',
        '- 按值得做的程度排序，第一条是明天最值得做的那条',
        '- 陈述句，不用疑问句，不要出现"要不要""可以吗"',
        '- text ≤40 字；action 是能直接落成一条日志的动作，≤20 字，必须是 text 里那件事本身',
        '- kind 只能是 method（怎么学）或 content（学什么）',
        '- duration 写成"10 分钟"这样的形式；success 写清什么算成功（≤20 字）',
        '- reason 必须提到卡点、时段或归因中的至少一个',
        '- basis 是引用到的日期数组，格式 YYYY-MM-DD，必须来自下面给出的记录',
        '- 不要说教，不要评价人格；不要出现这些词：加油、坚持、自律、懒、天赋、你应该、建议你、不妨、相信你、一定能',
        '- 必须引用日志里的具体线索（卡点、时段、归因）',
        '- 线索不足时给一条通用的最小动作，不要编造',
        '- 只用给定的字段，不要复述 score',
        '',
        '【今天】' + key
      ];
      lines.push('【当天记录】');
      if (day.entries.length) {
        day.entries.forEach(function (entry: Entry) {
          lines.push('- ' + (entry.at ? entry.at + ' ' : '') + entry.text);
        });
      } else {
        lines.push('- 今天没有记录');
      }
      lines.push('【当天自评】' + (day.score === null ? '未打分' : day.score + ' 分'));
      if (day.cause) lines.push('【当天归因】' + day.cause);

      var base = UTIL.parseDayKey(key);
      var summary: string[] = [];
      for (var i = 7; i >= 1; i -= 1) {
        var pastKey = UTIL.dayKey(UTIL.addDays(base, -i));
        var past = db.days[pastKey];
        if (!past) continue;
        if (!past.entries.length && past.score === null) continue;
        var parts = [
          UTIL.monthDay(pastKey) + '：' +
          (past.entries.length ? past.entries.length + ' 条' : '没写') +
          (past.score === null ? '' : ' · ' + past.score + ' 分') +
          (past.cause ? ' · 归因「' + past.cause + '」' : '')
        ];
        var texts = past.entries.slice(0, 4).map(function (entry) { return entry.text; });
        if (texts.length) parts.push('记录：' + texts.join(' / '));
        summary.push(parts.join('；'));
      }
      lines.push('【最近 7 天摘要】');
      lines.push(summary.length ? summary.join('\n') : '没有更多记录。');
      return lines.join('\n');
    },
    stripFences: function (content: unknown): string {
      var text = String(content == null ? '' : content).trim();
      if (text.indexOf('```') !== 0) return text;
      text = text.replace(/^```[a-zA-Z]*\s*/, '');
      var end = text.lastIndexOf('```');
      if (end > -1) text = text.slice(0, end);
      return text.trim();
    },
    normalizeKind: function (kind: unknown): string {
      if (kind === 'method' || kind === '怎么学' || kind === '方法') return 'method';
      if (kind === 'content' || kind === '学什么' || kind === '内容') return 'content';
      return '';
    },
    hasReasonClue: function (db: DB, sig: Signal, reason: string): boolean {
      if (/(卡点|卡住|难点|堵点|时段|时间|归因)/.test(reason)) return true;
      if (/[0-9]{1,2}\s*[:：]\s*[0-9]{2}/.test(reason)) return true;
      if (/[0-9]{1,2}\s*点/.test(reason)) return true;
      if (sig.cause && reason.indexOf(sig.cause) > -1) return true;
      if (sig.point && reason.indexOf(sig.point) > -1) return true;
      var day = db.days[sig.key];
      if (!day || !day.entries) return false;
      return day.entries.some(function (entry: Entry) {
        var chars = Array.from(UTIL.stripNoise(entry.text));
        for (var i = 0; i + 4 <= chars.length; i += 1) {
          if (reason.indexOf(chars.slice(i, i + 4).join('')) > -1) return true;
        }
        return false;
      });
    },
    normalizeItem: function (db: DB, sig: Signal, raw: unknown): AdviceDraft | null {
      if (!STORE.isObject(raw)) return null;
      if (typeof raw.text !== 'string') return null;
      var text = raw.text.trim();
      if (!text || UTIL.charCount(text) > 40) return null;
      if (/[?？]/.test(text)) return null;
      if (/要不要|可以吗/.test(text)) return null;
      if (CONFIG.BANNED_WORDS.some(function (word) { return text.indexOf(word) > -1; })) return null;

      var action = '';
      if (typeof raw.action === 'string') action = raw.action.trim();
      else if (raw.action != null) return null;
      if (!action) action = UTIL.truncate(text, 20);
      if (!action || UTIL.charCount(action) > 20) return null;
      if (CONFIG.BANNED_WORDS.some(function (word) { return action.indexOf(word) > -1; })) return null;

      var kind = LLM.normalizeKind(raw.kind);
      if (!kind) return null;

      if (typeof raw.duration !== 'string') return null;
      var duration = raw.duration.trim();
      if (!duration || !/(分钟|小时)/.test(duration)) return null;

      if (typeof raw.success !== 'string') return null;
      var success = raw.success.trim();
      if (!success || UTIL.charCount(success) > 20) return null;

      if (typeof raw.reason !== 'string') return null;
      var reason = raw.reason.trim();
      if (!reason || !LLM.hasReasonClue(db, sig, reason)) return null;

      var rawBasis: unknown[] = Array.isArray(raw.basis) ? raw.basis : [];
      var basis: string[] = [];
      rawBasis.forEach(function (item: unknown) {
        if (typeof item !== 'string' || !UTIL.isDayKey(item)) return;
        if (item > sig.key) return;
        if (!db.days[item]) return;
        if (basis.indexOf(item) === -1) basis.push(item);
      });
      if (!basis.length) return null;

      return {
        text: text,
        action: action,
        kind: kind,
        duration: duration,
        success: success,
        reason: reason,
        basis: basis.sort()
      };
    },
    validate: function (db: DB, key: string, content: unknown): { ok: boolean; reason?: string; advices?: Advice[] } {
      var text = LLM.stripFences(content);
      if (!text) return { ok: false, reason: 'empty' };
      var raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch (error) {
        return { ok: false, reason: 'json' };
      }
      if (!Array.isArray(raw)) return { ok: false, reason: 'array' };
      var items: unknown[] = raw;
      if (items.length < CONFIG.LLM_MIN_ADVICE) return { ok: false, reason: 'count' };
      if (items.length > CONFIG.LLM_MAX_ADVICE) items = items.slice(0, CONFIG.LLM_MAX_ADVICE);

      var sig = ENGINE.signals(db, key);
      var recentTexts = LLM.recentAdviceTexts(db, key);
      var picked: AdviceDraft[] = [];
      var pickedTexts: string[] = [];
      var actions: Record<string, boolean> = Object.create(null);
      var pointUses = 0;

      items.forEach(function (item) {
        var advice = LLM.normalizeItem(db, sig, item);
        if (!advice) return;
        if (actions[advice.action]) return;
        if (ENGINE.tooSimilar(advice.text, recentTexts)) return;
        if (ENGINE.tooSimilar(advice.text, pickedTexts)) return;
        var usesPoint = !!sig.point && (advice.text.indexOf(sig.point) > -1 || advice.action.indexOf(sig.point) > -1);
        if (usesPoint && pointUses >= 2) return;
        picked.push(advice);
        pickedTexts.push(advice.text);
        actions[advice.action] = true;
        if (usesPoint) pointUses += 1;
      });

      if (picked.length < CONFIG.LLM_MIN_ADVICE) return { ok: false, reason: 'quality' };

      var datePart = key.replace(/-/g, '');
      var advices = picked.map(function (item, index): Advice {
        return {
          id: 'a-' + datePart + '-' + (index + 1),
          text: item.text,
          action: item.action,
          kind: item.kind,
          duration: item.duration,
          success: item.success,
          reason: item.reason,
          basis: item.basis,
          anchor: 'model',
          state: 'offered',
          remindDate: '',
          expireAt: UTIL.endOfDayISO(key),
          skipReason: '',
          doneEntryId: '',
          createdAt: ''
        };
      });
      return { ok: true, advices: advices };
    },
    readContent: function (data: unknown): string {
      if (!STORE.isObject(data)) return '';
      var choices: unknown[] = Array.isArray(data.choices) ? data.choices : [];
      var first = choices.length ? choices[0] : null;
      var message = STORE.isObject(first) ? first.message : null;
      var content: unknown = STORE.isObject(message) ? message.content : '';
      if (Array.isArray(content)) {
        content = content.map(function (part: unknown) {
          if (typeof part === 'string') return part;
          return STORE.isObject(part) && typeof part.text === 'string' ? part.text : '';
        }).join('');
      }
      return typeof content === 'string' ? content : '';
    },
    postJson: function (url: string, headers: Record<string, string>, body: string): Promise<PostResult> {
      return new Promise(function (resolve) {
        var settled = false;
        var timer: number | null = null;
        var controller: AbortController | null = null;
        function finish(result: PostResult) {
          if (settled) return;
          settled = true;
          if (timer !== null) window.clearTimeout(timer);
          resolve(result);
        }
        if (typeof window.fetch !== 'function') {
          finish({ ok: false, error: 'fetch', retryable: false });
          return;
        }
        if (typeof AbortController === 'function') controller = new AbortController();
        timer = window.setTimeout(function () {
          if (controller) {
            try { controller.abort(); } catch (error) { /* 忽略中断异常 */ }
          }
          finish({ ok: false, error: 'timeout', retryable: true });
        }, CONFIG.LLM_TIMEOUT);

        var options: RequestInit = {
          method: 'POST',
          headers: headers,
          body: body
        };
        if (controller) options.signal = controller.signal;

        var call: Promise<Response>;
        try {
          call = window.fetch(url, options);
        } catch (error) {
          finish({ ok: false, error: 'network', retryable: true });
          return;
        }
        Promise.resolve(call).then(function (response) {
          var status = response && typeof response.status === 'number' ? response.status : 0;
          if (!response || response.ok === false || status >= 400) {
            finish({ ok: false, error: 'http', status: status, retryable: status >= 500 });
            return;
          }
          var jsonCall: Promise<unknown>;
          try {
            jsonCall = response.json();
          } catch (error) {
            finish({ ok: false, error: 'parse', retryable: false });
            return;
          }
          Promise.resolve(jsonCall).then(function (data) {
            finish({ ok: true, status: status, data: data });
          }, function () {
            finish({ ok: false, error: 'parse', status: status, retryable: false });
          });
        }, function () {
          finish({ ok: false, error: 'network', retryable: true });
        });
      });
    },
    sendProxy: function (prompt: string): Promise<SendResult> {
      var headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (CONFIG.LLM_PROXY_TOKEN) headers['X-App-Token'] = CONFIG.LLM_PROXY_TOKEN;
      return LLM.postJson(CONFIG.LLM_PROXY_ENDPOINT, headers, JSON.stringify({ prompt: prompt })).then(function (result): SendResult {
        // 主备切换在代理内部完成，前端不再重试
        if (!result.ok) return { ok: false, error: 'proxy', status: result.status, retryable: false };
        if (!STORE.isObject(result.data) || result.data.ok !== true) {
          return { ok: false, error: 'proxy', status: result.status, retryable: false };
        }
        var content: unknown = result.data.content;
        return { ok: true, content: typeof content === 'string' ? content : '' };
      });
    },
    sendCustom: function (prompt: string, custom: CustomModel): Promise<SendResult> {
      var payload: Record<string, unknown> = {
        model: custom.modelName,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_tokens: custom.endpoint ? 2000 : 1200
      };
      // 走默认方舟地址时沿用 thinking:disabled；其他 OpenAI 兼容地址不带该字段
      if (!custom.endpoint) payload.thinking = { type: 'disabled' };
      var headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + custom.modelKey
      };
      var url = custom.endpoint || CONFIG.LLM_ENDPOINT;
      return LLM.postJson(url, headers, JSON.stringify(payload)).then(function (result): SendResult {
        if (!result.ok) {
          return { ok: false, error: result.error, status: result.status, retryable: result.retryable };
        }
        if (STORE.isObject(result.data) && result.data.error) {
          return { ok: false, error: 'api', status: result.status, retryable: false };
        }
        return { ok: true, content: LLM.readContent(result.data) };
      });
    },
    run: function (db: DB, key: string): Promise<RunResult> {
      var enhance = db.settings.modelEnhance !== false;
      var custom: CustomModel = {
        modelName: String(db.settings.modelName == null ? '' : db.settings.modelName).trim(),
        modelKey: String(db.settings.modelKey == null ? '' : db.settings.modelKey).trim(),
        endpoint: String(db.settings.modelEndpoint == null ? '' : db.settings.modelEndpoint).trim()
      };
      var customReady = !!custom.modelName && !!custom.modelKey;
      var useProxy = !!CONFIG.LLM_PROXY_ENDPOINT;
      if (!enhance || (!customReady && !useProxy)) return Promise.resolve({ status: 'skip', reason: 'nokey' });
      var prompt = LLM.prompt(db, key);
      if (!prompt) return Promise.resolve({ status: 'skip', reason: 'day' });

      function attempt(round: number): Promise<RunResult> {
        STORE.llmConsume(UTIL.today());
        var send = customReady ? LLM.sendCustom(prompt, custom) : LLM.sendProxy(prompt);
        return send.then(function (result) {
          if (!result.ok) {
            if (result.retryable && round === 0) return attempt(1);
            return { status: 'local', reason: result.error };
          }
          var parsed = LLM.validate(db, key, result.content);
          if (!parsed.ok) return { status: 'local', reason: parsed.reason };
          return { status: 'model', advices: parsed.advices };
        });
      }
      return attempt(0);
    }
  };
