// Evolve Log 模型代理：智谱主链 + 火山方舟备链，零依赖 Web 标准实现
// 入口：export async function handle(request, env) → Response

const ZHIPU_ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const ARK_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';

const DEFAULTS = {
  zhipuModel: 'glm-4.7-flash',
  zhipuTimeoutMs: 8000,
  arkModels: 'doubao-seed-2-2-turbo-261215,deepseek-v4-1-flash-economy-261214',
  arkTimeoutMs: 5000,
  arkDailyMax: 200,
  maxPromptChars: 6000,
  maxBodyBytes: 16384
};

// 实例内存里的方舟每日计数：尽力而为，跨实例不精确
let arkDay = '';
let arkCount = 0;

function readEnv(env, key) {
  if (!env || typeof env !== 'object') return '';
  const value = env[key];
  return value == null ? '' : String(value).trim();
}

function positiveInt(value, fallback) {
  if (!/^\d+$/.test(value)) return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

function readConfig(env) {
  const seen = new Set();
  const arkModels = (readEnv(env, 'ARK_MODELS') || DEFAULTS.arkModels)
    .split(',')
    .map(function (item) { return item.trim(); })
    .filter(function (item) {
      if (!item || seen.has(item)) return false;
      seen.add(item);
      return true;
    });
  const allowedOrigins = readEnv(env, 'ALLOWED_ORIGINS')
    .split(',')
    .map(function (item) { return item.trim(); })
    .filter(Boolean);
  return {
    zhipuKey: readEnv(env, 'ZHIPU_API_KEY'),
    zhipuModel: readEnv(env, 'ZHIPU_MODEL') || DEFAULTS.zhipuModel,
    zhipuTimeoutMs: positiveInt(readEnv(env, 'ZHIPU_TIMEOUT_MS'), DEFAULTS.zhipuTimeoutMs),
    arkKey: readEnv(env, 'ARK_API_KEY'),
    arkModels: arkModels,
    arkTimeoutMs: positiveInt(readEnv(env, 'ARK_TIMEOUT_MS'), DEFAULTS.arkTimeoutMs),
    arkDailyMax: positiveInt(readEnv(env, 'ARK_DAILY_MAX'), DEFAULTS.arkDailyMax),
    allowedOrigins: allowedOrigins,
    appToken: readEnv(env, 'APP_TOKEN'),
    maxPromptChars: positiveInt(readEnv(env, 'MAX_PROMPT_CHARS'), DEFAULTS.maxPromptChars),
    maxBodyBytes: positiveInt(readEnv(env, 'MAX_BODY_BYTES'), DEFAULTS.maxBodyBytes)
  };
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'content-type, x-app-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400'
  };
}

function jsonResponse(status, payload, extraHeaders) {
  return new Response(JSON.stringify(payload), {
    status: status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders || {})
  });
}

function errorResponse(status, code, message, extraHeaders) {
  return jsonResponse(status, { ok: false, error: { code: code, message: message } }, extraHeaders);
}

function readContent(data) {
  if (!data || typeof data !== 'object') return '';
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = choices.length ? choices[0] : null;
  const message = first && typeof first === 'object' ? first.message : null;
  let content = message && typeof message === 'object' ? message.content : '';
  if (Array.isArray(content)) {
    content = content.map(function (part) {
      if (typeof part === 'string') return part;
      return part && typeof part === 'object' && typeof part.text === 'string' ? part.text : '';
    }).join('');
  }
  return typeof content === 'string' ? content : '';
}

function takeArkSlot(dailyMax) {
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  if (day !== arkDay) {
    arkDay = day;
    arkCount = 0;
  }
  if (arkCount >= dailyMax) return false;
  arkCount += 1;
  return true;
}

async function callUpstream(item, prompt, settings) {
  if (item.provider === 'ark' && !takeArkSlot(settings.arkDailyMax)) {
    return { ok: false, reason: 'daily_cap' };
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(function () {
    timedOut = true;
    if (controller) {
      try { controller.abort(); } catch (error) { /* 忽略中断异常 */ }
    }
  }, item.timeoutMs);
  try {
    const response = await fetch(item.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + item.key
      },
      body: JSON.stringify({
        model: item.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_tokens: 1200,
        thinking: { type: 'disabled' }
      }),
      signal: controller ? controller.signal : undefined
    });
    if (!response || !response.ok) {
      return { ok: false, reason: timedOut ? 'timeout' : 'http' + (response ? response.status : 0) };
    }
    let data;
    try {
      data = await response.json();
    } catch (error) {
      return { ok: false, reason: 'parse' };
    }
    if (data && typeof data === 'object' && data.error) return { ok: false, reason: 'api' };
    const content = readContent(data);
    if (!content.trim()) return { ok: false, reason: 'empty' };
    return { ok: true, content: content };
  } catch (error) {
    return { ok: false, reason: timedOut ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export async function handle(request, env) {
  const startedAt = Date.now();
  let path = '';
  let origin = '';
  let promptChars = 0;
  let tokenOk = null;
  function log(status, extra) {
    try {
      const info = extra || {};
      console.log(JSON.stringify({
        path: path,
        status: status,
        provider: info.provider || '',
        model: info.model || '',
        ms: Date.now() - startedAt,
        reason: info.reason || '',
        promptChars: promptChars,
        origin: origin,
        tokenOk: tokenOk
      }));
    } catch (error) { /* 日志失败不影响响应 */ }
  }

  try {
    const url = new URL(request.url);
    path = url.pathname;
    const method = String(request.method || 'GET').toUpperCase();
    const headers = request.headers;
    origin = headers.get('origin') || '';
    const settings = readConfig(env);
    const originAllowed = !!origin && settings.allowedOrigins.indexOf(origin) > -1;
    const baseHeaders = originAllowed ? corsHeaders(origin) : null;

    if (method === 'OPTIONS') {
      if (originAllowed) {
        log(204, { reason: 'preflight' });
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }
      log(403, { reason: 'forbidden_origin' });
      return new Response(null, { status: 403 });
    }

    if (path === '/health' && method === 'GET') {
      log(200, { reason: 'ok' });
      return jsonResponse(200, {
        ok: true,
        providers: { zhipu: !!settings.zhipuKey, ark: !!settings.arkKey },
        version: '1'
      }, baseHeaders);
    }

    if (path !== '/api/advice') {
      log(404, { reason: 'not_found' });
      return errorResponse(404, 'not_found', 'not found', baseHeaders);
    }

    if (method !== 'POST') {
      log(405, { reason: 'method_not_allowed' });
      return errorResponse(405, 'method_not_allowed', 'method not allowed', baseHeaders);
    }

    if (origin && !originAllowed) {
      log(403, { reason: 'forbidden_origin' });
      return errorResponse(403, 'forbidden_origin', 'origin not allowed');
    }

    const tokenOkNow = !settings.appToken || headers.get('x-app-token') === settings.appToken;
    tokenOk = tokenOkNow;
    if (!tokenOkNow) {
      log(403, { reason: 'bad_token' });
      return errorResponse(403, 'bad_token', 'bad token');
    }

    const declared = Number(headers.get('content-length') || '');
    if (Number.isFinite(declared) && declared > settings.maxBodyBytes) {
      log(400, { reason: 'invalid_request' });
      return errorResponse(400, 'invalid_request', 'body too large', baseHeaders);
    }

    let rawBody = '';
    try {
      rawBody = await request.text();
    } catch (error) {
      log(400, { reason: 'invalid_request' });
      return errorResponse(400, 'invalid_request', 'invalid body', baseHeaders);
    }
    if (new TextEncoder().encode(rawBody).length > settings.maxBodyBytes) {
      log(400, { reason: 'invalid_request' });
      return errorResponse(400, 'invalid_request', 'body too large', baseHeaders);
    }

    let json;
    try {
      json = JSON.parse(rawBody);
    } catch (error) {
      log(400, { reason: 'invalid_request' });
      return errorResponse(400, 'invalid_request', 'invalid json', baseHeaders);
    }
    const prompt = json && typeof json === 'object' && typeof json.prompt === 'string'
      ? json.prompt.trim()
      : '';
    promptChars = Array.from(prompt).length;
    if (!promptChars) {
      log(400, { reason: 'invalid_request' });
      return errorResponse(400, 'invalid_request', 'missing prompt', baseHeaders);
    }
    if (promptChars > settings.maxPromptChars) {
      log(400, { reason: 'invalid_request' });
      return errorResponse(400, 'invalid_request', 'prompt too long', baseHeaders);
    }

    const chain = [];
    if (settings.zhipuKey) {
      chain.push({
        provider: 'zhipu',
        label: 'zhipu',
        model: settings.zhipuModel,
        timeoutMs: settings.zhipuTimeoutMs,
        key: settings.zhipuKey,
        endpoint: ZHIPU_ENDPOINT
      });
    }
    if (settings.arkKey) {
      settings.arkModels.forEach(function (model, index) {
        chain.push({
          provider: 'ark',
          label: 'ark' + (index + 1),
          model: model,
          timeoutMs: settings.arkTimeoutMs,
          key: settings.arkKey,
          endpoint: ARK_ENDPOINT
        });
      });
    }
    if (!chain.length) {
      log(502, { reason: 'no_provider' });
      return errorResponse(502, 'upstream_failed', 'no_provider', baseHeaders);
    }

    const reasons = [];
    for (const item of chain) {
      const result = await callUpstream(item, prompt, settings);
      if (result.ok) {
        log(200, { provider: item.provider, model: item.model, reason: 'ok' });
        return jsonResponse(200, {
          ok: true,
          content: result.content,
          provider: item.provider,
          model: item.model,
          ms: Date.now() - startedAt
        }, baseHeaders);
      }
      reasons.push(item.label + ':' + result.reason);
    }
    log(502, { reason: reasons.join(' ') });
    return errorResponse(502, 'upstream_failed', reasons.join(' '), baseHeaders);
  } catch (error) {
    log(500, { reason: 'internal' });
    return errorResponse(500, 'internal', 'internal');
  }
}
