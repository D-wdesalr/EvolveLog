// 本地调试：node --env-file=.env dev.mjs（默认 :8787）
import http from 'node:http';
import { handle } from './index.mjs';

const port = Number(process.env.PORT) || 8787;

const server = http.createServer(async function (req, res) {
  try {
    const headers = new Headers();
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
    }
    const method = String(req.method || 'GET').toUpperCase();
    let body;
    if (method !== 'GET' && method !== 'HEAD') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = Buffer.concat(chunks).toString('utf8');
    }
    const url = 'http://' + (req.headers.host || ('127.0.0.1:' + port)) + (req.url || '/');
    const request = new Request(url, { method: method, headers: headers, body: body });
    const response = await handle(request, process.env);
    res.statusCode = response.status;
    response.headers.forEach(function (value, key) { res.setHeader(key, value); });
    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
  } catch (error) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: { code: 'internal', message: 'internal' } }));
  }
});

server.listen(port, function () {
  console.log('[llm-proxy] listening on http://127.0.0.1:' + port);
});
