// INIT · 读库 → 清理 → 结算 → 绑定事件 → 渲染
// 由 legacy/index.legacy.html 的 S10 段平移而来
import { el } from '@/ui/dom'
import { CONFIG } from '@/domain/config'
import { UTIL } from '@/domain/util'
import { STORE } from '@/storage/db'
import { STATE, pushNotice } from '@/stores/state'
import { ACTIONS } from '@/stores/actions'
import { LLM } from '@/advice/llm'
import { DERIVE, GRAPH } from '@/advice/derive'
import { RENDER } from '@/ui/render'
import { goPage, type PageName } from '@/router'
import type { GraphMark, GraphRole } from '@/domain/types'

// A5/R2 · 路由收敛：goPage 是唯一跳转入口，init 不再持有 navigate 回调

var graphToastTimer: number | null = null;

function showGraphToast(text: string): void {
  var box = el('graphToast');
  if (!box) return;
  box.textContent = text;
  box.classList.add('is-show');
  if (graphToastTimer !== null) window.clearTimeout(graphToastTimer);
  graphToastTimer = window.setTimeout(function () {
    var current = el('graphToast');
    if (current) current.classList.remove('is-show');
  }, 2400);
}

function commitGraphPending(): void {
  var current = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
  var input = el<HTMLInputElement>('tdsEditInput');
  if (!current || !input) return;
  var value = String(input.value || '').trim();
  if (value && value !== current.text) ACTIONS.graphRenameNode(current.id, value);
}

function focusGraphInput(): void {
  var input = el<HTMLInputElement>('tdsEditInput');
  if (!input) return;
  input.focus();
  try { input.select(); } catch (error) { /* 忽略选中失败 */ }
}

function modelReady(): boolean {
  var custom = !!(STATE.db.settings.modelName && STATE.db.settings.modelKey);
  return STATE.db.settings.modelEnhance !== false &&
    (custom || !!CONFIG.LLM_PROXY_ENDPOINT);
}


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
      else if (STATE.ui.page === 'weekly') {
        // 渲染层只读：夹紧后的周偏移在这里写回会话状态
        var weekly = RENDER.weekly();
        if (weekly) STATE.ui.weeklyOffset = weekly.offset;
      }
      else if (STATE.ui.page === 'settings') RENDER.settings();
      else if (STATE.ui.page === 'graph') RENDER.graph();
      if (scrollX || scrollY) window.scrollTo(scrollX, scrollY);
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
      if (page === 'weekly') {
        var weekly = RENDER.weekly();
        if (weekly) STATE.ui.weeklyOffset = weekly.offset;
      }
      if (page === 'settings') RENDER.settings();
      if (page === 'graph') RENDER.graph();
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
      ACTIONS.record(text, {});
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
      STATE.ui.weeklyOffset = 0;
      STATE.ui.expandedDates = [];
      STATE.ui.deleteConfirm = '';
      STATE.ui.modal = '';
      STATE.ui.skipOpen = '';
      STATE.ui.basisOpen = [];
      STATE.ui.graphSelectedId = '';
      STATE.ui.graphEditing = '';
      STATE.ui.graphConfirm = null;
      STATE.ui.graphDelAsk = false;
      var input = el<HTMLInputElement>('entryInput');
      if (input) input.value = '';
    },
    closeSettingsModal: function () {
      STATE.ui.settingsModal = '';
      STATE.ui.importPending = null;
      STATE.ui.importVersion = 0;
      RENDER.settingsModal();
    },
    saveCustomModel: function () {
      var nameInput = el<HTMLInputElement>('customModelName');
      var keyInput = el<HTMLInputElement>('customModelKey');
      var endpointInput = el<HTMLInputElement>('customModelEndpoint');
      if (!nameInput || !keyInput || !endpointInput) return;
      var result = ACTIONS.setCustomModel(nameInput.value, keyInput.value, endpointInput.value);
      if (result.ok) {
        nameInput.value = STATE.db.settings.modelName;
        keyInput.value = '';
        endpointInput.value = STATE.db.settings.modelEndpoint;
        STATE.ui.modelNote = '已保存到这台设备。';
      } else if (result.reason === 'empty_name') {
        STATE.ui.modelNote = '先填写模型名称再保存。';
      } else if (result.reason === 'empty_key') {
        STATE.ui.modelNote = '先填写模型 key 再保存。';
      } else if (result.reason === 'long') {
        STATE.ui.modelNote = '模型名称太长了，没有保存。';
      } else if (result.reason === 'long_key') {
        STATE.ui.modelNote = '这个 key 太长了，没有保存。';
      } else if (result.reason === 'space') {
        STATE.ui.modelNote = 'key 里不要有空格或换行。';
      } else if (result.reason === 'bad_endpoint') {
        STATE.ui.modelNote = '接口地址需要以 http:// 或 https:// 开头。';
      } else {
        STATE.ui.modelNote = CONFIG.SAVE_FAIL_NOTICE;
      }
      RENDER.settings();
    },
    clearCustomModel: function () {
      var result = ACTIONS.clearCustomModel();
      if (result.ok) {
        var nameInput = el<HTMLInputElement>('customModelName');
        var keyInput = el<HTMLInputElement>('customModelKey');
        var endpointInput = el<HTMLInputElement>('customModelEndpoint');
        if (nameInput) nameInput.value = '';
        if (keyInput) keyInput.value = '';
        if (endpointInput) endpointInput.value = '';
      }
      STATE.ui.modelNote = result.ok ? '已清除，回到内置免费模型。' : CONFIG.SAVE_FAIL_NOTICE;
      RENDER.settings();
    },
    toggleModelEnhance: function () {
      var on = STATE.db.settings.modelEnhance !== false;
      var result = ACTIONS.setModelEnhance(!on);
      STATE.ui.modelNote = result.ok ? '' : CONFIG.SAVE_FAIL_NOTICE;
      RENDER.settings();
    },
    enhanceAdvices: function (dayKey) {
      var token = STATE.ui.llmToken + 1;
      STATE.ui.llmToken = token;
      if (STATE.ui.llmBusy) return;
      if (!modelReady()) return;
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
    // 演示数据：未载入时直接载入；有用户内容时先弹确认（replace=true）再载入；纯演示状态再点 = 按今天重新载入
    loadDemo: function (replace?: boolean) {
      var result = ACTIONS.loadSample({ replace: replace === true });
      if (!result.ok) {
        if (result.reason === 'user-data') {
          STATE.ui.settingsModal = 'demo-load';
          RENDER.settingsModal();
        }
        return;
      }
      STATE.ui.settingsModal = '';
      STATE.ui.importPending = null;
      STATE.ui.importVersion = 0;
      STATE.ui.importDraft = '';
      STATE.ui.importError = '';
      INIT.resetDataViews();
      INIT.applyTheme();
      goPage('today').then(function () { INIT.all(); });
    },
    clearDemo: function () {
      if (!ACTIONS.clearSample()) return;
      STATE.ui.settingsModal = '';
      INIT.resetDataViews();
      INIT.all();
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
        } else if (action === 'model-enhance-toggle') {
          INIT.toggleModelEnhance();
        } else if (action === 'model-save') {
          INIT.saveCustomModel();
        } else if (action === 'model-clear') {
          INIT.clearCustomModel();
        } else if (action === 'demo-load') {
          INIT.loadDemo(false);
        } else if (action === 'demo-reload') {
          if (!ACTIONS.hasUserData()) INIT.loadDemo(false);
        } else if (action === 'demo-clear') {
          INIT.clearDemo();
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
        } else if (action === 'demo-confirm') {
          INIT.loadDemo(true);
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
            if (modelReady()) {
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
        if (action === 'recent-goto') {
          goPage('stream');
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
        if (action === 'stream-mode') {
          var mode = target.getAttribute('data-mode');
          if (mode === 'collapse') STATE.ui.expandedDates = [];
          else if (mode === 'expand') {
            STATE.ui.expandedDates = DERIVE.streamDays(STATE.db, UTIL.today(), STATE.ui.streamFilter).slice();
          }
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
        var action = target.getAttribute('data-action');

        if (action === 'weekly-prev' || action === 'weekly-next') {
          var step = action === 'weekly-prev' ? -1 : 1;
          STATE.ui.weeklyOffset = DERIVE.clampWeeklyOffset(
            STATE.db, UTIL.today(), STATE.ui.weeklyOffset + step
          );
          RENDER.weekly();
          return;
        }
        if (action === 'weekly-reset') {
          STATE.ui.weeklyOffset = 0;
          RENDER.weekly();
          return;
        }
        if (action === 'weekly-will') {
          var result = ACTIONS.setWeeklyWill(
            Number(target.getAttribute('data-will')),
            target.getAttribute('data-week')
          );
          if (result && result.ok) RENDER.weekly();
        }
      });
    },
    // ============ Graph 页面事件绑定 ============
    bindGraph: function () {
      var page = document.querySelector('.page[data-page="graph"]');
      if (!page) return;

      function renameSelected(): void {
        var node = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
        var input = el<HTMLInputElement>('tdsEditInput');
        if (!node || !input) return;
        var text = String(input.value || '').trim();
        if (!text) { showGraphToast('名字不能为空'); input.focus(); return; }
        if (UTIL.charCount(text) > 40) { showGraphToast('名字最多 40 字'); return; }
        var result = ACTIONS.graphRenameNode(node.id, text);
        if (!result.ok) {
          if (result.reason === 'same') showGraphToast('名字没变');
          else if (result.reason === 'long') showGraphToast('名字最多 40 字');
          else showGraphToast('没能保存名字');
          return;
        }
        RENDER.graph();
        showGraphToast('改好了');
      }

      function selectNode(id: string): void {
        if (id === STATE.ui.graphSelectedId) return;
        commitGraphPending();
        STATE.ui.graphSelectedId = id || '';
        STATE.ui.graphDelAsk = false;
        RENDER.graph();
      }

      page.addEventListener('click', function (event) {
        var target = (event.target as HTMLElement).closest('[data-action]');
        if (!target || !page.contains(target)) return;
        var action = target.getAttribute('data-action');

        if (action === 'graph-select') {
          selectNode(target.getAttribute('data-id') || '');
          return;
        }
        if (action === 'graph-add-root') {
          commitGraphPending();
          var rootResult = ACTIONS.graphAddNode('', 'S', '新的一格');
          if (!rootResult.ok || !rootResult.node) { showGraphToast('没能创建这个节点'); return; }
          STATE.ui.graphSelectedId = rootResult.node.id;
          STATE.ui.graphDelAsk = false;
          RENDER.graph();
          focusGraphInput();
          showGraphToast('新加了一格 ' + rootResult.node.role + ' · 给它起个名字');
          return;
        }
        if (action === 'graph-add-child') {
          var parentNode = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
          if (!parentNode) return;
          if (parentNode.role === 'L') { showGraphToast('细项 L 下面不能再挂节点'); return; }
          commitGraphPending();
          var childRole: GraphRole = parentNode.role === 'D' ? 'L' : 'S';
          var childResult = ACTIONS.graphAddNode(parentNode.id, childRole, '新的一格');
          if (!childResult.ok || !childResult.node) {
            showGraphToast(childResult.reason === 'parent-l' ? '细项 L 下面不能再挂节点' : '没能创建这个节点');
            return;
          }
          STATE.ui.graphSelectedId = childResult.node.id;
          STATE.ui.graphDelAsk = false;
          RENDER.graph();
          focusGraphInput();
          showGraphToast('新加了一格 ' + childResult.node.role + ' · 给它起个名字');
          return;
        }
        if (action === 'graph-rename') {
          renameSelected();
          return;
        }
        if (action === 'graph-role') {
          var roleNode = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
          if (!roleNode) return;
          commitGraphPending();
          var role = target.getAttribute('data-role') as GraphRole;
          var roleResult = ACTIONS.graphSetRole(roleNode.id, role);
          if (!roleResult.ok) {
            var roleMessages: Record<string, string> = {
              'parent-not-d': 'L 只挂在 D 下面',
              'has-kids': role === 'L' ? '它下面还挂着节点，不能改成 L' : '它下面还挂着子节点，先处理子节点再改成 D',
              'has-l': '它下面挂着细项 L，不能直接改成 S'
            };
            showGraphToast(roleMessages[roleResult.reason || ''] || '改不了这个角色');
            return;
          }
          var roleNames: Record<string, string> = { S: 'S 来源', D: 'D 待办', L: 'L 细项' };
          RENDER.graph();
          showGraphToast('「' + GRAPH.short(roleNode.text, 8) + '」改为 ' + roleNames[role]);
          return;
        }
        if (action === 'graph-mark') {
          var markNode = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
          if (!markNode) return;
          commitGraphPending();
          var markResult = ACTIONS.graphSetMark(markNode.id, target.getAttribute('data-mark') as GraphMark);
          if (!markResult.ok || !markResult.node) return;
          RENDER.graph();
          var markNames: Record<string, string> = { key: '重点', unmastered: '未掌握', mastered: '已掌握' };
          if (markResult.next === 'mastered') {
            showGraphToast('「' + GRAPH.short(markResult.node.text, 8) + '」已掌握 · 下面的细项 L 一并视为结束');
          } else if (markResult.next) {
            showGraphToast('「' + GRAPH.short(markResult.node.text, 8) + '」标为' + markNames[markResult.next]);
          } else {
            showGraphToast('清掉了「' + GRAPH.short(markResult.node.text, 8) + '」的标注');
          }
          return;
        }
        if (action === 'graph-collapse') {
          commitGraphPending();
          var foldId = target.getAttribute('data-id') || STATE.ui.graphSelectedId;
          ACTIONS.graphToggleCollapse(foldId);
          RENDER.graph();
          return;
        }
        if (action === 'graph-up' || action === 'graph-down') {
          var moveNode = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
          if (!moveNode) return;
          commitGraphPending();
          var moveResult = ACTIONS.graphMoveNode(moveNode.id, action === 'graph-up' ? -1 : 1);
          if (!moveResult.ok) {
            if (moveResult.reason === 'first') showGraphToast('已经是第一个了');
            else if (moveResult.reason === 'last') showGraphToast('已经是最后一个了');
            return;
          }
          RENDER.graph();
          return;
        }
        if (action === 'graph-delete') {
          STATE.ui.graphDelAsk = true;
          RENDER.graph();
          return;
        }
        if (action === 'graph-del-no') {
          STATE.ui.graphDelAsk = false;
          RENDER.graph();
          return;
        }
        if (action === 'graph-del-yes') {
          var delNode = STATE.ui.graphSelectedId ? ACTIONS.graphFindNode(STATE.ui.graphSelectedId) : null;
          if (!delNode) return;
          var parentId = delNode.parentId || '';
          var delText = delNode.text;
          var deleteResult = ACTIONS.graphDeleteNode(delNode.id);
          if (!deleteResult.ok) { showGraphToast('没能删除这一格'); return; }
          var parentAfter = parentId ? ACTIONS.graphFindNode(parentId) : null;
          STATE.ui.graphSelectedId = parentAfter ? parentAfter.id : '';
          STATE.ui.graphDelAsk = false;
          RENDER.graph();
          var removed = deleteResult.removed || 1;
          showGraphToast('删掉了「' + GRAPH.short(delText, 8) + '」' + (removed > 1 ? '和它下面的 ' + (removed - 1) + ' 格' : ''));
          return;
        }
      });

      page.addEventListener('keydown', function (event: KeyboardEvent) {
        var target = event.target as HTMLElement;
        if (target && target.id === 'tdsEditInput' && event.key === 'Enter') {
          event.preventDefault();
          renameSelected();
          return;
        }
        if ((event.key === 'Enter' || event.key === ' ') && target && target.getAttribute('data-action') === 'graph-select') {
          event.preventDefault();
          selectNode(target.getAttribute('data-id') || '');
          return;
        }
        if (STATE.ui.page !== 'graph') return;
        if (STATE.ui.modal || STATE.ui.settingsModal || STATE.ui.themeOpen) return;
        if (event.key === 'Escape') {
          if (STATE.ui.graphDelAsk) {
            STATE.ui.graphDelAsk = false;
            RENDER.graph();
            return;
          }
          if (STATE.ui.graphSelectedId) {
            STATE.ui.graphSelectedId = '';
            RENDER.graph();
          }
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
      INIT.bindGraph();
      INIT.bindTheme();
      INIT.bindSettings();
      INIT.bindModal();
      window.addEventListener('resize', function () {
        if (STATE.ui.page === 'graph') window.requestAnimationFrame(RENDER.graphLines);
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
