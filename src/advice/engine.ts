// ENGINE · 只读 db 与日期，返回 2 条建议，不碰 DOM、不写库、不取当前时间
// 由 legacy/index.legacy.html 的 S6 段平移而来
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { GRAPH } from '@/advice/derive'
import type { Advice, CardDef, DB, Entry, Signal } from '@/domain/types'


export const ENGINE = {
    tooSimilar: function (text: string, list: string[] | null | undefined): boolean {
      return (list || []).some(function (other) {
        return UTIL.similarity(text, other) >= 0.7;
      });
    },
    signals: function (db: DB, key: string): Signal {
      var day = db.days[key];
      var base = UTIL.parseDayKey(key);
      var priorKeys: string[] = [];
      var i: number;
      for (i = 6; i >= 1; i -= 1) priorKeys.push(UTIL.dayKey(UTIL.addDays(base, -i)));

      var priorTexts: string[] = [];
      var priorDates: string[] = [];
      priorKeys.forEach(function (dayKey) {
        var item = db.days[dayKey];
        if (!item) return;
        item.entries.forEach(function (entry: Entry) {
          priorTexts.push(UTIL.stripNoise(entry.text));
          priorDates.push(dayKey);
        });
      });

      var lowDays = 0;
      var windowKeys = priorKeys.concat([key]);
      windowKeys.forEach(function (dayKey) {
        var item = db.days[dayKey];
        if (item && item.score !== null && item.score <= 2) lowDays += 1;
      });

      var point = '';
      var pointCount = 0;
      var pointDates: string[] = [];
      var lastEntry = day.entries.length ? day.entries[day.entries.length - 1] : null;
      if (lastEntry) {
        var lastChars = Array.from(UTIL.stripNoise(lastEntry.text));
        for (var len = Math.min(6, lastChars.length); len >= 3; len -= 1) {
          var candidate = lastChars.slice(-len).join('');
          if (CONFIG.STOP_WORDS.indexOf(candidate) > -1) continue;
          var hits = 0;
          var dates: string[] = [];
          priorTexts.forEach(function (text, index) {
            if (text.indexOf(candidate) === -1) return;
            hits += 1;
            if (dates.indexOf(priorDates[index]) === -1) dates.push(priorDates[index]);
          });
          if (hits > 0) {
            point = candidate;
            pointCount = hits;
            pointDates = dates.sort();
            break;
          }
        }
      }

      var recentKeys: string[] = [];
      for (i = 2; i >= 0; i -= 1) recentKeys.push(UTIL.dayKey(UTIL.addDays(base, -i)));
      var recentEntries: Entry[] = [];
      var outputSeen = false;
      recentKeys.forEach(function (dayKey) {
        var item = db.days[dayKey];
        if (!item) return;
        item.entries.forEach(function (entry) {
          recentEntries.push(entry);
          if (CONFIG.OUTPUT_WORDS.some(function (word) { return entry.text.indexOf(word) > -1; })) {
            outputSeen = true;
          }
        });
      });

      var lateCount = 0;
      day.entries.forEach(function (entry: Entry) {
        var hour = parseInt(String(entry.at).split(':')[0], 10);
        if (hour >= 23) lateCount += 1;
      });

      var recentAdviceTexts: string[] = [];
      windowKeys.forEach(function (dayKey) {
        var item = db.days[dayKey];
        if (!item) return;
        item.advices.forEach(function (advice: Advice) {
          if (advice.text) recentAdviceTexts.push(advice.text);
        });
      });

      return {
        key: key,
        score: day.score,
        cause: day.cause,
        point: point,
        pointCount: pointCount,
        pointDates: pointDates,
        lowDays: lowDays,
        lateCount: lateCount,
        late: day.entries.length >= 2 && lateCount * 2 > day.entries.length,
        inputOnly: recentEntries.length >= 3 && !outputSeen,
        recentDates: recentKeys.filter(function (dayKey) {
          var item = db.days[dayKey];
          return item && item.entries.length > 0;
        }),
        recentAdviceTexts: recentAdviceTexts,
        tds: GRAPH.adviceSignals(db, key)
      };
    },
    card: function (config: CardDef): CardDef {
      return {
        anchor: config.anchor,
        kind: config.kind,
        priority: config.priority,
        usePoint: config.usePoint === true,
        nodeId: config.nodeId,
        when: config.when,
        text: config.text,
        action: config.action,
        duration: config.duration,
        success: config.success,
        reason: config.reason,
        basis: config.basis
      };
    },
    cards: function (): CardDef[] {
      var causeReason = function (sig: Signal) {
        return '今天的分是 ' + sig.score + '，归因是「' + sig.cause + '」';
      };
      return [
        // ===== 10.5 TDS 推进建议：5 张 TDS 参照卡排在最前；图里没有节点时不会触发 =====
        ENGINE.card({
          anchor: 'tds-maybe', kind: 'content', priority: 0,
          when: function (sig) { return !!(sig.tds && sig.tds.maybe); },
          nodeId: function (sig) { return sig.tds && sig.tds.maybe ? sig.tds.maybe.node.id : ''; },
          text: function (sig) {
            var mb = sig.tds!.maybe!;
            if (mb.next) return '「' + GRAPH.short(mb.node.text, 8) + '」可能学完了，去学下一格「' + GRAPH.short(mb.next.text, 8) + '」';
            return '「' + GRAPH.short(mb.node.text, 8) + '」可能学完了，可以把它标成已掌握';
          },
          action: function (sig) {
            var mb = sig.tds!.maybe!;
            return mb.next ? '学「' + GRAPH.short(mb.next.text, 8) + '」' : '标成已掌握';
          },
          duration: '25 分钟',
          success: '能合上书讲清这一格',
          reason: function (sig) {
            var mb = sig.tds!.maybe!, why;
            if (mb.term && mb.term !== mb.node.text) why = '今天写到了「' + mb.term + '」，系统判断「' + mb.node.text + '」这一格可能学完了';
            else why = '今天写到了「' + mb.node.text + '」，系统判断这一格可能学完了';
            if (mb.next) {
              why += '；同属「' + (mb.parent ? mb.parent.text : '根') + '」的下一格是「' + mb.next.text + '」';
              if (mb.nextLs.length) why += '，它下面有细项：' + mb.nextLs.map(function (l) { return l.text; }).join('、');
            } else {
              why += '；接受后这一格记为已掌握';
            }
            return why;
          },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'tds-next', kind: 'content', priority: 0,
          when: function (sig) { return !!(sig.tds && sig.tds.next); },
          text: function (sig) {
            var nx = sig.tds!.next!;
            if (nx.toLs.length) return '下一格学「' + GRAPH.short(nx.to.text, 8) + '」，先点名细项「' + GRAPH.short(nx.toLs[0].text, 8) + '」';
            return '「' + GRAPH.short(nx.from.text, 8) + '」已掌握，下一格学「' + GRAPH.short(nx.to.text, 8) + '」';
          },
          action: function (sig) { return '学「' + GRAPH.short(sig.tds!.next!.to.text, 8) + '」'; },
          duration: '25 分钟',
          success: '学完并写一行记录',
          reason: function (sig) {
            var nx = sig.tds!.next!;
            var why = '「' + nx.from.text + '」已掌握，同属「' + (nx.parent ? nx.parent.text : '根') + '」的下一格是「' + nx.to.text + '」';
            if (nx.toLs.length) why += '，它下面有细项：' + nx.toLs.map(function (l) { return l.text; }).join('、');
            return why;
          },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'tds-unmastered', kind: 'method', priority: 0,
          when: function (sig) { return !!(sig.tds && sig.tds.unmastered); },
          text: function (sig) {
            var u = sig.tds!.unmastered!;
            if (u.ls.length) return '回到「' + GRAPH.short(u.node.text, 8) + '」，先过一遍它的细项「' + GRAPH.short(u.ls[0].text, 8) + '」';
            return '回到「' + GRAPH.short(u.node.text, 8) + '」，只做前 15 分钟那一步';
          },
          action: function (sig) {
            var u = sig.tds!.unmastered!;
            return u.ls.length ? '先过「' + GRAPH.short(u.ls[0].text, 8) + '」' : '回到「' + GRAPH.short(u.node.text, 8) + '」';
          },
          duration: '15 分钟',
          success: '过完一遍并写一行',
          reason: function (sig) {
            var u = sig.tds!.unmastered!;
            return '「' + u.node.text + '」标了「未掌握」' + (u.ls.length ? '，它下面有细项：' + u.ls.map(function (l) { return l.text; }).join('、') : '');
          },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'tds-key', kind: 'method', priority: 0,
          when: function (sig) { return !!(sig.tds && sig.tds.key); },
          text: function (sig) {
            var k = sig.tds!.key!;
            if (k.ls.length) return '「' + GRAPH.short(k.node.text, 8) + '」是重点，先点名细项「' + GRAPH.short(k.ls[0].text, 8) + '」';
            return '把「' + GRAPH.short(k.node.text, 8) + '」拆得更细，拆到今天能动手的一格';
          },
          action: function (sig) { return '拆细「' + GRAPH.short(sig.tds!.key!.node.text, 8) + '」'; },
          duration: '15 分钟',
          success: '拆出能动手的一格',
          reason: function (sig) {
            var k = sig.tds!.key!;
            return '「' + k.node.text + '」标了「重点」' + (k.ls.length ? '，它下面有细项：' + k.ls.map(function (l) { return l.text; }).join('、') : '，可以再拆出它的细项 L');
          },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'tds-climb', kind: 'content', priority: 0,
          when: function (sig) { return !!(sig.tds && sig.tds.climb); },
          text: function (sig) {
            var c = sig.tds!.climb!;
            return '「' + GRAPH.short(c.done.text, 8) + '」下的 D 都掌握了，下一站「' + GRAPH.short(c.target.text, 8) + '」';
          },
          action: function (sig) { return '学「' + GRAPH.short(sig.tds!.climb!.target.text, 8) + '」'; },
          duration: '25 分钟',
          success: '学完并写一行记录',
          reason: function (sig) {
            var c = sig.tds!.climb!;
            return '「' + c.done.text + '」下的 D 都已掌握，往上一层轮到「' + c.area.text + '」里的「' + c.target.text + '」';
          },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'point', kind: 'method', priority: 1, usePoint: true,
          when: function (sig) { return !!sig.point; },
          text: function (sig) { return '回到「' + sig.point + '」，只做前 10 分钟那一步，结束写一行结论'; },
          action: function (sig) { return sig.point + '只做10分钟'; },
          duration: '10 分钟',
          success: '写完那一行结论',
          reason: function (sig) { return '同一个卡点在过去 7 天出现过 ' + sig.pointCount + ' 次'; },
          basis: function (sig) { return sig.pointDates; }
        }),
        ENGINE.card({
          anchor: 'point', kind: 'content', priority: 2, usePoint: true,
          when: function (sig) { return !!sig.point && sig.lowDays >= 2; },
          text: function (sig) { return '退到「' + sig.point + '」的上一步，只做一个最小动作'; },
          action: function (sig) { return '退到' + sig.point + '上一步'; },
          duration: '15 分钟',
          success: '那一步能独立跑通',
          reason: function (sig) { return '同一个卡点在过去 7 天出现过 ' + sig.pointCount + ' 次'; },
          basis: function (sig) { return sig.pointDates; }
        }),
        ENGINE.card({
          anchor: 'direction', kind: 'method', priority: 3,
          when: function (sig) { return sig.cause === '方向偏了'; },
          text: function () { return '先在纸上写清这次做到什么程度，只留一行'; },
          action: function () { return '纸上写清这次做到哪'; },
          duration: '10 分钟',
          success: '纸上有一行明确边界',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'direction', kind: 'content', priority: 4,
          when: function (sig) { return sig.cause === '方向偏了'; },
          text: function () { return '这次只做到会用，源码留到真要改它的时候'; },
          action: function () { return '这次只做到会用'; },
          duration: '20 分钟',
          success: '能跑通一个现成例子',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'difficulty', kind: 'method', priority: 3,
          when: function (sig) { return sig.cause === '难度卡住'; },
          text: function (sig) { return '把「' + (sig.point || '这处卡点') + '」拆成三个 10 分钟小步，每步结束写一行'; },
          action: function (sig) { return (sig.point || '这处卡点') + '拆成三个10分钟'; },
          duration: '30 分钟',
          success: '三行都写完',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'difficulty', kind: 'content', priority: 4,
          when: function (sig) { return sig.cause === '难度卡住'; },
          text: function () { return '回到上一个还能跟得上的地方，只做一个动作'; },
          action: function () { return '回到上一个能跟上的地方'; },
          duration: '15 分钟',
          success: '那个动作能复现',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'state', kind: 'method', priority: 3,
          when: function (sig) { return sig.cause === '状态不佳'; },
          text: function () { return '把单次时长缩到 15 分钟，换到上午去做'; },
          action: function () { return '上午做15分钟'; },
          duration: '15 分钟',
          success: '上午能坐下来一次',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'state', kind: 'content', priority: 4,
          when: function (sig) { return sig.cause === '状态不佳'; },
          text: function () { return '今天只留最容易启动的一件事，做完就停'; },
          action: function () { return '只做最容易那件'; },
          duration: '10 分钟',
          success: '那件事启动了',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'explore', kind: 'method', priority: 3,
          when: function (sig) { return sig.cause === '在探索'; },
          text: function () { return '给这次的探索设 20 分钟时间盒，结束写一句探到哪了'; },
          action: function () { return '探索20分钟'; },
          duration: '20 分钟',
          success: '写下那句「探到哪了」',
          reason: causeReason,
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'output', kind: 'content', priority: 5,
          when: function (sig) { return sig.inputOnly; },
          text: function () { return '做一次输出：讲给一个人听，或写三句话发出去'; },
          action: function () { return '讲给一个人听'; },
          duration: '25 分钟',
          success: '讲完或发出去了',
          reason: function () { return '这几天只有输入，没有输出'; },
          basis: function (sig) { return sig.recentDates; }
        }),
        ENGINE.card({
          anchor: 'late', kind: 'method', priority: 6,
          when: function (sig) { return sig.late; },
          text: function () { return '把这件事挪到上午做 20 分钟，晚上不碰'; },
          action: function () { return '挪到上午20分钟'; },
          duration: '20 分钟',
          success: '上午做完那 20 分钟',
          reason: function () { return '今天一半以上的记录写在 23 点后'; },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'push', kind: 'content', priority: 6,
          when: function (sig) { return sig.score !== null && sig.score >= 4; },
          text: function () { return '可以往前推一格：把今天那段再走一步'; },
          action: function () { return '再往前一格'; },
          duration: '20 分钟',
          success: '比今天多走一格',
          reason: function (sig) { return '今天给到 ' + sig.score + ' 分，可以往前推一格'; },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'steady', kind: 'content', priority: 7,
          when: function (sig) { return sig.score === 3 && !sig.cause; },
          text: function () { return '今天推进的那件，明天再走一小步'; },
          action: function () { return '再走一小步'; },
          duration: '15 分钟',
          success: '走完那一小步',
          reason: function (sig) { return '今天给到 ' + sig.score + ' 分，同一件事可以接着走'; },
          basis: function (sig) { return [sig.key]; }
        }),
        ENGINE.card({
          anchor: 'fallback', kind: 'method', priority: 9,
          when: function () { return true; },
          text: function () { return '挑最近一处卡点，只做 15 分钟，结束写一行'; },
          action: function () { return '挑一处卡点15分钟'; },
          duration: '15 分钟',
          success: '写完那一行',
          reason: function () { return '今天线索不多'; },
          basis: function (sig) { return [sig.key]; }
        })
      ];
    },
    make: function (card: CardDef, sig: Signal): Advice | null {
      var advice: Advice = {
        id: '',
        text: card.text(sig),
        action: card.action(sig),
        kind: card.kind,
        duration: card.duration,
        success: card.success,
        reason: card.reason(sig),
        basis: (card.basis ? card.basis(sig) : [sig.key]).filter(UTIL.isDayKey),
        anchor: card.anchor,
        tdsMarkNode: (card.anchor === 'tds-maybe' && typeof card.nodeId === 'function') ? card.nodeId(sig) : '',
        state: 'offered',
        remindDate: '',
        expireAt: UTIL.endOfDayISO(sig.key),
        skipReason: '',
        doneEntryId: '',
        createdAt: ''
      };
      if (!advice.basis.length) advice.basis = [sig.key];
      if (UTIL.charCount(advice.text) > 40) return null;
      if (UTIL.charCount(advice.action) > 20) return null;
      if (/[?？]/.test(advice.text)) return null;
      if (CONFIG.BANNED_WORDS.some(function (word) { return advice.text.indexOf(word) > -1; })) return null;
      if (!advice.duration || !advice.success) return null;
      return advice;
    },
    build: function (db: DB, key: string): Advice[] {
      var day = db.days[key];
      if (!day || !day.entries.length) return [];
      var sig = ENGINE.signals(db, key);
      var picked: Advice[] = [];
      var actions: Record<string, boolean> = Object.create(null);
      var pickedTexts: string[] = [];
      var pointUses = 0;

      ENGINE.cards().forEach(function (card) {
        if (picked.length >= CONFIG.ADVICE_TARGET) return;
        if (card.usePoint && pointUses >= 2) return;
        if (!card.when || !card.when(sig)) return;
        var advice = ENGINE.make(card, sig);
        if (!advice) return;
        if (actions[advice.action]) return;
        if (ENGINE.tooSimilar(advice.text, sig.recentAdviceTexts)) return;
        if (ENGINE.tooSimilar(advice.text, pickedTexts)) return;
        picked.push(advice);
        pickedTexts.push(advice.text);
        actions[advice.action] = true;
        if (card.usePoint) pointUses += 1;
      });

      if (picked.length < CONFIG.ADVICE_TARGET) {
        ENGINE.fallbackPair(key).forEach(function (backup) {
          if (picked.length >= CONFIG.ADVICE_TARGET) return;
          if (actions[backup.action]) return;
          if (pickedTexts.indexOf(backup.text) > -1) return;
          picked.push(backup);
          pickedTexts.push(backup.text);
          actions[backup.action] = true;
        });
      }

      picked.forEach(function (advice, index) {
        advice.id = 'a-' + key.replace(/-/g, '') + '-' + (index + 1);
      });
      return picked;
    },
    fallbackPair: function (key: string): Advice[] {
      var sig: Signal = {
        key: key,
        score: 3,
        cause: '',
        point: '',
        pointCount: 0,
        pointDates: [],
        lowDays: 0,
        lateCount: 0,
        late: false,
        inputOnly: false,
        recentDates: [key],
        recentAdviceTexts: []
      };
      var templates = [
        {
          anchor: 'fallback', kind: 'method', text: '挑最近一处卡点，只做 15 分钟，结束写一行',
          action: '挑一处卡点15分钟', duration: '15 分钟', success: '写完那一行', reason: '今天线索不多'
        },
        {
          anchor: 'steady', kind: 'content', text: '今天推进的那件，明天再走一小步',
          action: '再走一小步', duration: '15 分钟', success: '走完那一小步', reason: '今天线索不多'
        }
      ];
      var list: Advice[] = [];
      templates.forEach(function (template, index) {
        var advice = ENGINE.make({
          anchor: template.anchor,
          kind: template.kind,
          text: function () { return template.text; },
          action: function () { return template.action; },
          duration: template.duration,
          success: template.success,
          reason: function () { return template.reason; },
          basis: function () { return [key]; }
        }, sig);
        if (!advice) return;
        advice.id = 'a-' + key.replace(/-/g, '') + '-' + (index + 1);
        list.push(advice);
      });
      return list;
    }
  };
