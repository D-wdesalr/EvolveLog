// STATE · 持久数据只放 db，会话状态只放 ui
// 由 legacy/index.legacy.html 的 S4 段平移而来
import type { DB } from '@/domain/types'

export interface UIState {
  page: string
  draft: string
  composerMain: boolean
  composing: boolean
  expandedDates: string[]
  streamFilter: string
  deleteConfirm: string
  modal: string
  skipOpen: string
  basisOpen: string[]
  settledOn: string
  notices: string[]
  themeOpen: boolean
  center: string
  centerTrail: string[]
  tdsEdges: any[]
  tdsUndo: any
  tdsDrag: any
  dragClickGuard: boolean
  settingsModal: string
  exportText: string
  exportNote: string
  importDraft: string
  importError: string
  importPending: any
  importVersion: number
  modelNote: string
  llmNote: string
  llmNoteDay: string
  llmBusy: boolean
  llmToken: number
  llmPending: boolean
  llmPendingDay: string
}


export const STATE: { db: DB | null; ui: UIState } = {
    db: null,
    ui: {
      page: 'today',
      draft: '',
      composerMain: false,
      composing: false,
      expandedDates: [],
      streamFilter: 'all',
      deleteConfirm: '',
      modal: '',
      skipOpen: '',
      basisOpen: [],
      settledOn: '',
      notices: [],
      themeOpen: false,
      center: '',
      centerTrail: [],
      tdsEdges: [],
      tdsUndo: null,
      tdsDrag: null,
      dragClickGuard: false,
      settingsModal: '',
      exportText: '',
      exportNote: '',
      importDraft: '',
      importError: '',
      importPending: null,
      importVersion: 0,
      modelNote: '',
      llmNote: '',
      llmNoteDay: '',
      llmBusy: false,
      llmToken: 0,
      llmPending: false,
      llmPendingDay: ''
    }
  };

// R1 · 通知去重下压：唯一对 notices 执行 push 的入口，调用方负责触发渲染
export function pushNotice(message: string): void {
  if (STATE.ui.notices.indexOf(message) === -1) STATE.ui.notices.push(message);
}

// A6 · 渲染层只读 STATE，发现「弹层已无内容」时的兜底清理走这个会话状态写入口
export function resetAdviceModal(): void {
  if (STATE.ui.modal === 'advice') STATE.ui.modal = '';
}
