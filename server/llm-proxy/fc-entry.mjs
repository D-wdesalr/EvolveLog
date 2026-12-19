// 阿里云函数计算 FC 3.0 · HTTP 触发器入口适配
// 把 FC 事件转换为 Web 标准 Request，再交给 index.mjs 的 handle
import { handle } from './index.mjs';

function normalizeEvent(event) {
  if (Buffer.isBuffer(event) || event instanceof Uint8Array) {
    const text = Buffer.from(event).toString('utf8');
    try { return JSON.parse(text); } catch (error) { return event; }
  }
  if (typeof event === 'string') {
    try { return JSON.parse(event); } catch (error) { return event; }
  }
  return event;
}

function decodeBody(raw, isBase64) {
  if (raw == null) return undefined;
  if (typeof raw === 'string') return isBase64 ? Buffer.from(raw, 'base64').toString('utf8') : raw;
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) return Buffer.from(raw).toString('utf8');
  return JSON.stringify(raw);
}

function eventToRequest(rawEvent) {
  const event = normalizeEvent(rawEvent);
  if (typeof Request !== 'undefined' && event instanceof Request) return event;
  if (!event || typeof event !== 'object') {
    return new Request('http://localhost/', { method: 'GET' });
  }
  const context = event.requestContext && typeof event.requestContext === 'object' ? event.requestContext : {};
  const http = context.http && typeof context.http === 'object' ? context.http : {};
  const headers = new Headers();
  const rawHeaders = event.headers && typeof event.headers === 'object' ? event.headers : {};
  for (const key of Object.keys(rawHeaders)) {
    const value = rawHeaders[key];
    if (value == null) continue;
    if (Array.isArray(value)) value.forEach(function (item) { headers.append(key, String(item)); });
    else headers.set(key, String(value));
  }
  const method = String(http.method || event.method || 'GET').toUpperCase();
  const rawPath = String(event.rawPath || event.path || http.path || '/');
  const search = new URLSearchParams();
  const query = event.queryParameters && typeof event.queryParameters === 'object' ? event.queryParameters : {};
  for (const key of Object.keys(query)) {
    const value = query[key];
    if (Array.isArray(value)) value.forEach(function (item) { search.append(key, String(item)); });
    else if (value != null) search.append(key, String(value));
  }
  const queryString = search.toString();
  const proto = headers.get('x-forwarded-proto') || 'https';
  const host = headers.get('host') || context.domainName || http.domainName || 'localhost';
  const path = rawPath.charAt(0) === '/' ? rawPath : '/' + rawPath;
  const url = proto + '://' + host + path + (queryString ? '?' + queryString : '');
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const body = hasBody ? decodeBody(event.body, event.isBase64Encoded === true) : undefined;
  return new Request(url, { method: method, headers: headers, body: body });
}

export async function handler(event, context) {
  const response = await handle(eventToRequest(event), process.env);
  const headers = {};
  response.headers.forEach(function (value, key) { headers[key] = value; });
  const body = await response.text();
  return {
    statusCode: response.status,
    headers: headers,
    body: body,
    isBase64Encoded: false
  };
}

export default handler;
