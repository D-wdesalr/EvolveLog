// RENDER · 只读 STATE 与派生数据，动作先走 ACTIONS 再渲染
// 由 legacy/index.legacy.html 的 S9 段平移而来
import { el } from '@/ui/dom'
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { STATE as SESSION_STATE, resetAdviceModal, type UIState } from '@/stores/state'
import { DERIVE, GRAPH } from '@/advice/derive'
import { hasUserData } from '@/demo/build'
import { trapFocus, releaseFocus } from '@/ui/focus'
import type { DB, GraphMark, GraphNode, GraphRole } from '@/domain/types'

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
      RENDER.recent();
      RENDER.blank();
      RENDER.score();
      RENDER.seal();
      RENDER.adviceEntry();
      RENDER.summary();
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
      var kicker = RENDER.node('p', 'reminder__kicker', '');
      kicker.appendChild(RENDER.node('i', ''));
      kicker.appendChild(document.createTextNode(
        list.length > 1 ? '昨天你接下了 ' + list.length + ' 条' : '昨天你接了这一条'));
      card.appendChild(kicker);

      list.forEach(function (item) {
        var wrap = RENDER.node('div', 'reminder__item');
        wrap.appendChild(RENDER.node('p', 'reminder__text', item.advice.action));
        wrap.appendChild(RENDER.node('p', 'reminder__meta', '接于 ' + UTIL.monthDay(item.dayKey)));

        var actions = RENDER.node('div', 'reminder__actions');
        var done = RENDER.node<HTMLButtonElement>('button', 'btn-dark', '已完成');
        done.type = 'button';
        done.setAttribute('data-action', 'reminder-done');
        done.setAttribute('data-id', item.advice.id);
        var drop = RENDER.node<HTMLButtonElement>('button', 'link-btn', '今天算了');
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

      var item = RENDER.node('div', 'advice-card');
      var top = RENDER.node('div', 'advice-card__top');
      top.appendChild(RENDER.node('span', 'advice-kind', advice.kind === 'content' ? '学什么' : '怎么学'));
      top.appendChild(RENDER.node('span', 'advice-dur', advice.duration));
      item.appendChild(top);
      item.appendChild(RENDER.node('p', 'advice-text', advice.text));
      item.appendChild(RENDER.node('p', 'advice-success', '什么算成功：' + advice.success));
      item.appendChild(RENDER.node('p', 'advice-reason', '为什么给这条：' + advice.reason));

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
      var accept = RENDER.node<HTMLButtonElement>('button', 'btn-accept', '接受');
      accept.type = 'button';
      accept.setAttribute('data-action', 'advice-accept');
      accept.setAttribute('data-id', advice.id);
      if (limitReached) accept.disabled = true;
      var skip = RENDER.node<HTMLButtonElement>('button', 'btn-skip', '不用');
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
        var cancel = RENDER.node<HTMLButtonElement>('button', 'link-btn', '先不作废');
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
      var key = UTIL.today();
      var date = UTIL.parseDayKey(key);
      var day = STATE.db.days[key];
      el('todayDate').textContent = (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日';
      el('todayMeta').textContent =
        key + ' · ' + CONFIG.WEEKDAY_NAMES[date.getDay()] + ' · ' + UTIL.isoWeek(date);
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
        RENDER.summary();
        return;
      }
      region.hidden = false;

      var head = RENDER.node('div', 'block-head');
      head.appendChild(RENDER.node('h2', 'section-title', '今天的记录'));
      head.appendChild(RENDER.node('span', 'section-note', day.entries.length + ' 条'));
      var list = RENDER.node('ul', 'entry-list');

      day.entries.forEach(function (entry) {
        var item = RENDER.node('li', 'entry-item');
        var meta = RENDER.node('div', 'entry-item__meta');
        meta.appendChild(RENDER.node('span', 'entry-item__time num', entry.at));
        if (entry.source === 'advice') meta.appendChild(RENDER.node('span', 'tag', '来自建议'));
        item.appendChild(meta);
        item.appendChild(RENDER.node('p', 'entry-item__text', entry.text));
        list.appendChild(item);
      });

      region.replaceChildren(head, list);
      RENDER.summary();
    },
    recent: function () {
      var region = el('recentRegion');
      if (!region) return;
      var todayKey = UTIL.today();
      var day = STATE.db.days[todayKey];
      if (day && day.entries.length) {
        region.replaceChildren();
        region.hidden = true;
        return;
      }
      region.hidden = false;

      var keys = Object.keys(STATE.db.days).filter(function (key) {
        var item = STATE.db.days[key];
        return item && item.entries.length && key !== todayKey;
      }).sort().reverse().slice(0, 3);

      var head = RENDER.node('div', 'recent-head');
      head.appendChild(RENDER.node('h2', 'section-title', '最近记下的三条'));
      var all = RENDER.node<HTMLButtonElement>('button', 'link-btn', '看全部 →');
      all.type = 'button';
      all.setAttribute('data-action', 'recent-goto');
      head.appendChild(all);

      var list = RENDER.node('ul', 'recent-list');
      keys.forEach(function (key) {
        var item = STATE.db.days[key];
        var firstEntry = item.entries[0];
        var date = UTIL.parseDayKey(key);
        var row = RENDER.node('li', 'recent-item');
        row.appendChild(RENDER.node('span', 'recent-item__date',
          UTIL.monthDay(key) + ' · ' + CONFIG.WEEKDAY_NAMES[date.getDay()]));
        row.appendChild(RENDER.node('span', 'recent-item__text', firstEntry.text));
        var tail = RENDER.node('span', 'recent-item__tail');
        tail.appendChild(RENDER.node('span', 'recent-item__time num', firstEntry.at || ''));
        tail.appendChild(RENDER.node('span', 'recent-item__score num', item.score ? item.score + ' 分' : '—'));
        row.appendChild(tail);
        list.appendChild(row);
      });
      if (!keys.length) {
        var empty = RENDER.node('li', 'recent-item');
        empty.appendChild(RENDER.node('span', 'recent-item__date', '—'));
        empty.appendChild(RENDER.node('span', 'recent-item__text', '还没有更早的记录'));
        empty.appendChild(RENDER.node('span', 'recent-item__tail', ''));
        list.appendChild(empty);
      }

      region.replaceChildren(
        head,
        list,
        RENDER.node('p', 'recent-foot', '只是回看。今天不写也不会在这里多出一行提醒。')
      );
    },
    summary: function () {
      var region = el('summaryRegion');
      if (!region) return;
      var day = STATE.db.days[UTIL.today()];
      var entries = day ? day.entries : [];
      var score = day ? day.score : null;
      var accepted = DERIVE.acceptedCount(day);
      var rows = [
        ['记录', entries.length + ' 条'],
        ['日分', score === null ? '还没给' : String(score)],
        ['归因', day && day.cause ? day.cause : '—'],
        ['建议', day && day.sealed ? ((day.advices || []).length + ' 条 · 接 ' + accepted) : '封存后生成']
      ];
      var card = RENDER.node('div', 'card card--soft summary');
      rows.forEach(function (row) {
        var line = RENDER.node('div', 'summary__row');
        line.appendChild(RENDER.node('span', 'summary__label', row[0]));
        line.appendChild(RENDER.node('span', 'summary__value', row[1]));
        card.appendChild(line);
      });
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
        var button = RENDER.node<HTMLButtonElement>('button', 'score-btn' + (score === value ? ' is-active' : ''));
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
        var cause = RENDER.node('div', 'cause-block');
        cause.appendChild(RENDER.node('p', 'cause-note', '卡在哪一层 · 只问这一次'));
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
      RENDER.summary();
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

      var card = RENDER.node('section', 'blank-block');
      card.setAttribute('aria-label', '空白日原因');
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
        var button = RENDER.node<HTMLButtonElement>('button', 'seal-btn', day.sealed ? '再生成一批建议' : '生成建议');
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
      RENDER.summary();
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

      RENDER.streamModes(keys);
      RENDER.streamFacts(keys);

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
    streamModes: function (keys) {
      var host = el('streamModes');
      if (!host) return;
      var expanded = STATE.ui.expandedDates;
      var visible = keys || [];
      var allOpen = visible.length > 0 && visible.every(function (key) {
        return expanded.indexOf(key) > -1;
      });
      var anyOpen = visible.some(function (key) {
        return expanded.indexOf(key) > -1;
      });
      var modes: [string, string, boolean][] = [
        ['collapse', '全部收起', !anyOpen],
        ['expand', '全部展开', allOpen]
      ];
      host.replaceChildren.apply(host, modes.map(function (mode) {
        var button = RENDER.node<HTMLButtonElement>('button', 'pill' + (mode[2] ? ' is-active' : ''), mode[1]);
        button.type = 'button';
        button.setAttribute('data-action', 'stream-mode');
        button.setAttribute('data-mode', mode[0]);
        button.setAttribute('aria-pressed', mode[2] ? 'true' : 'false');
        return button;
      }));
    },
    streamFacts: function (keys) {
      var host = el('streamFacts');
      if (!host) return;
      var entries = 0;
      var low = 0;
      var blank = 0;
      keys.forEach(function (key) {
        var day = STATE.db.days[key];
        entries += day.entries.length;
        if (day.score !== null && day.score <= 2) low += 1;
        if (day.blank) blank += 1;
      });
      var card = RENDER.node('div', 'card card--soft side-card');
      var head = RENDER.node('div', 'side-card__head');
      head.appendChild(RENDER.node('span', 'section-title', '这一页的事实'));
      card.appendChild(head);
      var rows: [string, string][] = [
        ['天数', String(keys.length)],
        ['条目', String(entries)],
        ['低分（≤2）', String(low)],
        ['空白', String(blank)]
      ];
      rows.forEach(function (row) {
        var line = RENDER.node('div', 'summary__row');
        line.appendChild(RENDER.node('span', 'summary__label', row[0]));
        line.appendChild(RENDER.node('span', 'summary__value num', row[1]));
        card.appendChild(line);
      });
      host.replaceChildren(card);
    },
    streamDate: function (key) {
      var date = UTIL.parseDayKey(key);
      return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + CONFIG.WEEKDAY_NAMES[date.getDay()];
    },
    streamDay: function (key) {
      var day = STATE.db.days[key];
      var open = STATE.ui.expandedDates.indexOf(key) > -1;
      var wrap = RENDER.node('div', 'stream-group');
      wrap.setAttribute('data-key', key);

      var row = RENDER.node<HTMLButtonElement>('button', 'stream-row stream-row--day');
      row.type = 'button';
      row.setAttribute('data-action', 'stream-day');
      row.setAttribute('data-date', key);
      row.setAttribute('aria-expanded', open ? 'true' : 'false');

      var date = RENDER.node('span', 'stream-day__date');
      var caret = RENDER.node('i', 'caret' + (open ? ' is-open' : ''));
      caret.setAttribute('aria-hidden', 'true');
      date.appendChild(caret);
      date.appendChild(document.createTextNode(RENDER.streamDate(key)));
      row.appendChild(date);
      row.appendChild(RENDER.node('span', 'stream-day__count',
        day.entries.length ? day.entries.length + ' 条' : '没写'));
      row.appendChild(RENDER.node('span', '', ''));
      row.appendChild(RENDER.node('span', '', ''));
      row.appendChild(RENDER.node('span', 'stream-day__score num' + (day.score !== null && day.score <= 2 ? ' is-low' : ''),
        day.score === null ? '—' : day.score + ' 分'));
      wrap.appendChild(row);

      if (!open) return wrap;

      var body = RENDER.node('div', 'stream-rows');
      if (!day.entries.length) {
        var blankRow = RENDER.node('div', 'stream-row stream-row--entry');
        blankRow.appendChild(RENDER.node('span', '', ''));
        blankRow.appendChild(RENDER.node('span', 'stream-entry__text is-blank', day.blank ? '没写 · ' + day.blank : '没写'));
        blankRow.appendChild(RENDER.node('span', '', ''));
        blankRow.appendChild(RENDER.node('span', 'stream-entry__time num', '—'));
        blankRow.appendChild(RENDER.node('span', '', ''));
        body.appendChild(blankRow);
      } else {
        day.entries.forEach(function (entry) {
          body.appendChild(RENDER.streamEntry(entry));
        });
      }
      wrap.appendChild(body);
      return wrap;
    },
    streamEntry: function (entry) {
      var confirming = STATE.ui.deleteConfirm === entry.id;
      var row = RENDER.node('div', 'stream-row stream-row--entry' + (confirming ? ' is-confirming' : ''));
      row.appendChild(RENDER.node('span', '', ''));
      row.appendChild(RENDER.node('span', 'stream-entry__text', entry.text));

      var tags = RENDER.node('span', 'stream-entry__tags');
      if (entry.source === 'advice') tags.appendChild(RENDER.node('span', 'tag', '来自建议'));
      row.appendChild(tags);

      row.appendChild(RENDER.node('span', 'stream-entry__time num', entry.at || '—'));

      var action = RENDER.node('span', 'stream-entry__action');
      if (confirming) {
        var confirm = RENDER.node('span', 'stream-entry__confirm');
        confirm.appendChild(RENDER.node('span', 'stream-entry__confirm-text', '删掉这一行？'));
        var yes = RENDER.node<HTMLButtonElement>('button', 'link-btn stream-entry__danger', '删掉');
        yes.type = 'button';
        yes.setAttribute('data-action', 'entry-delete-confirm');
        yes.setAttribute('data-id', entry.id);
        var no = RENDER.node<HTMLButtonElement>('button', 'link-btn', '取消');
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
      if (!summary) return null;
      var offset = DERIVE.clampWeeklyOffset(STATE.db, UTIL.today(), STATE.ui.weeklyOffset);
      var stats = DERIVE.weeklyStats(STATE.db, UTIL.today(), offset);
      var scope = stats.isCurrent ? '本周' : '这一周';

      RENDER.weeklySwitch(stats);
      summary.textContent = stats.dayCount
        ? scope + ' ' + stats.dayCount + ' 天有记录，日均分 ' + stats.avgText + '，' +
          (stats.will ? '意愿 ' + stats.will : '意愿还没给')
        : scope + '还没有记录。';

      RENDER.weeklyChart(stats);
      RENDER.weeklyDistribution(stats);
      RENDER.weeklyWill(stats);
      RENDER.weeklyFacts(stats);
      // 渲染层只读：把夹紧后的周偏移交回 INIT 写进会话状态
      return { offset: stats.offset };
    },
    weeklySwitch: function (stats) {
      var range = DERIVE.weeklyOffsetRange(STATE.db, UTIL.today());
      el('weeklyRange').textContent =
        UTIL.monthDay(stats.monday) + ' – ' + UTIL.monthDay(stats.sunday);
      el('weeklyWeekKey').textContent = stats.weekKey;
      el('weeklyNowTag').textContent = stats.isCurrent ? ' · 本周' : '';
      var prev = el<HTMLButtonElement>('weeklyPrev');
      var next = el<HTMLButtonElement>('weeklyNext');
      prev.disabled = stats.offset <= range.min;
      next.disabled = stats.offset >= range.max;
      el('weeklyReset').hidden = stats.isCurrent;
    },
    weeklyChart: function (stats) {
      var host = el('weeklyChart');
      var points = DERIVE.chartPoints(STATE.db, UTIL.today(), stats.offset);
      var hasScore = points.some(function (point) { return point.score !== null; });
      if (!hasScore) {
        host.replaceChildren(RENDER.node('p', 'weekly-empty', '这一周还没有打过分的日子。'));
        return;
      }

      var NS = 'http://www.w3.org/2000/svg';
      var width = 640;
      var height = 250;
      var left = 34;
      var right = 26;
      var top = 16;
      var bottom = 46;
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
        class: 'chart',
        viewBox: '0 0 ' + width + ' ' + height,
        role: 'img',
        'aria-label': '这一周的日分折线，没有分数的日子断开'
      });

      [5, 4, 3, 2, 1].forEach(function (score) {
        if (score >= 2 && score <= 4) {
          svg.appendChild(make('line', {
            class: 'chart-dash',
            x1: left,
            y1: yAt(score),
            x2: width - right,
            y2: yAt(score)
          }));
        }
        var label = make('text', { x: left - 10, y: yAt(score) + 4, 'text-anchor': 'end' });
        label.textContent = String(score);
        svg.appendChild(label);
      });

      var index;
      for (index = 1; index < count; index += 1) {
        var previous = points[index - 1];
        var current = points[index];
        if (previous.score === null || current.score === null) continue;
        svg.appendChild(make('line', {
          class: 'chart-line',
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
            class: 'chart-dot',
            cx: xAt(position),
            cy: yAt(point.score),
            r: 4
          }));
        }
        if (position === 0 || position === count - 1 || position % labelEvery === 0) {
          var date = UTIL.parseDayKey(point.key);
          var tick = make('text', {
            class: 'chart-x',
            x: xAt(position),
            y: height - bottom + 20,
            'text-anchor': 'middle'
          });
          tick.textContent = (date.getMonth() + 1) + '/' + date.getDate();
          svg.appendChild(tick);
        }
        svg.appendChild(make('circle', {
          class: 'chart-ghost',
          cx: xAt(position),
          cy: height - bottom + 32,
          r: 1.6
        }));
      });

      host.replaceChildren(svg);
    },
    weeklyDistribution: function (stats) {
      var host = el('weeklyDist');
      var card = RENDER.node('div', 'card card--soft side-card');
      var head = RENDER.node('div', 'side-card__head');
      head.appendChild(RENDER.node('span', 'section-title', '分数分布'));
      var note = RENDER.node('span', 'section-note', '');
      note.id = 'weeklyDistNote';
      note.textContent = stats.scoredCount ? '有分 ' + stats.scoredCount + ' 天' : '';
      head.appendChild(note);
      card.appendChild(head);

      if (!stats.scoredCount) {
        card.appendChild(RENDER.node('p', 'weekly-empty', '这一周还没有分数。'));
        host.replaceChildren(card);
        return;
      }
      var max = Math.max.apply(null, stats.distribution);
      stats.distribution.forEach(function (count, index) {
        var row = RENDER.node('div', 'dist-row');
        row.appendChild(RENDER.node('span', 'dist-label', (index + 1) + ' ' + CONFIG.SCORE_NAMES[index]));
        var track = RENDER.node('span', 'dist-track');
        var fill = RENDER.node('i', '');
        fill.style.width = (max ? Math.round((count / max) * 100) : 0) + '%';
        track.appendChild(fill);
        row.appendChild(track);
        row.appendChild(RENDER.node('span', 'dist-count', count + ' 天'));
        card.appendChild(row);
      });
      host.replaceChildren(card);
    },
    weeklyWill: function (stats) {
      var host = el('weeklyWill');
      var buttons = CONFIG.WILL_NAMES.map(function (name, index) {
        var value = index + 1;
        var active = stats.will === value;
        var button = RENDER.node<HTMLButtonElement>('button', 'will-btn' + (active ? ' is-active' : ''));
        button.type = 'button';
        button.setAttribute('data-action', 'weekly-will');
        button.setAttribute('data-will', String(value));
        button.setAttribute('data-week', stats.weekKey);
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
    weeklyFacts: function (stats) {
      var host = el('weeklyFacts');
      if (!host) return;
      var blanks = 0;
      stats.keys.forEach(function (key) {
        var day = STATE.db.days[key];
        if (day && day.blank) blanks += 1;
      });
      var card = RENDER.node('div', 'card card--soft side-card');
      var head = RENDER.node('div', 'side-card__head');
      head.appendChild(RENDER.node('span', 'section-title', '这一周的事实'));
      card.appendChild(head);
      var rows: [string, string][] = [
        ['有记录', stats.dayCount + ' 天'],
        ['有打分', stats.scoredCount + ' 天'],
        ['日均', stats.avgText],
        ['空白', blanks + ' 天']
      ];
      rows.forEach(function (row) {
        var line = RENDER.node('div', 'summary__row');
        line.appendChild(RENDER.node('span', 'summary__label', row[0]));
        line.appendChild(RENDER.node('span', 'summary__value num', row[1]));
        card.appendChild(line);
      });
      host.replaceChildren(card);
    },
    graph: function () {
      var board = el('tdsBoard');
      if (!board) return;
      RENDER.graphSideHow();
      RENDER.graphSideGap();

      var nodes = GRAPH.allNodes(STATE.db);
      var selected = STATE.ui.graphSelectedId ? GRAPH.findNode(nodes, STATE.ui.graphSelectedId) : null;

      var head = RENDER.node('div', 'tds-board__head');
      head.appendChild(RENDER.node('h2', 'tds-board__title', 'to do 来源图'));
      var tools = RENDER.node('div', 'tds-board__tools');
      tools.appendChild(RENDER.node('span', 'tds-board__meta', nodes.length ? '共 ' + nodes.length + ' 格' : '由你自己梳理'));
      var addBtn = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn', '＋ 新建节点');
      addBtn.type = 'button';
      addBtn.setAttribute('data-action', 'graph-add-root');
      tools.appendChild(addBtn);
      head.appendChild(tools);

      var wrap = RENDER.node('div', 'tds-board');
      wrap.appendChild(head);

      if (!nodes.length) {
        var empty = RENDER.node('div', 'tds-empty');
        empty.appendChild(RENDER.node('p', 'tds-empty__title', '这棵树还是空的'));
        var body = RENDER.node('p', 'tds-empty__body');
        body.appendChild(document.createTextNode('TDS 图不是从日志里长出来的，它由你自己梳理：'));
        body.appendChild(document.createElement('br'));
        body.appendChild(document.createTextNode('先把一个目标或一件要做的事写下来，再往下挂领域、待办和细项。'));
        empty.appendChild(body);
        var first = RENDER.node<HTMLButtonElement>('button', 'btn-dark', '＋ 新建第一格');
        first.type = 'button';
        first.setAttribute('data-action', 'graph-add-root');
        empty.appendChild(first);
        wrap.appendChild(empty);
        board.replaceChildren(wrap);
        return;
      }

      wrap.appendChild(RENDER.graphEditor(nodes, selected));

      var scroll = RENDER.node('div', 'tds-scroll');
      scroll.id = 'tdsScroll';
      var tree = RENDER.node('div', 'tds-tree');
      tree.id = 'tdsTree';
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'tds-lines');
      svg.setAttribute('aria-hidden', 'true');
      tree.appendChild(svg);

      var rootBranch = RENDER.node('div', 'tds-branch');
      var rootNode = RENDER.node('div', 'tds-node tds-node--root');
      rootNode.setAttribute('data-root', '1');
      rootNode.appendChild(RENDER.node('p', 'tds-node__text', 'to do 来源图'));
      rootNode.appendChild(RENDER.node('p', 'tds-node__meta', '根'));
      rootBranch.appendChild(rootNode);
      var roots = GRAPH.roots(nodes);
      if (roots.length) {
        var rootKids = RENDER.node('div', 'tds-kids');
        roots.forEach(function (root) {
          rootKids.appendChild(RENDER.graphBranch(nodes, root));
        });
        rootBranch.appendChild(rootKids);
      }
      tree.appendChild(rootBranch);
      scroll.appendChild(tree);
      wrap.appendChild(scroll);
      board.replaceChildren(wrap);

      window.requestAnimationFrame(RENDER.graphLines);
      window.setTimeout(RENDER.graphLines, 0);
      RENDER.graphReveal();
    },
    graphEditor: function (nodes: GraphNode[], node: GraphNode | null) {
      if (!node) {
        var hint = RENDER.node('div', 'tds-editor tds-editor--hint');
        hint.appendChild(RENDER.node('p', 'tds-editor__hint',
          '添加节点默认是 S 来源；你把某个节点手动改成 D 后，再在它下面添加默认就是 L 细项。点任意一格可以改名、改角色、改标注、折叠或删除，整棵树由你自己维护。'));
        return hint;
      }
      var parent = node.parentId ? GRAPH.findNode(nodes, node.parentId) : null;
      var kids = GRAPH.childrenOf(nodes, node.id);
      var editor = RENDER.node('div', 'tds-editor');

      // 第一行：名字
      var row1 = RENDER.node('div', 'tds-editor__row');
      row1.appendChild(RENDER.graphRoleBadge(node.role));
      row1.appendChild(RENDER.node('span', 'tds-editor__label', '名字'));
      var input = RENDER.node<HTMLInputElement>('input', 'tds-editor__input');
      input.id = 'tdsEditInput';
      input.type = 'text';
      input.maxLength = 40;
      input.autocomplete = 'off';
      input.value = node.text;
      input.setAttribute('aria-label', '节点名字');
      row1.appendChild(input);
      var save = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn tds-chipbtn--solid', '保存名字');
      save.type = 'button';
      save.setAttribute('data-action', 'graph-rename');
      row1.appendChild(save);
      editor.appendChild(row1);

      // 第二行：角色与标记
      var row2 = RENDER.node('div', 'tds-editor__row');
      row2.appendChild(RENDER.node('span', 'tds-editor__label', '角色'));
      var roleOpts: Array<[GraphRole, string]> = [['S', 'S 来源'], ['D', 'D 待办']];
      if (parent && parent.role === 'D') roleOpts.push(['L', 'L 细项']);
      roleOpts.forEach(function (opt) {
        var roleBtn = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn' + (node.role === opt[0] ? ' is-active' : ''), opt[1]);
        roleBtn.type = 'button';
        roleBtn.setAttribute('data-action', 'graph-role');
        roleBtn.setAttribute('data-role', opt[0]);
        row2.appendChild(roleBtn);
      });
      if (node.role === 'D') {
        row2.appendChild(RENDER.node('span', 'tds-editor__label tds-editor__label--gap', '标记'));
        var markOpts: Array<[GraphMark, string]> = [['key', '重点'], ['unmastered', '未掌握'], ['mastered', '已掌握']];
        markOpts.forEach(function (opt) {
          var markBtn = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn' + (node.mark === opt[0] ? ' is-active' : ''), opt[1]);
          markBtn.type = 'button';
          markBtn.setAttribute('data-action', 'graph-mark');
          markBtn.setAttribute('data-mark', opt[0]);
          row2.appendChild(markBtn);
        });
      } else {
        row2.appendChild(RENDER.node('span', 'tds-editor__msg',
          node.role === 'S' ? 'S 节点不打状态' : 'L 不单独打状态，随 D 一起结束'));
      }
      editor.appendChild(row2);

      // 第三行：结构操作与删除
      var row3 = RENDER.node('div', 'tds-editor__row');
      if (node.role === 'S' || node.role === 'D') {
        var addChild = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn', '＋ 子节点');
        addChild.type = 'button';
        addChild.setAttribute('data-action', 'graph-add-child');
        addChild.title = node.role === 'D' ? 'D 下面新节点默认是 L 细项' : '新节点默认是 S 来源';
        row3.appendChild(addChild);
      }
      var up = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn', '前移');
      up.type = 'button';
      up.setAttribute('data-action', 'graph-up');
      row3.appendChild(up);
      var down = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn', '后移');
      down.type = 'button';
      down.setAttribute('data-action', 'graph-down');
      row3.appendChild(down);
      if (kids.length) {
        var fold = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn', node.collapsed ? '展开' : '折叠');
        fold.type = 'button';
        fold.setAttribute('data-action', 'graph-collapse');
        fold.setAttribute('data-id', node.id);
        row3.appendChild(fold);
      }
      row3.appendChild(RENDER.node('span', 'tds-editor__spacer'));
      if (STATE.ui.graphDelAsk) {
        row3.appendChild(RENDER.node('span', 'tds-editor__confirm',
          '删掉「' + GRAPH.short(node.text, 8) + '」' +
          (kids.length ? '和它下面的 ' + GRAPH.hiddenCount(nodes, node.id) + ' 格' : '') + '？'));
        var yes = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn tds-chipbtn--solid', '确定删除');
        yes.type = 'button';
        yes.setAttribute('data-action', 'graph-del-yes');
        row3.appendChild(yes);
        var no = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn', '取消');
        no.type = 'button';
        no.setAttribute('data-action', 'graph-del-no');
        row3.appendChild(no);
      } else {
        var del = RENDER.node<HTMLButtonElement>('button', 'tds-chipbtn is-danger', '删除这一格');
        del.type = 'button';
        del.setAttribute('data-action', 'graph-delete');
        row3.appendChild(del);
      }
      editor.appendChild(row3);
      return editor;
    },
    graphBranch: function (nodes: GraphNode[], node: GraphNode): HTMLElement {
      var branch = RENDER.node('div', 'tds-branch');
      branch.appendChild(RENDER.graphNode(nodes, node));
      var kids = node.collapsed ? [] : GRAPH.childrenOf(nodes, node.id);
      if (kids.length) {
        var kidsWrap = RENDER.node('div', 'tds-kids');
        kids.forEach(function (child) {
          kidsWrap.appendChild(RENDER.graphBranch(nodes, child));
        });
        branch.appendChild(kidsWrap);
      }
      return branch;
    },
    graphNode: function (nodes: GraphNode[], node: GraphNode): HTMLElement {
      var kids = GRAPH.childrenOf(nodes, node.id);
      var parent = node.parentId ? GRAPH.findNode(nodes, node.parentId) : null;
      var ended = node.role === 'L' && parent && parent.role === 'D' && parent.mark === 'mastered';
      var cls = 'tds-node tds-node--' + node.role;
      if (STATE.ui.graphSelectedId === node.id) cls += ' is-selected';
      if (node.role === 'D' && node.mark === 'mastered') cls += ' is-mastered';
      if (ended) cls += ' is-ended';
      var box = RENDER.node('div', cls);
      box.setAttribute('data-id', node.id);
      box.setAttribute('data-parent', node.parentId || '');
      box.setAttribute('data-action', 'graph-select');
      box.setAttribute('role', 'button');
      box.setAttribute('tabindex', '0');
      box.title = ended ? '已随 D 一起结束' : '点一下选中这一格';

      var top = RENDER.node('div', 'tds-node__top');
      top.appendChild(RENDER.graphRoleBadge(node.role));
      if (node.role === 'D' && node.mark) {
        var markNames: Record<string, string> = { key: '重点', unmastered: '未掌握', mastered: '已掌握' };
        top.appendChild(RENDER.node('span', 'tds-mark tds-mark--' + node.mark, markNames[node.mark]));
      }
      box.appendChild(top);
      box.appendChild(RENDER.node('p', 'tds-node__text', node.text));

      if (node.role === 'D') {
        var lcount = kids.filter(function (c) { return c.role === 'L'; }).length;
        if (lcount) box.appendChild(RENDER.node('p', 'tds-node__meta', '细项 L · ' + lcount + ' 条'));
      }

      if (kids.length) {
        var hidden = GRAPH.hiddenCount(nodes, node.id);
        var fold = RENDER.node<HTMLButtonElement>('button', 'tds-fold' + (node.collapsed ? ' is-collapsed' : ''));
        fold.type = 'button';
        fold.setAttribute('data-action', 'graph-collapse');
        fold.setAttribute('data-id', node.id);
        fold.setAttribute('aria-label', node.collapsed ? '展开，下面还藏着 ' + hidden + ' 格' : '折叠');
        fold.title = node.collapsed ? '展开 · 下面还藏着 ' + hidden + ' 格' : '折叠起来';
        if (node.collapsed) fold.textContent = String(hidden);
        else fold.appendChild(RENDER.node('span', 'tds-fold__minus'));
        box.appendChild(fold);
      }
      return box;
    },
    graphRoleBadge: function (role: string): HTMLElement {
      var badge = RENDER.node('span', 'tds-role tds-role--' + role, role);
      badge.setAttribute('aria-hidden', 'true');
      return badge;
    },
    graphSideHow: function () {
      var host = el('tdsSideHow');
      if (!host) return;
      var card = RENDER.node('div', 'card card--soft tds-note');
      card.appendChild(RENDER.node('h2', 'tds-note__title', '三种节点'));
      var rows: Array<[string, string]> = [
        ['S 来源', '路径上的来源节点：目标、领域、知识点，回答“从哪来”。不打状态。'],
        ['D 待办', '路径终点的待办，就是“要做什么”的那一件。用标记表达状态：重点 / 未掌握 / 已掌握。'],
        ['L 细项', 'D 下面单拎出来的细项，本质仍属于这个 D，只是摆出来方便看，不单独打状态。']
      ];
      rows.forEach(function (row) {
        var p = RENDER.node('p');
        p.appendChild(RENDER.node('b', '', row[0]));
        p.appendChild(document.createTextNode(row[1]));
        card.appendChild(p);
      });
      card.appendChild(RENDER.node('p', 'tds-note__foot',
        '添加的节点默认是 S 来源；你把某个节点手动改成 D 后，再在它下面添加默认就是 L 细项。L 只挂在 D 下面。不用打勾：D 标成「已掌握」，它下面的 L 就一并视为结束。'));
      host.replaceChildren(card);
    },
    graphSideGap: function () {
      var host = el('tdsSideGap');
      if (!host) return;
      var card = RENDER.node('div', 'card card--soft tds-note');
      card.appendChild(RENDER.node('h2', 'tds-note__title', '它给建议系统当参照'));
      [
        '某个 D 标成「已掌握」，会建议同一个父节点下排在下一位的 D；这一格下面有 L 时，点名到细项。',
        '标了「未掌握」的，会建议回到它或它的 L；标了「重点」的，会建议拆得更细。',
        '日志里写到某一格、系统判断可能学完了，会给一条“去学下一格”——你接受才把它记成已掌握，不接受什么也不改。'
      ].forEach(function (text) {
        card.appendChild(RENDER.node('p', '', text));
      });
      card.appendChild(RENDER.node('p', 'tds-note__foot',
        '这里没有完成率，不设截止日期，不显示“还剩几项没做”，也不催办。「已掌握」只是一个标记，不是业绩。'));
      host.replaceChildren(card);
    },
    graphReveal: function () {
      var box = el('tdsScroll');
      if (!box || !STATE.ui.graphSelectedId) return;
      var target = box.querySelector('.tds-node.is-selected') as HTMLElement | null;
      if (!target) return;
      var b = box.getBoundingClientRect();
      var r = target.getBoundingClientRect();
      if (r.left < b.left + 14) box.scrollLeft -= (b.left + 14 - r.left);
      else if (r.right > b.right - 14) box.scrollLeft += (r.right - (b.right - 14));
      if (r.top < b.top + 14) box.scrollTop -= (b.top + 14 - r.top);
      else if (r.bottom > b.bottom - 14) box.scrollTop += (r.bottom - (b.bottom - 14));
    },
    graphLines: function () {
      if (STATE.ui.page !== 'graph') return;
      var tree = el('tdsTree');
      if (!tree) return;
      var svg = tree.querySelector('.tds-lines') as SVGSVGElement | null;
      if (!svg) return;
      var rect = tree.getBoundingClientRect();
      var w = Math.max(tree.scrollWidth, Math.round(rect.width));
      var h = Math.max(tree.scrollHeight, Math.round(rect.height));
      if (!w || !h) return;
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);

      var byId: Record<string, Element> = {};
      var nodeEls = Array.prototype.slice.call(tree.querySelectorAll('.tds-node')) as HTMLElement[];
      nodeEls.forEach(function (n) {
        var id = n.getAttribute('data-id');
        if (id) byId[id] = n;
      });
      var root = tree.querySelector('.tds-node--root');
      var out = '';
      nodeEls.forEach(function (child) {
        if (child.getAttribute('data-root')) return;
        var pid = child.getAttribute('data-parent') || '';
        var parent = pid ? byId[pid] : root;
        if (!parent) return;
        var pr = parent.getBoundingClientRect();
        var cr = child.getBoundingClientRect();
        var x1 = pr.right - rect.left;
        var y1 = pr.top + pr.height / 2 - rect.top;
        var x2 = cr.left - rect.left;
        var y2 = cr.top + cr.height / 2 - rect.top;
        var dx = Math.max(20, (x2 - x1) / 2);
        out += '<path d="M' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
          ' C' + (x1 + dx).toFixed(1) + ' ' + y1.toFixed(1) + ' ' +
          (x2 - dx).toFixed(1) + ' ' + y2.toFixed(1) + ' ' +
          x2.toFixed(1) + ' ' + y2.toFixed(1) + '"></path>';
      });
      svg.innerHTML = out;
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

      var settings = STATE.db.settings;
      var customState = el('customModelState');
      if (customState) {
        if (settings.modelName && settings.modelKey) {
          customState.textContent = '已配置 · ' + settings.modelName + ' · key ' + UTIL.maskKey(settings.modelKey);
        } else if (CONFIG.LLM_PROXY_ENDPOINT) {
          customState.textContent = '未配置 · 使用内置免费模型';
        } else {
          customState.textContent = '未配置 · 只用本地规则';
        }
      }
      var enhanceOn = settings.modelEnhance !== false;
      var enhanceState = el('modelEnhanceState');
      if (enhanceState) {
        enhanceState.textContent = enhanceOn
          ? '已开启 · 封存时用模型增强建议'
          : '已关闭 · 只用本地规则，不发出任何请求';
      }
      var enhanceBtn = el<HTMLButtonElement>('modelEnhanceBtn');
      if (enhanceBtn) enhanceBtn.textContent = enhanceOn ? '关闭模型增强' : '开启模型增强';
      var modelClear = el('modelClear');
      if (modelClear) modelClear.hidden = !(settings.modelName || settings.modelKey);
      var modelNote = el('modelNote');
      if (modelNote) {
        modelNote.textContent = STATE.ui.modelNote;
        modelNote.hidden = !STATE.ui.modelNote;
      }

      // 演示数据行：未载入 / 已载入（纯演示）/ 已载入（含用户自己的内容）
      var demoState = el('demoState');
      if (demoState) {
        var demoInjected = settings.sampleInjected;
        var demoLoad = el<HTMLButtonElement>('demoLoad');
        var demoLinks = el('demoLinks');
        var demoReload = el<HTMLButtonElement>('demoReload');
        var demoClear = el<HTMLButtonElement>('demoClear');
        if (!demoInjected) {
          demoState.textContent = '一套 8 周的示例记录，用来把五个页面一次看全；随时可以一键清除，不会删掉你自己加的内容。';
          if (demoLoad) demoLoad.hidden = false;
          if (demoLinks) demoLinks.hidden = true;
        } else {
          var demoDays = settings.sampleDays.slice().sort();
          var demoAnchor = demoDays.length ? UTIL.monthDay(demoDays[demoDays.length - 1]) : '';
          if (hasUserData(STATE.db)) {
            demoState.textContent = '已载入 · 其中包含你自己新增的内容。先「清除演示数据」再重新载入；清除只删演示内容，你自己的记录会保留。';
            if (demoReload) demoReload.disabled = true;
          } else {
            demoState.textContent = '已载入 · 以 ' + demoAnchor + ' 为今天。隔天再打开时，点「按今天重新载入」把整段示例挪到今天。';
            if (demoReload) demoReload.disabled = false;
          }
          if (demoLoad) demoLoad.hidden = true;
          if (demoLinks) demoLinks.hidden = false;
          if (demoClear) demoClear.hidden = false;
        }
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
      } else if (name === 'demo-load') {
        frame = RENDER.settingsFrame('载入演示数据', '演示数据只用于体验，全部是虚构内容。');
        frame.panel.appendChild(RENDER.node('p', 'confirm-text', '会先清空这台设备现有的记录，再载入演示数据；色调和模型设置保留。建议先导出。'));
        var demoActions = RENDER.node('div', 'settings-actions');
        var confirmDemo = RENDER.node<HTMLButtonElement>('button', 'button-primary', '确认载入');
        confirmDemo.type = 'button';
        confirmDemo.setAttribute('data-action', 'demo-confirm');
        var cancelDemo = RENDER.node<HTMLButtonElement>('button', 'button-quiet', '取消');
        cancelDemo.type = 'button';
        cancelDemo.setAttribute('data-action', 'settings-close');
        demoActions.appendChild(confirmDemo);
        demoActions.appendChild(cancelDemo);
        frame.panel.appendChild(demoActions);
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
        ['03', 'TDS 图是你自己梳理的', '节点可增删改：S 来源、D 待办、L 细项；D 上可标重点 / 未掌握 / 已掌握。']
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
