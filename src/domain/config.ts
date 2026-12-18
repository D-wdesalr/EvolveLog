// CONFIG · 常量、主题名与领域枚举
// 由 legacy/index.legacy.html 的 S1 段平移而来
// A1 清理后 config 不依赖任何业务模块；A7 令 PAGES 为字面量元组，供 router 派生 PageName


export const CONFIG = {
    STORAGE_KEY: 'evolve-log',
    BROKEN_KEY: 'evolve-log.broken',
    PRE_CLEAN_KEY: 'evolve-log.pre-clean',
    VERSION: 4,
    THEMES: [
      { id: 'warm', name: '暖阳' },
      { id: 'cream', name: '奶油' },
      { id: 'matcha', name: '抹茶' },
      { id: 'sakura', name: '樱雾' },
      { id: 'dusk', name: '暮山' },
      { id: 'night', name: '夜灯' }
    ],
    PAGES: ['today', 'stream', 'weekly', 'td', 'settings'] as const,
    CAUSES: ['方向偏了', '难度卡住', '状态不佳', '在探索'],
    BLANK_REASONS: ['太累', '没时间', '忘了', '不想学'],
    SKIP_REASONS: ['太难', '不相关', '没时间', '不想被安排'],
    ADVICE_STATES: ['offered', 'accepted', 'skipped', 'done', 'expired'],
    WEEKDAY_NAMES: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
    MAX_ENTRY: 20,
    ACCEPT_LIMIT: 2,
    ADVICE_TARGET: 2,
    SCORE_NAMES: ['基本没动', '卡住了', '推进一点', '挺顺', '很顺'],
    WILL_NAMES: ['不想', '一般', '想'],
    STOP_WORDS: ['今天', '一下', '没有', '有些', '还是', '然后', '感觉', '有点', '一个', '东西', '时候'],
    OUTPUT_WORDS: ['讲', '写', '发', '复述', '解释'],
    ACTION_WORDS: ['只做', '做完', '写', '背', '讲', '拆', '跑', '改', '看', '画', '复述'],
    TDS_LEFT_DEPTH: 3,
    TDS_RIGHT_DEPTH: 4,
    TDS_ADVICE_WINDOW: 7,
    TDS_CAUSE_WINDOW: 14,
    TDS_DRAG_THRESHOLD: 6,
    TDS_UNDO_MS: 3000,
    IMPORT_LIMIT: 10 * 1024 * 1024,
    STORAGE_WARN: 3 * 1024 * 1024,
    // F3 · 高频动作合并写盘的防抖窗口（毫秒）
    SAVE_DEBOUNCE_MS: 250,
    // F4 · 跨零点检查的定时器间隔（毫秒）
    ROLLOVER_CHECK_MS: 5 * 60 * 1000,
    // R5 · 写盘失败的阻断式提示文案；notice 区据此升级为 role="alert"
    SAVE_FAIL_NOTICE: '本次改动没有保存，关掉页面会丢失',
    BANNED_WORDS: ['加油', '坚持', '自律', '懒', '天赋', '你应该', '建议你', '不妨', '相信你', '一定能'],
    LLM_KEY: 'evolve-log.llm',
    LLM_ENDPOINT: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    LLM_MODEL: 'doubao-seed-2-1-lite-260915',
    LLM_TIMEOUT: 15000,
    LLM_DAILY_LIMIT: 3,
    LLM_MAX_ADVICE: 3,
    LLM_MIN_ADVICE: 2
  };
