// INIT · 读库 → 清理 → 结算 → 绑定事件 → 渲染
// 由 legacy/index.legacy.html 的 S10 段平移而来
import { el } from '@/ui/dom'
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { STATE, pushNotice } from '@/stores/state'
import { ACTIONS } from '@/stores/actions'
import { LLM } from '@/advice/llm'
import { GRAPH } from '@/advice/derive'
import { RENDER } from '@/ui/render'
import { goPage, type PageName } from '@/router'

// A5/R2 · 路由收敛：goPage 是唯一跳转入口，init 不再持有 navigate 回调


export const INIT = {
    applyTheme: function () {
      var theme = CONFIG.THEMES.find(function (item) { return item.id === STATE.db.settings.theme; }) || CONFIG.THEMES[0];
      document.documentElement.setAttribute('data-theme', theme.id);
      el('themeName').textContent = theme.name;
      el('themeButton').setAttribute('aria-label', '当前色调：' + theme.name);
    },
    // A4 · 整页重绘编排归 INIT：render 不再反向依赖 init，TD 写回与下一帧画线留在这里
    all: function () {
      var scrollX = window.scrollX || 0;
      var scrollY = window.scrollY || 0;
      RENDER.today();
      RENDER.modal();
      RENDER.sampleBanner();
      RENDER.settingsModal();
      RENDER.onboarding();
      RENDER.renderNotices();
      if (STATE.ui.page === 'stream') RENDER.stream();
      else if (STATE.ui.page === 'weekly') RENDER.weekly();
      else if (STATE.ui.page === 'settings') RENDER.settings();
      else if (STATE.ui.page === 'td') INIT.paintTD();
      if (scrollX || scrollY) window.scrollTo(scrollX, scrollY);
    },
    // 渲染层只读 STATE：tds 返回派生出的 view，写回会话状态与下一帧画线都在这里
    paintTD: function (): void {
      var view = RENDER.tds();
      if (!view) return;
      STATE.ui.tdsEdges = view.edges;
      if (view.centerReset) {
        // 写回前先记下原中心：只有原本有中心却被重置时，才提示「先回到今天」
        var wasCenter = STATE.ui.center;
        STATE.ui.center = view.center ? view.center.id : '';
        STATE.ui.centerTrail = [];
        if (wasCenter) {
          pushNotice('那张卡片已经不在当前范围里了，先回到今天');
          RENDER.renderNotices();
        }
      } else if (!STATE.ui.center && view.center) {
        STATE.ui.center = view.center.id;
      }
      window.requestAnimationFrame(RENDER.tdsLines);
    },
    // F6 · silent 只切可见性、不重绘：启动时由 INIT.all 统一渲染一次
    setPage: function (page, silent?: boolean) {
      if (CONFIG.PAGES.indexOf(page) === -1) return;
      var changed = STATE.ui.page !== page;
      STATE.ui.page = page;
      document.querySelectorAll('.nav__item').forEach(function (button) {
        var active = button.getAttribute('data-page') === page;
        button.classList.toggle('is-active', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
      document.querySelectorAll('.page').forEach(function (section) {
        section.classList.toggle('is-active', section.getAttribute('data-page') === page);
      });
      if (changed) window.scrollTo(0, 0);
      if (silent === true) return;
      if (page === 'today') RENDER.today();
      if (page === 'stream') RENDER.stream();
      if (page === 'weekly') RENDER.weekly();
      if (page === 'settings') RENDER.settings();
      if (page === 'td') INIT.paintTD();
      if (page === 'today') {
        window.requestAnimationFrame(function () {
          var input = el('entryInput');
          if (input && STATE.ui.page === 'today') input.focus();
        });
      }
    },
    settle: function () {
      // A4 · 写盘组合已搬进 ACTIONS.settle；INIT 只负责调用与提示
      var result = ACTIONS.settle();
      if (result.clockBack) {
        pushNotice('设备日期似乎被回退了，本次不做结算。');
      } else if (result.changed && !result.saved) {
        pushNotice(CONFIG.SAVE_FAIL_NOTICE);
      } else if (result.futureDays > 0) {
        // F2 · 数据里有今天之后的日期时不停摆结算，只提示那几天先不处理
        pushNotice('数据里有今天之后的日期，那几天的建议先不结算。');
      }
    },
    limitInput: function () {
      var input = el<HTMLInputElement>('entryInput');
      var chars = Array.from(input.value);
      if (chars.length > CONFIG.MAX_ENTRY) {
        input.value = chars.slice(0, CONFIG.MAX_ENTRY).join('');
      }
      STATE.ui.draft = input.value;
      RENDER.inputMeta();
    },
    submitEntry: function () {
      var input = el<HTMLInputElement>('entryInput');
      var chars = Array.from(input.value.trim());
      if (!chars.length) {
        input.focus();
        return;
      }
      var text = chars.slice(0, CONFIG.MAX_ENTRY).join('');
      ACTIONS.record(text, { main: STATE.ui.composerMain });
      STATE.ui.composerMain = false;
      STATE.ui.draft = '';
      input.value = '';
      INIT.all();
      input.focus();
    },
    openAdviceModal: function () {
      var day = STATE.db.days[UTIL.today()];
      if (!day || !day.advices.length) return;
      STATE.ui.modal = 'advice';
      STATE.ui.skipOpen = '';
      STATE.ui.basisOpen = [];
      RENDER.modal();
      var close: any = document.querySelector('#modalRoot .modal__close');
      if (close) close.focus();
    },
    closeAdviceModal: function () {
      STATE.ui.modal = '';
      STATE.ui.skipOpen = '';
      STATE.ui.basisOpen = [];
      // RENDER.modal → releaseFocus 已把焦点还给触发元素（如「生成建议」按钮）；
      // 这里不再抢焦到输入框，否则 R9 的焦点还回失效
      RENDER.modal();
    },
    resetDataViews: function () {
      STATE.ui.draft = '';
      STATE.ui.composerMain = false;
      STATE.ui.expandedDates = [];
      STATE.ui.deleteConfirm = '';
      STATE.ui.modal = '';
      STATE.ui.skipOpen = '';
      STATE.ui.basisOpen = [];
      STATE.ui.center = '';
      STATE.ui.centerTrail = [];
      STATE.ui.tdsEdges = [];
      STATE.ui.tdsUndo = null;
      var input = el<HTMLInputElement>('entryInput');
      if (input) input.value = '';
    },
    closeSettingsModal: function () {
      STATE.ui.settingsModal = '';
      STATE.ui.importPending = null;
      STATE.ui.importVersion = 0;
      RENDER.settingsModal();
    },
    saveModelKey: function () {
      var input = el<HTMLInputElement>('modelKeyInput');
      if (!input) return;
      var result = ACTIONS.setModelKey(input.value);
      if (result.ok) {
        input.value = '';
        STATE.ui.modelNote = '已保存到这台设备。';
      } else if (result.reason === 'empty') {
        STATE.ui.modelNote = '先粘贴一个 key 再保存。';
      } else if (result.reason === 'space') {
        STATE.ui.modelNote = 'key 里不要有空格或换行。';
      } else if (result.reason === 'long') {
        STATE.ui.modelNote = '这个 key 太长了，没有保存。';
      } else {
        STATE.ui.modelNote = CONFIG.SAVE_FAIL_NOTICE;
      }
      RENDER.settings();
    },
    clearModelKey: function () {
      var result = ACTIONS.clearModelKey();
      STATE.ui.modelNote = result.ok ? '已清除，回到本地规则。' : CONFIG.SAVE_FAIL_NOTICE;
      RENDER.settings();
    },
    enhanceAdvices: function (dayKey) {
      var token = STATE.ui.llmToken + 1;
      STATE.ui.llmToken = token;
      if (STATE.ui.llmBusy) return;
      if (!STATE.db.settings.modelKey) return;
      var day = STATE.db.days[dayKey];
      if (!day || !day.sealed || !day.advices.length) return;
      var dbRef = STATE.db;
      STATE.ui.llmBusy = true;
      LLM.run(STATE.db, dayKey).then(function (result) {
        STATE.ui.llmBusy = false;
        if (STATE.db !== dbRef || STATE.ui.llmToken !== token) return;
        if (STATE.ui.llmPendingDay === dayKey) {
          STATE.ui.llmPending = false;
          STATE.ui.llmPendingDay = '';
        }
        if (result && result.status === 'model') {
          // F1 · applyModelAdvices 返回 {ok, reason} 对象，恒为真，必须显式判 ok
          var applied = ACTIONS.applyModelAdvices(dayKey, result.advices);
          if (applied && applied.ok === true) {
            STATE.ui.llmNote = '';
            STATE.ui.llmNoteDay = '';
            RENDER.seal();
            RENDER.modal();
            RENDER.adviceEntry();
            INIT.paintTD();
            return;
          }
          RENDER.seal();
          RENDER.modal();
          return;
        }
        if (result && result.status === 'local') {
          STATE.ui.llmNote = '已切到本地分析';
          STATE.ui.llmNoteDay = dayKey;
          RENDER.seal();
          RENDER.modal();
          return;
        }
        if (result && result.status === 'skip' && result.reason === 'limit') {
          STATE.ui.llmNote = '今天 ' + CONFIG.LLM_DAILY_LIMIT + ' 次模型调用用完了，这次用本地分析';
          STATE.ui.llmNoteDay = dayKey;
        }
        RENDER.seal();
        RENDER.modal();
      }).catch(function () {
        STATE.ui.llmBusy = false;
        if (STATE.db !== dbRef || STATE.ui.llmToken !== token) return;
        if (STATE.ui.llmPendingDay === dayKey) {
          STATE.ui.llmPending = false;
          STATE.ui.llmPendingDay = '';
        }
        STATE.ui.llmNote = '已切到本地分析';
        STATE.ui.llmNoteDay = dayKey;
        RENDER.seal();
        RENDER.modal();
      });
    },
    openExport: function () {
      STATE.ui.exportText = STORE.exportText(STATE.db);
      STATE.ui.exportNote = '';
      STATE.ui.settingsModal = 'export';
      RENDER.settingsModal();
    },
    copyExport: function () {
      var textarea = el<HTMLTextAreaElement>('exportText');
      var note = el('exportNote');
      if (!textarea || !note) return;
      textarea.focus();
      textarea.select();
      function fallback() {
        textarea.focus();
        textarea.select();
        var copied = false;
        try {
          copied = document.execCommand && document.execCommand('copy');
        } catch (error) {
          copied = false;
        }
        note.textContent = copied ? '已复制。' : '已选中全部文本，请按 Ctrl+C 复制。';
      }
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        fallback();
        return;
      }
      try {
        Promise.resolve(navigator.clipboard.writeText(textarea.value)).then(function () {
          note.textContent = '已复制。';
        }).catch(fallback);
      } catch (error) {
        fallback();
      }
    },
    downloadExport: function () {
      var note = el('exportNote');
      try {
        var blob = new Blob([STATE.ui.exportText], { type: 'application/json;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = 'evolve-log-' + UTIL.today() + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
        if (note) note.textContent = '已生成 ' + link.download + '。';
      } catch (error) {
        if (note) note.textContent = '下载没有成功，可以复制上面的 JSON。';
      }
    },
    prepareImport: function (text) {
      var result = STORE.parseImport(text);
      if (!result.ok) {
        STATE.ui.importPending = null;
        STATE.ui.importVersion = 0;
        STATE.ui.importError = result.error;
        STATE.ui.settingsModal = '';
        RENDER.settings();
        RENDER.settingsModal();
        return false;
      }
      STATE.ui.importError = '';
      STATE.ui.importPending = result.db;
      // R4 · 原始版本号必须在 sanitize 之前带出来，sanitize 后 version 已被重置
      STATE.ui.importVersion = result.sourceVersion;
      STATE.ui.settingsModal = 'import';
      RENDER.settings();
      RENDER.settingsModal();
      return true;
    },
    finishOnboarding: function (withSample) {
      var result = ACTIONS.finishOnboarding(withSample);
      if (!result.ok) return;
      INIT.resetDataViews();
      if (withSample) pushNotice('把一张卡片拖到另一张卡片上，就能记下它们的关系');
      goPage('today').then(function () { INIT.all(); });
    },
    bindSettings: function () {
      var page = document.querySelector('.page[data-page="settings"]');
      page.addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target || !page.contains(target)) return;
        var action = target.getAttribute('data-action');
        if (action === 'settings-theme') {
          STATE.ui.themeOpen = true;
          RENDER.themePanel();
        } else if (action === 'export-open') {
          INIT.openExport();
        } else if (action === 'import-prepare') {
          INIT.prepareImport(el<HTMLTextAreaElement>('importText').value);
        } else if (action === 'clear-open') {
          STATE.ui.settingsModal = 'clear';
          RENDER.settingsModal();
        } else if (action === 'model-save') {
          INIT.saveModelKey();
        } else if (action === 'model-clear') {
          INIT.clearModelKey();
        }
      });

      el<HTMLTextAreaElement>('importText').addEventListener('input', function (event) {
        STATE.ui.importDraft = (event.target as HTMLInputElement).value;
        STATE.ui.importError = '';
        var error = el('importError');
        error.textContent = '';
        error.hidden = true;
      });
      el<HTMLInputElement>('importFile').addEventListener('change', function (event) {
        var input = event.target as HTMLInputElement;
        var file = input.files && input.files[0];
        if (!file) return;
        if (file.size > CONFIG.IMPORT_LIMIT) {
          STATE.ui.importError = '内容超过 10 MB，没有导入。';
          STATE.ui.importPending = null;
          RENDER.settings();
          input.value = '';
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          INIT.prepareImport(String(reader.result == null ? '' : reader.result));
          input.value = '';
        };
        reader.onerror = function () {
          STATE.ui.importError = '文件读不出来，现有数据没有改动。';
          STATE.ui.importPending = null;
          RENDER.settings();
          input.value = '';
        };
        reader.readAsText(file);
      });

      el('settingsRoot').addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target) return;
        var action = target.getAttribute('data-action');
        if (action === 'settings-close') {
          INIT.closeSettingsModal();
        } else if (action === 'export-copy') {
          INIT.copyExport();
        } else if (action === 'export-download') {
          INIT.downloadExport();
        } else if (action === 'import-confirm') {
          if (!STATE.ui.importPending) return;
          if (!ACTIONS.importData(STATE.ui.importPending)) return;
          var sourceVersion = STATE.ui.importVersion;
          STATE.ui.settingsModal = '';
          STATE.ui.importPending = null;
          STATE.ui.importVersion = 0;
          STATE.ui.importDraft = '';
          STATE.ui.importError = '';
          INIT.resetDataViews();
          INIT.applyTheme();
          // R4 · 旧版本照常导入，但必须说清「已按当前结构重整」
          if (sourceVersion > 0 && sourceVersion < CONFIG.VERSION) {
            pushNotice('这份数据是 v' + sourceVersion + ' 导出的，已按 v' + CONFIG.VERSION + ' 结构重新整理，个别字段可能没有保留');
          }
          // F2 · 未来日期只提示、不停摆：结算跳过那几天
          var hasFuture = Object.keys(STATE.db.days).some(function (key) { return key > UTIL.today(); });
          if (hasFuture) pushNotice('这份数据里有今天之后的日期，那几天的建议先不结算。');
          INIT.all();
        } else if (action === 'clear-confirm') {
          if (!ACTIONS.clearData()) return;
          STATE.ui.settingsModal = '';
          STATE.ui.importPending = null;
          STATE.ui.importVersion = 0;
          STATE.ui.importDraft = '';
          STATE.ui.importError = '';
          INIT.resetDataViews();
          INIT.applyTheme();
          goPage('today').then(function () { INIT.all(); });
        }
      });

      el('onboardingRoot').addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target) return;
        var action = target.getAttribute('data-action');
        if (action === 'onboard-sample') INIT.finishOnboarding(true);
        else if (action === 'onboard-start' || action === 'onboard-skip') INIT.finishOnboarding(false);
      });
      el('sampleBanner').addEventListener('click', function (event) {
        if (!(event.target as HTMLElement).closest('[data-action="sample-clear"]')) return;
        if (!ACTIONS.clearSample()) return;
        INIT.resetDataViews();
        INIT.all();
      });
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && STATE.ui.settingsModal) {
          event.preventDefault();
          INIT.closeSettingsModal();
        }
      });
    },
    bindModal: function () {
      el('modalRoot').addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target) return;
        var action = target.getAttribute('data-action');
        var id = target.getAttribute('data-id');

        if (action === 'advice-close') {
          INIT.closeAdviceModal();
          return;
        }
        if (action === 'advice-accept') {
          ACTIONS.accept(id);
          RENDER.modal();
          RENDER.seal();
          RENDER.adviceEntry();
          RENDER.head();
          return;
        }
        if (action === 'advice-skip') {
          STATE.ui.skipOpen = STATE.ui.skipOpen === id ? '' : id;
          RENDER.modal();
          return;
        }
        if (action === 'advice-skip-cancel') {
          STATE.ui.skipOpen = '';
          RENDER.modal();
          return;
        }
        if (action === 'advice-skip-reason') {
          ACTIONS.skip(id, target.getAttribute('data-name'));
          STATE.ui.skipOpen = '';
          RENDER.modal();
          RENDER.seal();
          RENDER.adviceEntry();
          RENDER.head();
          return;
        }
        if (action === 'advice-basis') {
          var index = STATE.ui.basisOpen.indexOf(id);
          if (index > -1) STATE.ui.basisOpen.splice(index, 1);
          else STATE.ui.basisOpen.push(id);
          RENDER.modal();
        }
      });

      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && STATE.ui.modal) {
          event.preventDefault();
          INIT.closeAdviceModal();
        }
      });
    },
    bindToday: function () {
      var page = document.querySelector('.page[data-page="today"]');
      var input = el<HTMLInputElement>('entryInput');

      page.addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target || !page.contains(target)) return;
        var action = target.getAttribute('data-action');

        if (action === 'entry-main') {
          ACTIONS.setMain(target.getAttribute('data-id'));
          RENDER.entries();
          RENDER.head();
          RENDER.inputMeta();
          return;
        }
        if (action === 'score') {
          ACTIONS.setScore(Number(target.getAttribute('data-score')));
          RENDER.score();
          RENDER.blank();
          RENDER.seal();
          RENDER.head();
          return;
        }
        if (action === 'cause') {
          ACTIONS.setCause(target.getAttribute('data-name'));
          RENDER.score();
          RENDER.seal();
          return;
        }
        if (action === 'blank') {
          ACTIONS.setBlank(target.getAttribute('data-name'));
          RENDER.blank();
          RENDER.seal();
          return;
        }
        if (action === 'seal') {
          var dayKey = UTIL.today();
          STATE.ui.llmNote = '';
          STATE.ui.llmNoteDay = '';
          var result = ACTIONS.seal();
          RENDER.score();
          RENDER.blank();
          RENDER.seal();
          RENDER.adviceEntry();
          RENDER.head();
          if (result && result.ok && result.generated > 0) {
            if (STATE.db.settings.modelKey) {
              STATE.ui.llmPending = true;
              STATE.ui.llmPendingDay = dayKey;
              STATE.ui.modal = 'advice';
              STATE.ui.skipOpen = '';
              STATE.ui.basisOpen = [];
              RENDER.seal();
              RENDER.modal();
              INIT.enhanceAdvices(dayKey);
            } else {
              INIT.openAdviceModal();
            }
          }
          return;
        }
        if (action === 'advice-open') {
          INIT.openAdviceModal();
          return;
        }
        if (action === 'reminder-done') {
          ACTIONS.completeAdvice(target.getAttribute('data-id'));
          INIT.all();
          return;
        }
        if (action === 'reminder-dismiss') {
          ACTIONS.dismiss(target.getAttribute('data-id'));
          INIT.all();
        }
      });

      input.addEventListener('compositionstart', function () {
        STATE.ui.composing = true;
      });
      input.addEventListener('compositionend', function () {
        STATE.ui.composing = false;
        INIT.limitInput();
      });
      input.addEventListener('input', function () {
        STATE.ui.draft = input.value;
        if (STATE.ui.composing) RENDER.inputMeta();
        else INIT.limitInput();
      });
      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && !event.isComposing && !STATE.ui.composing) {
          event.preventDefault();
          INIT.submitEntry();
        }
      });
      el('saveButton').addEventListener('click', function () {
        INIT.submitEntry();
      });
      el('mainToggle').addEventListener('click', function () {
        STATE.ui.composerMain = !STATE.ui.composerMain;
        RENDER.inputMeta();
        input.focus();
      });
    },
    bindStream: function () {
      var page = document.querySelector('.page[data-page="stream"]');
      page.addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target || !page.contains(target)) return;
        var action = target.getAttribute('data-action');

        if (action === 'stream-filter') {
          var filter = target.getAttribute('data-filter');
          if (['all', 'low', 'blank'].indexOf(filter) === -1) return;
          STATE.ui.streamFilter = filter;
          RENDER.stream();
          return;
        }
        if (action === 'stream-day') {
          var key = target.getAttribute('data-date');
          var index = STATE.ui.expandedDates.indexOf(key);
          if (index > -1) STATE.ui.expandedDates.splice(index, 1);
          else STATE.ui.expandedDates.push(key);
          RENDER.stream();
          return;
        }
        if (action === 'entry-delete') {
          STATE.ui.deleteConfirm = target.getAttribute('data-id');
          RENDER.stream();
          var yes: any = document.querySelector('#streamList .stream-entry__danger');
          if (yes) yes.focus();
          return;
        }
        if (action === 'entry-delete-cancel') {
          STATE.ui.deleteConfirm = '';
          RENDER.stream();
          return;
        }
        if (action === 'entry-delete-confirm') {
          ACTIONS.deleteEntry(target.getAttribute('data-id'));
          STATE.ui.deleteConfirm = '';
          INIT.all();
          return;
        }
        if (action === 'stream-empty-go') {
          goPage('today');
        }
      });
    },
    bindWeekly: function () {
      var page = document.querySelector('.page[data-page="weekly"]');
      page.addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target || !page.contains(target)) return;
        if (target.getAttribute('data-action') !== 'weekly-will') return;
        var result = ACTIONS.setWeeklyWill(Number(target.getAttribute('data-will')));
        if (result && result.ok) RENDER.weekly();
      });
    },
    tdsFocus: function (id) {
      if (typeof id !== 'string' || !id) return;
      var view = GRAPH.view(STATE.db, STATE.ui, UTIL.today());
      if (!view.nodeById[id]) return;
      var current = view.center ? view.center.id : STATE.ui.center;
      if (current && current !== id) {
        STATE.ui.centerTrail.push(current);
        while (STATE.ui.centerTrail.length > CONFIG.TDS_LEFT_DEPTH) STATE.ui.centerTrail.shift();
      }
      STATE.ui.center = id;
      INIT.paintTD();
    },
    tdsBack: function () {
      if (!STATE.ui.centerTrail.length) return;
      var target = STATE.ui.centerTrail.pop();
      STATE.ui.center = target;
      INIT.paintTD();
    },
    tdsCrumbTo: function (index) {
      var trail = STATE.ui.centerTrail;
      if (!(index >= 0 && index < trail.length)) return;
      var target = trail[index];
      STATE.ui.centerTrail = trail.slice(0, index);
      STATE.ui.center = target;
      INIT.paintTD();
    },
    tdsOpenDay: function (key) {
      if (!UTIL.isDayKey(key)) return;
      STATE.ui.streamFilter = 'all';
      STATE.ui.expandedDates = [key];
      // R2 · router.push 异步，渲染在 afterEach；滚动必须等导航完成后再下一帧
      goPage('stream').then(function () {
        window.requestAnimationFrame(function () {
          var row = document.querySelector('#streamList .stream-day__row[data-date="' + key + '"]');
          if (row) row.scrollIntoView({ block: 'center' });
        });
      });
    },
    tdsOpenEntry: function (entryId) {
      var key = GRAPH.entryDayKey(STATE.db, entryId);
      if (!key) return;
      INIT.tdsOpenDay(key);
    },
    armUndo: function (edgeId) {
      window.setTimeout(function () {
        if (!STATE.ui.tdsUndo || STATE.ui.tdsUndo.id !== edgeId) return;
        STATE.ui.tdsUndo = null;
        INIT.paintTD();
      }, CONFIG.TDS_UNDO_MS + 60);
    },
    // 建边的统一入口：from 是投放目标，to 是被拖/被焦点卡，kind 为 cause|expand。
    // 拖拽与键盘共用这一套，失败文案与 T2 完全一致，不另造一套。
    // 返回 true 表示成功建边（已写入撤销条并重绘）。
    tdsApplyLink: function (from, to, kind) {
      if (from === to) {
        pushNotice('不能把这张卡片连到它自己');
        RENDER.renderNotices();
        return false;
      }
      var result = ACTIONS.link(from, to, kind);
      if (result && result.ok) {
        STATE.ui.tdsUndo = { id: result.edge.id, expires: Date.now() + CONFIG.TDS_UNDO_MS };
        INIT.paintTD();
        INIT.armUndo(result.edge.id);
        return true;
      }
      if (result && result.reason === 'occupied') {
        pushNotice('这一侧已经有一条手动的线了，先撤掉那条再连');
      } else if (result && result.reason === 'node') {
        pushNotice('这条线接不上，换个位置试试');
      } else if (result && result.reason === 'persist') {
        pushNotice(CONFIG.SAVE_FAIL_NOTICE);
        INIT.paintTD();
      } else {
        return false;
      }
      RENDER.renderNotices();
      return false;
    },
    bindTD: function () {
      var page = document.querySelector('.page[data-page="td"]');

      page.addEventListener('click', function (event) {
        if (STATE.ui.dragClickGuard) {
          STATE.ui.dragClickGuard = false;
          return;
        }
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (target && page.contains(target)) {
          var action = target.getAttribute('data-action');
          if (action === 'tds-focus') {
            INIT.tdsFocus(target.getAttribute('data-id'));
            return;
          }
          if (action === 'tds-crumb') {
            INIT.tdsCrumbTo(Number(target.getAttribute('data-index')));
            return;
          }
          if (action === 'tds-back') {
            INIT.tdsBack();
            return;
          }
          if (action === 'tds-complete') {
            var entry = ACTIONS.completeAdvice(target.getAttribute('data-id'));
            if (entry) INIT.all();
            return;
          }
          if (action === 'tds-open-day') {
            INIT.tdsOpenDay(target.getAttribute('data-date'));
            return;
          }
          if (action === 'tds-open-entry') {
            INIT.tdsOpenEntry(target.getAttribute('data-entry'));
            return;
          }
          if (action === 'tds-undo') {
            var undo = STATE.ui.tdsUndo;
            if (undo && Date.now() < undo.expires) ACTIONS.unlink(undo.id);
            STATE.ui.tdsUndo = null;
            INIT.paintTD();
            return;
          }
          return;
        }
        var card = (event.target as HTMLElement).closest('[data-node]');
        if (card && page.contains(card)) INIT.tdsFocus(card.getAttribute('data-node'));
      });

      page.addEventListener('pointerdown', function (event) {
        if (typeof (event as PointerEvent).button === 'number' && (event as PointerEvent).button !== 0) return;
        var source = (event.target as HTMLElement).closest('[data-drag]');
        if (!source) return;
        var actionEl = (event.target as HTMLElement).closest('[data-action]');
        if (actionEl && actionEl !== source) return;
        STATE.ui.tdsDrag = {
          id: source.getAttribute('data-drag'),
          startX: (event as PointerEvent).clientX,
          startY: (event as PointerEvent).clientY,
          active: false
        };
      });

      document.addEventListener('pointermove', function (event) {
        var drag = STATE.ui.tdsDrag;
        if (!drag) return;
        if (!drag.active) {
          var dx = (event as PointerEvent).clientX - drag.startX;
          var dy = (event as PointerEvent).clientY - drag.startY;
          if (Math.sqrt(dx * dx + dy * dy) < CONFIG.TDS_DRAG_THRESHOLD) return;
          drag.active = true;
          document.body.classList.add('tds-dragging');
          RENDER.tdsGhost(drag.id);
        }
        if (event.cancelable) event.preventDefault();
        RENDER.tdsGhostMove((event as PointerEvent).clientX, (event as PointerEvent).clientY);
        RENDER.tdsHover((event as PointerEvent).clientX, (event as PointerEvent).clientY);
      });

      document.addEventListener('pointerup', function (event) {
        var drag = STATE.ui.tdsDrag;
        if (!drag) return;
        STATE.ui.tdsDrag = null;
        if (!drag.active) return;
        var target = RENDER.tdsDropAt((event as PointerEvent).clientX, (event as PointerEvent).clientY);
        document.body.classList.remove('tds-dragging');
        RENDER.tdsGhostRemove();
        RENDER.tdsClearHover();
        STATE.ui.dragClickGuard = true;
        window.setTimeout(function () { STATE.ui.dragClickGuard = false; }, 400);
        if (!target) {
          // 这一侧本来就不接受投放，但如果松手时还在自己身上，仍要说清原因
          var overEl = document.elementFromPoint((event as PointerEvent).clientX, (event as PointerEvent).clientY);
          var sourceEl = overEl && (overEl as HTMLElement).closest
            ? (overEl as HTMLElement).closest('[data-drag]')
            : null;
          if (sourceEl && sourceEl.getAttribute('data-drag') === drag.id) {
            pushNotice('不能把这张卡片连到它自己');
            RENDER.renderNotices();
          }
          return;
        }
        INIT.tdsApplyLink(target.node, drag.id, target.kind);
      });

      document.addEventListener('pointercancel', function () {
        if (!STATE.ui.tdsDrag) return;
        STATE.ui.tdsDrag = null;
        document.body.classList.remove('tds-dragging');
        RENDER.tdsGhostRemove();
        RENDER.tdsClearHover();
      });

      window.addEventListener('blur', function () {
        if (!STATE.ui.tdsDrag) return;
        STATE.ui.tdsDrag = null;
        document.body.classList.remove('tds-dragging');
        RENDER.tdsGhostRemove();
        RENDER.tdsClearHover();
      });

      // TD 页级键盘：非中心卡片已有 tabindex=0，这里补全「切中心 / 建边」。
      // 只在 TD 页且无弹层打开时生效；弹层的 Esc/Tab 由各自绑定与焦点陷阱接管。
      page.addEventListener('keydown', function (event: KeyboardEvent) {
        if (STATE.ui.page !== 'td') return;
        if (STATE.ui.modal || STATE.ui.settingsModal || STATE.ui.themeOpen) return;
        var active = document.activeElement;
        if (!active || !(active as HTMLElement).getAttribute) return;
        // 只认焦点落在卡片本体（[data-node]）上：卡内按钮（回看那天 / 已完成）
        // 仍走自己的点击，不被这里的 Enter/Space 抢走
        var card = (active as HTMLElement).getAttribute('data-node')
          ? (active as HTMLElement)
          : null;
        if (!card || !page.contains(card)) return;
        var focusedId = card.getAttribute('data-node');
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          INIT.tdsFocus(focusedId);
          return;
        }
        if (event.key === '[' || event.key === ']') {
          event.preventDefault();
          var kind = event.key === '[' ? 'cause' : 'expand';
          var centerId = STATE.ui.center;
          if (!centerId) {
            pushNotice('这条线接不上，换个位置试试');
            RENDER.renderNotices();
            return;
          }
          // ACTIONS.link 只校验 kind / 节点存在 / occupied，不知道左列不收 expand、
          // 右列不收 cause；这里先用中心卡的 data-drop-sides 校验方向是否允许
          var centerEl = page.querySelector('[data-node="' + centerId + '"]');
          var allowed = String(centerEl && centerEl.getAttribute('data-drop-sides') || '').split(' ');
          if (allowed.indexOf(kind) === -1) {
            pushNotice('这条线接不上，换个位置试试');
            RENDER.renderNotices();
            return;
          }
          INIT.tdsApplyLink(centerId, focusedId, kind);
        }
      });
    },
    bindTheme: function () {
      el('themeButton').addEventListener('click', function () {
        STATE.ui.themeOpen = !STATE.ui.themeOpen;
        RENDER.themePanel();
      });
      el('themeRoot').addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target) return;
        var action = target.getAttribute('data-action');
        if (action === 'theme-close') {
          STATE.ui.themeOpen = false;
          RENDER.themePanel();
          return;
        }
        if (action === 'theme-pick') {
          // R1 · applyTheme 从 setTheme 移到此处：setTheme 只写盘，UI 切换由 init 负责
          if (ACTIONS.setTheme(target.getAttribute('data-theme-id'))) {
            INIT.applyTheme();
          }
          RENDER.themePanel();
          RENDER.settings();
        }
      });
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && STATE.ui.themeOpen) {
          event.preventDefault();
          STATE.ui.themeOpen = false;
          RENDER.themePanel();
        }
      });
    },
    bindEvents: function () {
      document.querySelector('.nav').addEventListener('click', function (event) {
        var button = (event.target as HTMLElement).closest('[data-page]');
        if (button) goPage(button.getAttribute('data-page') as PageName);
      });
      INIT.bindToday();
      INIT.bindStream();
      INIT.bindWeekly();
      INIT.bindTD();
      INIT.bindTheme();
      INIT.bindSettings();
      INIT.bindModal();
      window.addEventListener('resize', function () {
        if (STATE.ui.page === 'td') window.requestAnimationFrame(RENDER.tdsLines);
      });
    },
    // F4 · 跨零点：标签页重新可见与定时器都检查一次，日期变了就重新结算并按当前页重绘
    watchDayRollover: function () {
      var seen = UTIL.today();
      function check() {
        var todayKey = UTIL.today();
        if (todayKey === seen) return;
        seen = todayKey;
        INIT.settle();
        RENDER.renderNotices();
        // M3 之后 setPage 是纯渲染函数：跨零点只重绘，不走 goPage（URL 不该变）
        INIT.setPage(STATE.ui.page);
      }
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) check();
      });
      window.setInterval(check, CONFIG.ROLLOVER_CHECK_MS);
    },
    start: function (initialPage) {
      var loaded = STORE.load();
      STATE.db = loaded.db;
      loaded.notices.forEach(pushNotice);
      INIT.applyTheme();
      // F3/R5 · 注入整页重绘：写盘失败回滚后由 ACTIONS 触发一次干净重渲染
      ACTIONS.setInvalidate(function () { INIT.all(); });
      ACTIONS.resetBaseline();
      INIT.settle();
      INIT.bindEvents();
      INIT.watchDayRollover();
      if (initialPage && CONFIG.PAGES.indexOf(initialPage) > -1) STATE.ui.page = initialPage;
      // F6 · 启动只渲染一次：setPage 静默切页，INIT.all 统一重建
      INIT.setPage(STATE.ui.page, true);
      INIT.all();
    }
  };

// boot 只由 src/App.vue 在挂载后调用一次；legacy 的 IIFE 自动启动已移除
export function boot(initialPage?: string) {
  INIT.start(initialPage || 'today');
}
