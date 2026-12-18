// RENDER · 只读 STATE 与派生数据，动作先走 ACTIONS 再渲染
// 由 legacy/index.legacy.html 的 S9 段平移而来
import { el } from '@/ui/dom'
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { STATE as SESSION_STATE, resetAdviceModal, type UIState } from '@/stores/state'
import { DERIVE, GRAPH } from '@/advice/derive'
import { trapFocus, releaseFocus } from '@/ui/focus'
import type { DB } from '@/domain/types'

// A6 · 渲染层只读：Readonly 包装的是同一份引用（不复制），写入仍只经 ACTIONS
const STATE: Readonly<{ db: DB | null; ui: Readonly<UIState> }> = SESSION_STATE


export const RENDER = {
    node: function <T extends HTMLElement = HTMLElement>(tag: string, className?: string, text?: string | number | null): T {
      var node = document.createElement(tag) as HTMLElement;
      if (className) node.className = className;
      if (text != null) node.textContent = String(text);
      return node as T;
    },
    today: function () {
      RENDER.reminder();
      RENDER.head();
      RENDER.entries();
      RENDER.score();
      RENDER.blank();
      RENDER.seal();
      RENDER.adviceEntry();
      RENDER.inputMeta();
    },
    // R1 · 通知渲染归 RENDER，切断 render → init 反向边
    // R5 · 写盘失败的提示是阻断式的：整个 notice 区升级成 role="alert"
    renderNotices: function () {
      var region = el('systemNotice');
      region.replaceChildren();
      var blocking = STATE.ui.notices.indexOf(CONFIG.SAVE_FAIL_NOTICE) > -1;
      if (blocking) {
        region.setAttribute('role', 'alert');
        region.setAttribute('aria-live', 'assertive');
      } else {
        region.setAttribute('role', 'status');
        region.setAttribute('aria-live', 'polite');
      }
      STATE.ui.notices.forEach(function (message) {
        var line = document.createElement('p');
        line.textContent = message;
        region.appendChild(line);
      });
      region.hidden = STATE.ui.notices.length === 0;
    },
    reminder: function () {
      var region = el('reminderRegion');
      var list = DERIVE.reminderList(STATE.db, UTIL.today());
      if (!list.length) {
        region.replaceChildren();
        region.hidden = true;
        return;
      }
      region.hidden = false;

      var card = RENDER.node('section', 'reminder');
      card.setAttribute('aria-label', '昨天接下的建议');
      card.appendChild(RENDER.node('p', 'reminder__kicker',
        list.length > 1 ? '昨天你接下了 ' + list.length + ' 条' : '昨天你接了这一条'));

      list.forEach(function (item) {
        var wrap = RENDER.node('div', 'reminder__item');
        wrap.appendChild(RENDER.node('p', 'reminder__text', item.advice.action));
        wrap.appendChild(RENDER.node('p', 'reminder__meta', '接于 ' + UTIL.monthDay(item.dayKey)));

        var actions = RENDER.node('div', 'reminder__actions');
        var done = RENDER.node<HTMLButtonElement>('button', 'button-ghost', '已完成');
        done.type = 'button';
        done.setAttribute('data-action', 'reminder-done');
        done.setAttribute('data-id', item.advice.id);
        var drop = RENDER.node<HTMLButtonElement>('button', 'link-button', '今天算了');
        drop.type = 'button';
        drop.setAttribute('data-action', 'reminder-dismiss');
        drop.setAttribute('data-id', item.advice.id);
        actions.appendChild(done);
        actions.appendChild(drop);
        wrap.appendChild(actions);

        card.appendChild(wrap);
      });

      card.appendChild(RENDER.node('p', 'reminder__foot', '接下的只活今天'));
      region.replaceChildren(card);
    },
    adviceEntry: function () {
      var region = el('adviceEntryRegion');
      var day = STATE.db.days[UTIL.today()];
      if (!day || !day.advices.length) {
        region.replaceChildren();
        region.hidden = true;
        return;
      }
      region.hidden = false;
      var offered = DERIVE.offeredCount(day);
      var button = RENDER.node<HTMLButtonElement>('button', 'advice-entry__button',
        offered
          ? '今天的 ' + day.advices.length + ' 条建议 · ' + offered + ' 条待选'
          : '今天的 ' + day.advices.length + ' 条建议 · 都已处理');
      button.type = 'button';
      button.setAttribute('data-action', 'advice-open');
      region.replaceChildren(button);
    },
    adviceItem: function (advice, limitReached) {
      if (advice.state !== 'offered') {
        var line = RENDER.node('div', 'advice-line');
        var states = {
          accepted: ['收下了', '明天提醒你一次 · 点「已完成」才落成记录'],
          skipped: ['略过了', (advice.skipReason || '到点没点') + ' · 不会再出现、不进任何列表'],
          expired: ['过期了', '没点就等于不做 · 不顺延'],
          done: ['已完成', DERIVE.entryExists(STATE.db, advice.doneEntryId) ? '已经变成一条记录' : '记录已删除']
        };
        var info = states[advice.state] || ['', ''];
        var head = RENDER.node('p', 'advice-line__head');
        head.appendChild(RENDER.node('span', 'advice-line__state', info[0]));
        head.appendChild(RENDER.node('span', '', advice.text));
        line.appendChild(head);
        line.appendChild(RENDER.node('p', 'advice-line__note', info[1]));
        return line;
      }

      var item = RENDER.node('div', 'advice-item');
      var top = RENDER.node('div', 'advice-item__top');
      top.appendChild(RENDER.node('span', 'advice-item__kind', advice.kind === 'content' ? '学什么' : '怎么学'));
      top.appendChild(RENDER.node('span', '', advice.duration));
      item.appendChild(top);
      item.appendChild(RENDER.node('p', 'advice-item__text', advice.text));
      item.appendChild(RENDER.node('p', 'advice-item__meta', '什么算成功：' + advice.success));
      item.appendChild(RENDER.node('p', 'advice-item__reason', '为什么给这条：' + advice.reason));

      if (advice.basis.length) {
        var basis = RENDER.node('div', 'advice-basis');
        var expanded = STATE.ui.basisOpen.indexOf(advice.id) > -1;
        var toggle = RENDER.node<HTMLButtonElement>('button', 'advice-basis__toggle',
          '依据 ' + advice.basis.length + ' 天 · ' + (expanded ? '收起' : '展开'));
        toggle.type = 'button';
        toggle.setAttribute('data-action', 'advice-basis');
        toggle.setAttribute('data-id', advice.id);
        toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        basis.appendChild(toggle);
        if (expanded) {
          var dates = RENDER.node('div', 'advice-basis__dates');
          advice.basis.forEach(function (key) {
            dates.appendChild(RENDER.node('span', 'advice-basis__date', UTIL.monthDay(key)));
          });
          basis.appendChild(dates);
        }
        item.appendChild(basis);
      }

      var actions = RENDER.node('div', 'advice-actions');
      var accept = RENDER.node<HTMLButtonElement>('button', 'button-ghost', '接受');
      accept.type = 'button';
      accept.setAttribute('data-action', 'advice-accept');
      accept.setAttribute('data-id', advice.id);
      if (limitReached) accept.disabled = true;
      var skip = RENDER.node<HTMLButtonElement>('button', 'button-quiet', '不用');
      skip.type = 'button';
      skip.setAttribute('data-action', 'advice-skip');
      skip.setAttribute('data-id', advice.id);
      actions.appendChild(accept);
      actions.appendChild(skip);
      item.appendChild(actions);

      if (STATE.ui.skipOpen === advice.id) {
        var reasons = RENDER.node('div', 'advice-reasons');
        reasons.appendChild(RENDER.node('p', 'advice-reasons__note', '不用它的原因 · 选一个'));
        var pills = RENDER.node('div', 'pills');
        CONFIG.SKIP_REASONS.forEach(function (name) {
          var pill = RENDER.node<HTMLButtonElement>('button', 'pill', name);
          pill.type = 'button';
          pill.setAttribute('data-action', 'advice-skip-reason');
          pill.setAttribute('data-id', advice.id);
          pill.setAttribute('data-name', name);
          pills.appendChild(pill);
        });
        reasons.appendChild(pills);
        var cancel = RENDER.node<HTMLButtonElement>('button', 'link-button', '先不作废');
        cancel.type = 'button';
        cancel.setAttribute('data-action', 'advice-skip-cancel');
        cancel.setAttribute('data-id', advice.id);
        var cancelRow = RENDER.node('p', 'advice-reasons__cancel', '');
        cancelRow.appendChild(cancel);
        reasons.appendChild(cancelRow);
        item.appendChild(reasons);
      }

      return item;
    },
    modal: function () {
      var root = el('modalRoot');
      var wasOpen = root.childElementCount > 0;
      var day = STATE.db.days[UTIL.today()];
      if (STATE.ui.modal !== 'advice' || !day || !day.advices.length) {
        resetAdviceModal();
        if (wasOpen) releaseFocus();
        root.replaceChildren();
        return;
      }

      var limitReached = DERIVE.acceptedCount(day) >= CONFIG.ACCEPT_LIMIT;

      var overlay = RENDER.node('div', 'modal');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', '明天可以试试（接不接随你）');

      var backdrop = RENDER.node('div', 'modal__backdrop');
      backdrop.setAttribute('data-action', 'advice-close');

      var panel = RENDER.node('div', 'modal__panel');
      var head = RENDER.node('div', 'modal__head');
      var titles = RENDER.node('div', '');
      titles.appendChild(RENDER.node('h2', 'modal__title', '明天可以试试（接不接随你）'));
      titles.appendChild(RENDER.node('p', 'modal__sub', '每次生成都会换掉还没处理的建议'));
      var close = RENDER.node<HTMLButtonElement>('button', 'modal__close', '×');
      close.type = 'button';
      close.setAttribute('data-action', 'advice-close');
      close.setAttribute('aria-label', '关闭建议卡');
      head.appendChild(titles);
      head.appendChild(close);
      panel.appendChild(head);

      if (STATE.ui.llmPending && STATE.ui.llmPendingDay === UTIL.today()) {
        panel.appendChild(RENDER.node('p', 'modal__sub', '正在按今天的记录生成建议…'));
        overlay.appendChild(backdrop);
        overlay.appendChild(panel);
        root.replaceChildren(overlay);
        if (!wasOpen) trapFocus(root);
        return;
      }

      var wrap = RENDER.node('div', '');
      day.advices.forEach(function (advice) {
        wrap.appendChild(RENDER.adviceItem(advice, limitReached));
      });
      panel.appendChild(wrap);

      if (limitReached) panel.appendChild(RENDER.node('p', 'advice-limit', '今天先带这两条走'));

      panel.appendChild(RENDER.node('p', 'modal__foot',
        '接下的只活一天：明天提醒一次，点「已完成」才落成记录。没接的今晚过期，不进任何列表。'));
      if (STATE.ui.llmNote && STATE.ui.llmNoteDay === UTIL.today()) {
        panel.appendChild(RENDER.node('p', 'modal__foot advice-degrade', STATE.ui.llmNote));
      }

      overlay.appendChild(backdrop);
      overlay.appendChild(panel);
      root.replaceChildren(overlay);
      if (!wasOpen) trapFocus(root);
    },
    head: function () {
      var day = STATE.db.days[UTIL.today()];
      el('todayDate').textContent = UTIL.fullDate(UTIL.today());
      var side = el('todaySide');
      var first = '一个只记录、不评判的学习日志';
      if (day && day.entries.length) {
        first = day.score === null
          ? '今天记了 ' + day.entries.length + ' 条，还没打分'
          : '今天记了 ' + day.entries.length + ' 条 · 自评 ' + day.score + ' 分';
      }
      side.replaceChildren(
        RENDER.node('p', '', first),
        RENDER.node('p', '', '所有数据只存在这台设备的浏览器里')
      );
    },
    inputMeta: function () {
      var input = el<HTMLInputElement>('entryInput');
      var count = UTIL.charCount(input.value);
      var counter = el('entryCount');
      counter.textContent = count + ' / ' + CONFIG.MAX_ENTRY + ' 字';
      counter.classList.toggle('is-full', count >= CONFIG.MAX_ENTRY);
      var warn = el('entryWarn');
      warn.hidden = count < CONFIG.MAX_ENTRY;
      if (!warn.hidden) warn.textContent = '到 ' + CONFIG.MAX_ENTRY + ' 字了';
      el('mainToggle').setAttribute('aria-pressed', STATE.ui.composerMain ? 'true' : 'false');
      var day = STATE.db.days[UTIL.today()];
      input.placeholder = day && day.entries.length
        ? '再加一句…今天还干了什么'
        : '今天干了什么？一句话，' + CONFIG.MAX_ENTRY + ' 字以内';
    },
    entries: function () {
      var region = el('entriesRegion');
      var day = STATE.db.days[UTIL.today()];
      if (!day || !day.entries.length) {
        region.replaceChildren();
        region.hidden = true;
        return;
      }
      region.hidden = false;

      var card = RENDER.node('section', 'card block');
      var head = RENDER.node('div', 'block__head');
      head.appendChild(RENDER.node('h2', 'block__title', '今天的记录'));
      head.appendChild(RENDER.node('span', 'block__note', day.entries.length + ' 条'));
      var list = RENDER.node('ul', 'entry-list');

      day.entries.forEach(function (entry) {
        var item = RENDER.node('li', 'entry-item' + (entry.main ? ' is-main' : ''));
        var meta = RENDER.node('div', 'entry-item__meta');
        meta.appendChild(RENDER.node('span', 'entry-item__time num', entry.at));
        if (entry.main) meta.appendChild(RENDER.node('span', 'tag tag--main', '主线'));
        if (entry.source === 'advice') meta.appendChild(RENDER.node('span', 'tag', '来自建议'));

        var action = RENDER.node<HTMLButtonElement>('button', 'entry-item__action', entry.main ? '取消主线' : '设为主线');
        action.type = 'button';
        action.setAttribute('data-action', 'entry-main');
        action.setAttribute('data-id', entry.id);
        meta.appendChild(action);

        item.appendChild(meta);
        item.appendChild(RENDER.node('p', 'entry-item__text', entry.text));
        list.appendChild(item);
      });

      card.appendChild(head);
      card.appendChild(list);
      region.replaceChildren(card);
    },
    score: function () {
      var region = el('scoreRegion');
      var day = STATE.db.days[UTIL.today()];
      var score = day ? day.score : null;

      var head = RENDER.node('h2', 'score-title', '今天整体怎么样');
      var note = RENDER.node('p', 'score-note', '你自己给，1–5 分，系统不推算');
      var grid = RENDER.node('div', 'score-grid');

      CONFIG.SCORE_NAMES.forEach(function (name, index) {
        var value = index + 1;
        var button = RENDER.node<HTMLButtonElement>('button', 'score-button' + (score === value ? ' is-active' : ''));
        button.type = 'button';
        button.setAttribute('data-action', 'score');
        button.setAttribute('data-score', String(value));
        button.setAttribute('aria-pressed', score === value ? 'true' : 'false');
        button.appendChild(RENDER.node('b', '', String(value)));
        button.appendChild(RENDER.node('span', '', name));
        grid.appendChild(button);
      });

      var parts = [head, note, grid];
      if (day && day.entries.length > 0 && (score === 1 || score === 2)) {
        var cause = RENDER.node('div', 'cause');
        cause.appendChild(RENDER.node('p', 'cause__title', '卡在哪一层 · 只问这一次'));
        var pills = RENDER.node('div', 'pills');
        CONFIG.CAUSES.forEach(function (name) {
          var pill = RENDER.node<HTMLButtonElement>('button', 'pill' + (day.cause === name ? ' is-active' : ''), name);
          pill.type = 'button';
          pill.setAttribute('data-action', 'cause');
          pill.setAttribute('data-name', name);
          pill.setAttribute('aria-pressed', day.cause === name ? 'true' : 'false');
          pills.appendChild(pill);
        });
        cause.appendChild(pills);
        parts.push(cause);
      }

      region.replaceChildren.apply(region, parts);
    },
    blank: function () {
      var region = el('blankRegion');
      var day = STATE.db.days[UTIL.today()];
      if (!day || day.entries.length > 0 || day.sealed) {
        region.replaceChildren();
        region.hidden = true;
        return;
      }
      region.hidden = false;

      var card = RENDER.node('section', 'card panel blank');
      card.appendChild(RENDER.node('h2', 'score-title', '今天没写 · 留个原因也行'));
      card.appendChild(RENDER.node('p', 'score-note', '可选，不选也可以'));
      var pills = RENDER.node('div', 'pills');
      CONFIG.BLANK_REASONS.forEach(function (name) {
        var pill = RENDER.node<HTMLButtonElement>('button', 'pill' + (day.blank === name ? ' is-active' : ''), name);
        pill.type = 'button';
        pill.setAttribute('data-action', 'blank');
        pill.setAttribute('data-name', name);
        pill.setAttribute('aria-pressed', day.blank === name ? 'true' : 'false');
        pills.appendChild(pill);
      });
      card.appendChild(pills);
      region.replaceChildren(card);
    },
    seal: function () {
      var region = el('sealRegion');
      var day = STATE.db.days[UTIL.today()];
      var score = day ? day.score : null;
      var hasEntries = !!(day && day.entries.length);
      var hasCause = !!(day && day.cause);

      var noteText;
      var pending = STATE.ui.llmPending && STATE.ui.llmPendingDay === UTIL.today();
      if (pending) noteText = '正在按今天的记录生成建议…';
      else if (!hasEntries) noteText = '今天没写，不生成建议';
      else if (score === null) noteText = '先给今天一个分，就能生成建议';
      else if (score <= 2 && !hasCause) noteText = '卡住的那天，选一个方向';
      else if (day.sealed) {
        var offeredNow = DERIVE.offeredCount(day);
        noteText = offeredNow
          ? '还有 ' + offeredNow + ' 条待选 · 再生成会换掉它们'
          : '这批已处理完 · 还能再生成一批';
      } else noteText = '根据今天的记录，生成 2 条明天能做的建议';

      var parts = [];
      if (hasEntries) {
        var button = RENDER.node<HTMLButtonElement>('button', 'seal-button', day.sealed ? '再生成一批建议' : '生成建议');
        button.type = 'button';
        button.setAttribute('data-action', 'seal');
        if (pending || score === null || (score <= 2 && !hasCause)) button.disabled = true;
        parts.push(button);
      }
      parts.push(RENDER.node('p', 'seal-note', noteText));
      if (STATE.ui.llmNote && STATE.ui.llmNoteDay === UTIL.today()) {
        parts.push(RENDER.node('p', 'seal-note advice-degrade', STATE.ui.llmNote));
      }
      region.replaceChildren.apply(region, parts);
    },
    stream: function () {
      var root = el('streamList');
      if (!root) return;
      var filter = STATE.ui.streamFilter;
      var keys = DERIVE.streamDays(STATE.db, UTIL.today(), filter);

      document.querySelectorAll('#streamFilters [data-filter]').forEach(function (button) {
        var active = button.getAttribute('data-filter') === filter;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      var sub = el('streamSub');
      sub.textContent = keys.length
        ? keys.length + ' 天 · 倒序 · 空白也留在里面'
        : '按事件留下事实，空白也只是一天的一种样子。';

      if (!keys.length) {
        var empty = RENDER.node('div', 'stream-empty');
        if (filter === 'all') {
          empty.appendChild(RENDER.node('p', 'stream-empty__text', '还没有日志，先记一行'));
          var go = RENDER.node<HTMLButtonElement>('button', 'button-ghost', '去记一行');
          go.type = 'button';
          go.setAttribute('data-action', 'stream-empty-go');
          empty.appendChild(go);
        } else {
          empty.appendChild(RENDER.node('p', 'stream-empty__text', '这个筛选下还没有日子。'));
        }
        root.replaceChildren(empty);
        return;
      }

      root.replaceChildren.apply(root, keys.map(function (key) {
        return RENDER.streamDay(key);
      }));
    },
    streamDay: function (key) {
      var day = STATE.db.days[key];
      var open = STATE.ui.expandedDates.indexOf(key) > -1;
      var wrap = RENDER.node('div', 'stream-day' + (open ? ' is-open' : ''));

      var row = RENDER.node<HTMLButtonElement>('button', 'stream-day__row');
      row.type = 'button';
      row.setAttribute('data-action', 'stream-day');
      row.setAttribute('data-date', key);
      row.setAttribute('aria-expanded', open ? 'true' : 'false');

      var caret = RENDER.node('span', 'stream-day__caret' + (open ? ' is-open' : ''));
      caret.setAttribute('aria-hidden', 'true');
      row.appendChild(caret);
      row.appendChild(RENDER.node('span', 'stream-day__date', UTIL.monthDay(key)));
      row.appendChild(RENDER.node('span', 'stream-day__dot', '·'));

      if (day.entries.length) {
        row.appendChild(RENDER.node('span', 'stream-day__count', day.entries.length + ' 条'));
      } else {
        row.appendChild(RENDER.node('span', 'stream-day__count', '没写'));
        if (day.blank) {
          row.appendChild(RENDER.node('span', 'stream-day__dot', '·'));
          row.appendChild(RENDER.node('span', 'stream-day__count', day.blank));
        }
      }
      row.appendChild(RENDER.node('span', 'stream-day__dot', '·'));
      row.appendChild(RENDER.node('span', 'stream-day__score num',
        day.score === null ? '—' : day.score + ' 分'));
      wrap.appendChild(row);

      if (!open) return wrap;

      var body = RENDER.node('div', 'stream-day__body');
      if (!day.entries.length) {
        body.appendChild(RENDER.node('p', 'stream-blank', day.blank ? '没写 · ' + day.blank : '没写'));
      } else {
        day.entries.forEach(function (entry) {
          body.appendChild(RENDER.streamEntry(entry));
        });
      }
      wrap.appendChild(body);
      return wrap;
    },
    streamEntry: function (entry) {
      var row = RENDER.node('div', 'stream-entry');
      row.appendChild(RENDER.node('span', 'stream-entry__time num', entry.at || '—'));
      row.appendChild(RENDER.node('span', 'stream-entry__text', entry.text));

      var tags = RENDER.node('span', 'stream-entry__tags');
      if (entry.main) tags.appendChild(RENDER.node('span', 'tag tag--main', '主线'));
      if (entry.source === 'advice') tags.appendChild(RENDER.node('span', 'tag', '来自建议'));
      row.appendChild(tags);

      var action = RENDER.node('span', 'stream-entry__action');
      if (STATE.ui.deleteConfirm === entry.id) {
        var confirm = RENDER.node('span', 'stream-entry__confirm');
        confirm.appendChild(RENDER.node('span', 'stream-entry__confirm-text', '删掉这一行？'));
        var yes = RENDER.node<HTMLButtonElement>('button', 'link-button stream-entry__danger', '删掉');
        yes.type = 'button';
        yes.setAttribute('data-action', 'entry-delete-confirm');
        yes.setAttribute('data-id', entry.id);
        var no = RENDER.node<HTMLButtonElement>('button', 'link-button', '取消');
        no.type = 'button';
        no.setAttribute('data-action', 'entry-delete-cancel');
        no.setAttribute('data-id', entry.id);
        confirm.appendChild(yes);
        confirm.appendChild(no);
        action.appendChild(confirm);
      } else {
        var del = RENDER.node<HTMLButtonElement>('button', 'stream-entry__delete', '删除');
        del.type = 'button';
        del.setAttribute('data-action', 'entry-delete');
        del.setAttribute('data-id', entry.id);
        del.setAttribute('aria-label', '删除这条记录');
        action.appendChild(del);
      }
      row.appendChild(action);
      return row;
    },
    weekly: function () {
      var summary = el('weeklySummary');
      if (!summary) return;
      var stats = DERIVE.weeklyStats(STATE.db, UTIL.today());

      el('weeklySub').textContent =
        stats.weekKey + ' · ' + UTIL.monthDay(stats.monday) + ' – ' + UTIL.monthDay(stats.sunday);
      summary.textContent = '本周 ' + stats.dayCount + ' 天，日均分 ' + stats.avgText + '，' +
        (stats.will ? '意愿 ' + stats.will : '意愿还没给');

      RENDER.weeklyChart();
      RENDER.weeklyDistribution(stats);
      RENDER.weeklyMains(stats);
      RENDER.weeklyWill(stats);
    },
    weeklyChart: function () {
      var host = el('weeklyChart');
      var points = DERIVE.chartPoints(STATE.db, UTIL.today());
      var hasScore = points.some(function (point) { return point.score !== null; });
      if (!hasScore) {
        host.replaceChildren(RENDER.node('p', 'weekly-empty', '这 14 天还没有打过分的日子。'));
        return;
      }

      var NS = 'http://www.w3.org/2000/svg';
      var width = 760;
      var height = 220;
      var left = 30;
      var right = 18;
      var top = 14;
      var bottom = 34;
      var innerW = width - left - right;
      var innerH = height - top - bottom;
      var count = points.length;
      var xAt = function (index) {
        return count === 1 ? left + innerW / 2 : left + (index * innerW) / (count - 1);
      };
      var yAt = function (score) { return top + ((5 - score) / 4) * innerH; };
      var make = function (tag, attrs) {
        var node = document.createElementNS(NS, tag);
        Object.keys(attrs).forEach(function (name) { node.setAttribute(name, attrs[name]); });
        return node;
      };

      var svg = make('svg', {
        viewBox: '0 0 ' + width + ' ' + height,
        role: 'img',
        'aria-label': '近 14 天日分折线，没有分数的日子断开'
      });

      [1, 3, 5].forEach(function (score) {
        svg.appendChild(make('line', {
          class: 'weekly-chart__grid',
          x1: left,
          y1: yAt(score),
          x2: width - right,
          y2: yAt(score)
        }));
        var label = make('text', { x: left - 9, y: yAt(score) + 3.5, 'text-anchor': 'end' });
        label.textContent = String(score);
        svg.appendChild(label);
      });

      var index;
      for (index = 1; index < count; index += 1) {
        var previous = points[index - 1];
        var current = points[index];
        if (previous.score === null || current.score === null) continue;
        svg.appendChild(make('line', {
          class: 'weekly-chart__line',
          x1: xAt(index - 1),
          y1: yAt(previous.score),
          x2: xAt(index),
          y2: yAt(current.score)
        }));
      }

      var labelEvery = count > 8 ? 2 : 1;
      points.forEach(function (point, position) {
        if (point.score !== null) {
          svg.appendChild(make('circle', {
            class: 'weekly-chart__dot',
            cx: xAt(position),
            cy: yAt(point.score),
            r: 3.4
          }));
        }
        if (position === 0 || position === count - 1 || position % labelEvery === 0) {
          var date = UTIL.parseDayKey(point.key);
          var tick = make('text', {
            class: 'weekly-chart__x',
            x: xAt(position),
            y: height - bottom + 20,
            'text-anchor': 'middle'
          });
          tick.textContent = (date.getMonth() + 1) + '/' + date.getDate();
          svg.appendChild(tick);
        }
      });

      host.replaceChildren(svg);
    },
    weeklyDistribution: function (stats) {
      var host = el('weeklyDist');
      el('weeklyDistNote').textContent =
        stats.scoredCount ? '有分 ' + stats.scoredCount + ' 天' : '';
      if (!stats.scoredCount) {
        host.replaceChildren(RENDER.node('p', 'weekly-empty', '这一周还没有分数。'));
        return;
      }
      var max = Math.max.apply(null, stats.distribution);
      var rows = stats.distribution.map(function (count, index) {
        var row = RENDER.node('div', 'weekly-dist-row');
        row.appendChild(RENDER.node('span', 'weekly-dist-label', (index + 1) + ' ' + CONFIG.SCORE_NAMES[index]));
        var track = RENDER.node('span', 'weekly-dist-track');
        var fill = RENDER.node('i', 'weekly-dist-fill');
        fill.style.width = (max ? Math.round((count / max) * 100) : 0) + '%';
        track.appendChild(fill);
        row.appendChild(track);
        row.appendChild(RENDER.node('span', 'weekly-dist-count num', count + ' 天'));
        return row;
      });
      host.replaceChildren.apply(host, rows);
    },
    weeklyMains: function (stats) {
      var host = el('weeklyMains');
      el('weeklyMainsNote').textContent =
        stats.mains.length ? stats.mains.length + ' 条' : '';
      if (!stats.mains.length) {
        host.replaceChildren(RENDER.node('p', 'weekly-empty', '这一周还没有标成主线的事。'));
        return;
      }
      var list = RENDER.node('ul', 'weekly-mains');
      stats.mains.forEach(function (item) {
        var date = UTIL.parseDayKey(item.key);
        var meta = (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 · ' + CONFIG.WEEKDAY_NAMES[date.getDay()];
        if (item.score !== null) meta += ' · ' + item.score + ' 分';
        var row = RENDER.node('li', 'weekly-main');
        row.appendChild(RENDER.node('p', 'weekly-main__meta', meta));
        row.appendChild(RENDER.node('p', 'weekly-main__text', item.text));
        list.appendChild(row);
      });
      host.replaceChildren(list);
    },
    weeklyWill: function (stats) {
      var host = el('weeklyWill');
      var buttons = CONFIG.WILL_NAMES.map(function (name, index) {
        var value = index + 1;
        var active = stats.will === value;
        var button = RENDER.node<HTMLButtonElement>('button', 'weekly-will__button' + (active ? ' is-active' : ''));
        button.type = 'button';
        button.setAttribute('data-action', 'weekly-will');
        button.setAttribute('data-will', String(value));
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        button.appendChild(RENDER.node('b', '', String(value)));
        button.appendChild(RENDER.node('span', '', name));
        return button;
      });
      host.replaceChildren.apply(host, buttons);
      el('weeklyWillNote').textContent = stats.will
        ? '已记下：' + CONFIG.WILL_NAMES[stats.will - 1] + ' · 随时可以改'
        : '这个答案只进内部判断，界面上不会给你贴标签。';
    },
    tdsShort: function (text, limit) {
      var chars = Array.from(String(text == null ? '' : text));
      var max = limit || 10;
      return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('');
    },
    tdsManual: function (nodeId, kind) {
      var edges = STATE.db.graph && Array.isArray(STATE.db.graph.edges) ? STATE.db.graph.edges : [];
      return edges.some(function (edge) {
        return edge.from === nodeId && edge.kind === kind;
      });
    },
    tdsEmpty: function () {
      var wrap = RENDER.node('div', 'tds-empty');
      wrap.appendChild(RENDER.node('p', 'tds-empty__title', '这里还是空的'));
      wrap.appendChild(RENDER.node('p', 'tds-empty__body',
        '先记一条，或者接受一条建议，图会从那一格开始长。'));
      return wrap;
    },
    tdsCrumb: function (view) {
      var wrap = RENDER.node('nav', 'tds-crumb');
      wrap.setAttribute('aria-label', 'TD 图导航');
      view.trail.forEach(function (id, index) {
        var node = GRAPH.resolve(STATE.db, UTIL.today(), id);
        if (!node) return;
        var step = RENDER.node<HTMLButtonElement>('button', 'tds-crumb__step', RENDER.tdsShort(node.text, 8));
        step.type = 'button';
        step.setAttribute('data-action', 'tds-crumb');
        step.setAttribute('data-index', String(index));
        step.setAttribute('title', node.text);
        wrap.appendChild(step);
        wrap.appendChild(RENDER.node('span', 'tds-crumb__sep', '/'));
      });
      wrap.appendChild(RENDER.node('span', 'tds-crumb__now', RENDER.tdsShort(view.center.text, 14)));
      if (view.trail.length) {
        var back = RENDER.node<HTMLButtonElement>('button', 'tds-crumb__back', '← 回退');
        back.type = 'button';
        back.setAttribute('data-action', 'tds-back');
        wrap.appendChild(back);
      }
      return wrap;
    },
    tdsNodeCard: function (node, options) {
      options = options || {};
      var classes = ['tds-node'];
      if (options.center) classes.push('tds-node--center');
      if (node.origin === 'advice') classes.push(node.state === 'done' ? 'is-history' : 'is-plan');
      classes.push(node.solid ? 'is-solid' : 'is-path');
      if (options.end) classes.push('is-end');
      var card = RENDER.node('div', classes.join(' '));
      card.setAttribute('data-node', node.id);
      card.setAttribute('data-drag', node.id);
      // 投放命中以卡片本体为准：data-drop-sides 记录这一侧允许的方向，落点左右半区判定
      var sides = [];
      if (options.allowLeft !== false) sides.push('cause');
      if (options.allowRight !== false) sides.push('expand');
      card.setAttribute('data-drop-node', node.id);
      card.setAttribute('data-drop-sides', sides.join(' '));
      if (!options.center) {
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
      }

      var tagText = '';
      if (node.origin === 'advice') {
        tagText = node.state === 'done' ? '已记下' : (options.todaySlot ? '今天这一格' : '计划');
      } else if (node.origin === 'point') {
        tagText = '卡点';
      } else if (node.main) {
        tagText = '主线';
      }
      if (tagText) {
        var top = RENDER.node('div', 'tds-node__top');
        top.appendChild(RENDER.node('span', 'tds-node__tag', tagText));
        card.appendChild(top);
      }

      card.appendChild(RENDER.node('p', 'tds-node__text', node.text));

      if (node.origin === 'advice' && node.state === 'done' && node.entryId) {
        var sub = RENDER.node<HTMLButtonElement>('button', 'tds-node__meta tds-node__link', node.sub);
        sub.type = 'button';
        sub.setAttribute('data-action', 'tds-open-entry');
        sub.setAttribute('data-entry', node.entryId);
        card.appendChild(sub);
      } else {
        card.appendChild(RENDER.node('p', 'tds-node__meta', node.sub));
      }

      if (node.origin === 'advice' && node.state !== 'done') {
        var doneButton = RENDER.node<HTMLButtonElement>('button', 'tds-node__btn', '已完成，记一行');
        doneButton.type = 'button';
        doneButton.setAttribute('data-action', 'tds-complete');
        doneButton.setAttribute('data-id', node.adviceId);
        card.appendChild(doneButton);
      }
      if (node.origin === 'main') {
        var backButton = RENDER.node<HTMLButtonElement>('button', 'tds-node__btn', '回看那天');
        backButton.type = 'button';
        backButton.setAttribute('data-action', 'tds-open-day');
        backButton.setAttribute('data-date', node.dayKey);
        card.appendChild(backButton);
      }

      ['cause', 'expand'].forEach(function (kind) {
        if (kind === 'cause' && options.allowLeft === false) return;
        if (kind === 'expand' && options.allowRight === false) return;
        if (RENDER.tdsManual(node.id, kind)) return;
        var hot = RENDER.node('span', 'tds-hit tds-hit--' + kind);
        hot.setAttribute('data-drop-side', kind);
        hot.setAttribute('aria-hidden', 'true');
        card.appendChild(hot);
        var zone = RENDER.node('span', 'tds-drop tds-drop--' + kind);
        zone.setAttribute('data-drop-node', node.id);
        zone.setAttribute('data-drop-kind', kind);
        zone.setAttribute('aria-hidden', 'true');
        card.appendChild(zone);
      });
      return card;
    },
    tds: function () {
      var host = el('tdsShell');
      if (!host) return null;
      var todayKey = UTIL.today();
      var view = GRAPH.view(STATE.db, STATE.ui, todayKey);
      if (!view.center) {
        host.replaceChildren(RENDER.tdsEmpty());
        return view;
      }

      var parts = [];
      parts.push(RENDER.tdsCrumb(view));

      var board = RENDER.node('div', 'tds-board');
      board.id = 'tdsBoard';
      board.appendChild(RENDER.node('p', 'tds-drag-tip', ''));

      var stage = RENDER.node('div', 'tds-stage');
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'tds-lines');
      svg.setAttribute('aria-hidden', 'true');
      stage.appendChild(svg);

      var leftCol = RENDER.node('div', 'tds-col tds-col--left');
      if (!view.left.length) {
        var emptySlot = RENDER.node('div', 'tds-slot tds-slot--drop');
        emptySlot.setAttribute('data-drop-node', view.center.id);
        emptySlot.setAttribute('data-drop-kind', 'cause');
        emptySlot.appendChild(RENDER.node('p', 'tds-slot__text', '不知道为什么做，只是别人都在做'));
        leftCol.appendChild(emptySlot);
      } else {
        view.left.forEach(function (node, index) {
          leftCol.appendChild(RENDER.tdsNodeCard(node, {
            end: index === view.left.length - 1,
            allowLeft: index < CONFIG.TDS_LEFT_DEPTH - 1,
            allowRight: false
          }));
        });
        leftCol.appendChild(RENDER.node('p', 'tds-stop', '到源头了'));
      }

      var midCol = RENDER.node('div', 'tds-col tds-col--middle');
      midCol.appendChild(RENDER.tdsNodeCard(view.center, { center: true }));

      var rightCol = RENDER.node('div', 'tds-col tds-col--right');
      view.adviceSlots.forEach(function (node) {
        rightCol.appendChild(RENDER.tdsNodeCard(node, {
          todaySlot: node.state !== 'done',
          allowLeft: false,
          allowRight: false
        }));
      });
      view.right.forEach(function (node, index) {
        rightCol.appendChild(RENDER.tdsNodeCard(node, {
          allowLeft: false,
          allowRight: index < CONFIG.TDS_RIGHT_DEPTH - 1
        }));
      });
      if (view.hints.rightStuck) {
        var canDropRight = view.right.length < CONFIG.TDS_RIGHT_DEPTH;
        var stuckSlot = RENDER.node('div', 'tds-slot' + (canDropRight ? ' tds-slot--drop' : ''));
        if (canDropRight) {
          stuckSlot.setAttribute('data-drop-node', view.rightEndId);
          stuckSlot.setAttribute('data-drop-kind', 'expand');
        }
        stuckSlot.appendChild(RENDER.node('p', 'tds-slot__text', '还能再拆一层'));
        stuckSlot.appendChild(RENDER.node('p', 'tds-slot__note', '还没拆到能动手的那一层'));
        rightCol.appendChild(stuckSlot);
      }

      stage.appendChild(leftCol);
      stage.appendChild(midCol);
      stage.appendChild(rightCol);
      board.appendChild(stage);

      if (view.hints.both) {
        board.appendChild(RENDER.node('p', 'tds-hint', '知道为何，也知道从哪下手'));
      }

      var foot = RENDER.node('div', 'tds-board__foot');
      foot.appendChild(RENDER.node('p', 'tds-legend', '实心有记录 · 虚线只是路径'));
      board.appendChild(foot);

      var undo = STATE.ui.tdsUndo;
      if (undo && Date.now() < undo.expires) {
        var undoRow = RENDER.node('div', 'tds-undo');
        undoRow.appendChild(RENDER.node('span', '', '这条线已经记下了'));
        var undoButton = RENDER.node<HTMLButtonElement>('button', 'tds-undo__button', '撤掉这条线');
        undoButton.type = 'button';
        undoButton.setAttribute('data-action', 'tds-undo');
        undoRow.appendChild(undoButton);
        board.appendChild(undoRow);
      }

      parts.push(board);

      if (view.band.length) {
        var band = RENDER.node('section', 'tds-band');
        band.appendChild(RENDER.node('p', 'tds-band__title', '这一周还标过'));
        var list = RENDER.node('div', 'tds-band__list');
        view.band.forEach(function (node) {
          var chip = RENDER.node<HTMLButtonElement>('button', 'tds-chip');
          chip.type = 'button';
          chip.setAttribute('data-drag', node.id);
          chip.setAttribute('data-action', 'tds-focus');
          chip.setAttribute('data-id', node.id);
          chip.appendChild(RENDER.node('span', 'tds-chip__text', node.text));
          chip.appendChild(RENDER.node('span', 'tds-chip__date', UTIL.monthDay(node.dayKey)));
          list.appendChild(chip);
        });
        band.appendChild(list);
        parts.push(band);
      }

      host.replaceChildren.apply(host, parts);
      return view;
    },
    tdsLines: function () {
      var board = el('tdsBoard');
      if (!board) return;
      var svg = board.querySelector('.tds-lines');
      var stage = board.querySelector('.tds-stage');
      if (!svg || !stage) return;
      var rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var width = Math.round(rect.width);
      var height = Math.round(rect.height);
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      while (svg.firstChild) svg.removeChild(svg.firstChild);

      var edges = STATE.ui.tdsEdges || [];
      edges.forEach(function (edge) {
        var fromEl = stage.querySelector('[data-node="' + edge.from + '"]');
        var toEl = stage.querySelector('[data-node="' + edge.to + '"]');
        if (!fromEl || !toEl) return;
        var a = fromEl.getBoundingClientRect();
        var b = toEl.getBoundingClientRect();
        var y1 = a.top + a.height / 2 - rect.top;
        var y2 = b.top + b.height / 2 - rect.top;
        var x1;
        var x2;
        var direction;
        if (edge.kind === 'cause') {
          x1 = a.left - rect.left;
          x2 = b.right - rect.left;
          direction = -1;
        } else {
          x1 = a.right - rect.left;
          x2 = b.left - rect.left;
          direction = 1;
        }
        var bend = Math.max(26, Math.abs(x1 - x2) / 2);
        var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M' + x1 + ' ' + y1 +
          ' C' + (x1 + direction * bend) + ' ' + y1 + ', ' +
          (x2 - direction * bend) + ' ' + y2 + ', ' + x2 + ' ' + y2);
        path.setAttribute('class', 'tds-line tds-line--' + edge.kind + (edge.locked ? ' is-locked' : ''));
        svg.appendChild(path);
      });
    },
    tdsGhost: function (nodeId) {
      var node = GRAPH.resolve(STATE.db, UTIL.today(), nodeId);
      var ghost = RENDER.node('div', 'tds-ghost', node ? node.text : '');
      ghost.id = 'tdsGhost';
      document.body.appendChild(ghost);
      return ghost;
    },
    tdsGhostMove: function (x, y) {
      var ghost = el('tdsGhost');
      if (!ghost) return;
      ghost.style.left = (x + 14) + 'px';
      ghost.style.top = (y + 12) + 'px';
    },
    tdsGhostRemove: function () {
      var ghost = el('tdsGhost');
      if (ghost) ghost.remove();
    },
    tdsDropAt: function (x, y) {
      var hit = document.elementFromPoint(x, y);
      if (!hit || !hit.closest) return null;
      var nodeEl = hit.closest('[data-drop-node]');
      if (!nodeEl) return null;
      var nodeId = nodeEl.getAttribute('data-drop-node');
      var side = hit.closest('[data-drop-side]');
      if (side) return { node: nodeId, kind: side.getAttribute('data-drop-side'), el: side };
      var kindEl = hit.closest('[data-drop-kind]');
      if (kindEl) return { node: nodeId, kind: kindEl.getAttribute('data-drop-kind'), el: kindEl };
      // 落在卡片本体：按落点相对卡片中心线判左右，只认这一侧允许的方向
      var allowed = String(nodeEl.getAttribute('data-drop-sides') || '').split(' ');
      var box = nodeEl.getBoundingClientRect();
      var kind = x < box.left + box.width / 2 ? 'cause' : 'expand';
      if (allowed.indexOf(kind) === -1) return null;
      return { node: nodeId, kind: kind, el: nodeEl };
    },
    tdsHover: function (x, y) {
      RENDER.tdsClearHover();
      var tip = document.querySelector('.tds-drag-tip');
      var target = RENDER.tdsDropAt(x, y);
      if (!target) {
        if (tip) tip.textContent = '';
        return;
      }
      var drag = STATE.ui.tdsDrag;
      var self = !!(drag && drag.id === target.node);
      var blocked = self || RENDER.tdsManual(target.node, target.kind);
      var holder = target.el && target.el.closest ? (target.el.closest('.tds-node') || target.el) : null;
      if (holder) holder.classList.add(blocked ? 'is-blocked' : 'is-over');
      if (tip) {
        if (self) tip.textContent = '不能把这张卡片连到它自己';
        else if (blocked) tip.textContent = '这一侧已经有一条手动的线了';
        else if (target.kind === 'cause') tip.textContent = '拖到这里：它是它的原因（左）';
        else tip.textContent = '拖到这里：它是它的展开（右）';
      }
    },
    tdsClearHover: function () {
      document.querySelectorAll('.tds-drop.is-over, .tds-slot.is-over, .tds-node.is-over, .tds-node.is-blocked')
        .forEach(function (item) {
          item.classList.remove('is-over');
          item.classList.remove('is-blocked');
        });
      var tip = document.querySelector('.tds-drag-tip');
      if (tip) tip.textContent = '';
    },
    sampleBanner: function () {
      var banner = el('sampleBanner');
      banner.hidden = !STATE.db.settings.sampleInjected;
    },
    settings: function () {
      var theme = CONFIG.THEMES.find(function (item) { return item.id === STATE.db.settings.theme; }) || CONFIG.THEMES[0];
      el('settingsThemeName').textContent = theme.name;
      var note = el('storageNote');
      note.hidden = STORE.byteLength(JSON.stringify(STATE.db)) <= CONFIG.STORAGE_WARN;
      var error = el('importError');
      error.textContent = STATE.ui.importError;
      error.hidden = !STATE.ui.importError;
      var input = el<HTMLTextAreaElement>('importText');
      if (input.value !== STATE.ui.importDraft) input.value = STATE.ui.importDraft;

      var modelState = el('modelKeyState');
      if (modelState) {
        modelState.textContent = STATE.db.settings.modelKey
          ? '已保存 · ' + UTIL.maskKey(STATE.db.settings.modelKey)
          : '未填写 · 只用本地规则';
      }
      var modelClear = el('modelClear');
      if (modelClear) modelClear.hidden = !STATE.db.settings.modelKey;
      var modelNote = el('modelNote');
      if (modelNote) {
        modelNote.textContent = STATE.ui.modelNote;
        modelNote.hidden = !STATE.ui.modelNote;
      }
    },
    settingsFrame: function (title, description) {
      var overlay = RENDER.node('div', 'modal');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', title);
      var backdrop = RENDER.node('div', 'modal__backdrop');
      backdrop.setAttribute('data-action', 'settings-close');
      var panel = RENDER.node('div', 'modal__panel modal__panel--wide');
      var head = RENDER.node('div', 'modal__head');
      var titles = RENDER.node('div', '');
      titles.appendChild(RENDER.node('h2', 'modal__title', title));
      if (description) titles.appendChild(RENDER.node('p', 'modal__sub', description));
      var close = RENDER.node<HTMLButtonElement>('button', 'modal__close', '×');
      close.type = 'button';
      close.setAttribute('data-action', 'settings-close');
      close.setAttribute('aria-label', '关闭弹层');
      head.appendChild(titles);
      head.appendChild(close);
      panel.appendChild(head);
      overlay.appendChild(backdrop);
      overlay.appendChild(panel);
      return { overlay: overlay, panel: panel };
    },
    settingsModal: function () {
      var root = el('settingsRoot');
      var wasOpen = root.childElementCount > 0;
      var name = STATE.ui.settingsModal;
      if (!name) {
        if (wasOpen) releaseFocus();
        root.replaceChildren();
        return;
      }
      var frame;
      if (name === 'export') {
        frame = RENDER.settingsFrame('导出全部数据', '完整 JSON 已生成；模型 key 不会出现在文件里。');
        var textarea = RENDER.node<HTMLTextAreaElement>('textarea', 'settings-textarea export-textarea');
        textarea.id = 'exportText';
        textarea.readOnly = true;
        textarea.spellcheck = false;
        textarea.setAttribute('aria-label', '导出的完整 JSON');
        textarea.value = STATE.ui.exportText;
        frame.panel.appendChild(textarea);
        var exportActions = RENDER.node('div', 'settings-actions');
        var copy = RENDER.node<HTMLButtonElement>('button', 'button-ghost', '复制');
        copy.type = 'button';
        copy.setAttribute('data-action', 'export-copy');
        var download = RENDER.node<HTMLButtonElement>('button', 'button-quiet', '下载');
        download.type = 'button';
        download.setAttribute('data-action', 'export-download');
        exportActions.appendChild(copy);
        exportActions.appendChild(download);
        frame.panel.appendChild(exportActions);
        frame.panel.appendChild(RENDER.node('p', 'export-note', STATE.ui.exportNote));
        frame.panel.lastChild.id = 'exportNote';
      } else if (name === 'import') {
        frame = RENDER.settingsFrame('确认导入', '导入会整体替换，不会和现有内容合并。');
        frame.panel.appendChild(RENDER.node('p', 'confirm-text', '会覆盖这台设备现有的全部记录，先导一份吗？'));
        var importActions = RENDER.node('div', 'settings-actions');
        var confirmImport = RENDER.node<HTMLButtonElement>('button', 'button-primary', '确认导入');
        confirmImport.type = 'button';
        confirmImport.setAttribute('data-action', 'import-confirm');
        var cancelImport = RENDER.node<HTMLButtonElement>('button', 'button-quiet', '取消');
        cancelImport.type = 'button';
        cancelImport.setAttribute('data-action', 'settings-close');
        importActions.appendChild(confirmImport);
        importActions.appendChild(cancelImport);
        frame.panel.appendChild(importActions);
      } else if (name === 'clear') {
        frame = RENDER.settingsFrame('确认清空', '这一步只影响当前浏览器里的 Evolve Log 数据。');
        frame.panel.appendChild(RENDER.node('p', 'confirm-text', '记录、建议、周评与图边都会被删除，当前色调会保留。'));
        var clearActions = RENDER.node('div', 'settings-actions');
        var confirmClear = RENDER.node<HTMLButtonElement>('button', 'button-primary', '确认清空');
        confirmClear.type = 'button';
        confirmClear.setAttribute('data-action', 'clear-confirm');
        var cancelClear = RENDER.node<HTMLButtonElement>('button', 'button-quiet', '取消');
        cancelClear.type = 'button';
        cancelClear.setAttribute('data-action', 'settings-close');
        clearActions.appendChild(confirmClear);
        clearActions.appendChild(cancelClear);
        frame.panel.appendChild(clearActions);
      } else {
        if (wasOpen) releaseFocus();
        root.replaceChildren();
        return;
      }
      root.replaceChildren(frame.overlay);
      if (!wasOpen) trapFocus(root);
      var closeButton = root.querySelector<HTMLElement>('.modal__close');
      if (closeButton) closeButton.focus();
    },
    onboarding: function () {
      var root = el('onboardingRoot');
      var wasOpen = root.childElementCount > 0;
      if (STATE.db.settings.onboarded) {
        if (wasOpen) releaseFocus();
        root.replaceChildren();
        return;
      }
      var overlay = RENDER.node('div', 'modal');
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', '第一次打开 Evolve Log');
      overlay.appendChild(RENDER.node('div', 'modal__backdrop'));
      var panel = RENDER.node('div', 'modal__panel modal__panel--onboard');
      panel.appendChild(RENDER.node('p', 'onboard-kicker', 'EVOLVE LOG · 学迹'));
      panel.appendChild(RENDER.node('h2', 'onboard-title', '计划会骗你，日志不会。'));
      var steps = RENDER.node('div', 'onboard-steps');
      [
        ['01', '它只记录，不评判', '一句话 + 一个分。空白也是一天的一种样子。'],
        ['02', '第二天只有一条提醒', '接下的只活一天；点「已完成」，它就落成一行记录。'],
        ['03', 'TD 图是自动长出来的', '左边告诉你为什么，右边告诉你从哪下手；不新增，也不统计数量。']
      ].forEach(function (item) {
        var step = RENDER.node('div', 'onboard-step');
        step.appendChild(RENDER.node('span', 'onboard-step__index', item[0]));
        step.appendChild(RENDER.node('h3', 'onboard-step__title', item[1]));
        step.appendChild(RENDER.node('p', 'onboard-step__text', item[2]));
        steps.appendChild(step);
      });
      panel.appendChild(steps);
      var actions = RENDER.node('div', 'onboard-actions');
      var start = RENDER.node<HTMLButtonElement>('button', 'button-primary', '开始记录');
      start.type = 'button';
      start.setAttribute('data-action', 'onboard-start');
      var sample = RENDER.node<HTMLButtonElement>('button', 'button-ghost', '先看看示例');
      sample.type = 'button';
      sample.setAttribute('data-action', 'onboard-sample');
      var skip = RENDER.node<HTMLButtonElement>('button', 'link-button onboard-skip', '跳过');
      skip.type = 'button';
      skip.setAttribute('data-action', 'onboard-skip');
      actions.appendChild(start);
      actions.appendChild(sample);
      actions.appendChild(skip);
      panel.appendChild(actions);
      overlay.appendChild(panel);
      root.replaceChildren(overlay);
      if (!wasOpen) trapFocus(root);
      start.focus();
    },
    themePanel: function () {
      var root = el('themeRoot');
      if (!root) return;
      var wasOpen = root.childElementCount > 0;
      if (!STATE.ui.themeOpen) {
        if (wasOpen) releaseFocus();
        root.replaceChildren();
        return;
      }

      var layer = RENDER.node('div', 'theme-layer');
      var backdrop = RENDER.node('div', 'theme-layer__backdrop');
      backdrop.setAttribute('data-action', 'theme-close');

      var panel = RENDER.node('div', 'theme-panel');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', '选择色调');

      var head = RENDER.node('div', 'theme-panel__head');
      head.appendChild(RENDER.node('h2', 'theme-panel__title', '色调'));
      var close = RENDER.node<HTMLButtonElement>('button', 'theme-panel__close', '×');
      close.type = 'button';
      close.setAttribute('data-action', 'theme-close');
      close.setAttribute('aria-label', '关闭色调面板');
      head.appendChild(close);
      panel.appendChild(head);

      var list = RENDER.node('div', 'theme-panel__list');
      CONFIG.THEMES.forEach(function (theme) {
        var active = STATE.db.settings.theme === theme.id;
        var item = RENDER.node<HTMLButtonElement>('button', 'theme-panel__item' + (active ? ' is-active' : ''));
        item.type = 'button';
        item.setAttribute('data-action', 'theme-pick');
        item.setAttribute('data-theme-id', theme.id);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
        item.appendChild(RENDER.node('span', 'theme-panel__name', theme.name));
        if (active) item.appendChild(RENDER.node('span', 'theme-panel__check', '当前'));
        list.appendChild(item);
      });
      panel.appendChild(list);
      panel.appendChild(RENDER.node('p', 'theme-panel__note', '六套都是低饱和的暖调，换的是颜色，结构不动。'));

      layer.appendChild(backdrop);
      layer.appendChild(panel);
      root.replaceChildren(layer);
      if (!wasOpen) trapFocus(root);
      close.focus();
    }
  };
