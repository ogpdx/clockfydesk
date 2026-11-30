/**
 * Servidor local do Clockfy Desk – Node.js puro, sem dependências (sem npm install).
 * - Serve os arquivos estáticos em http://localhost:5173
 * - Proxy de /api/* -> API do Clockfy (evita CORS / mixed content)
 * Uso: node serve.js   (ou dê dois cliques em iniciar.bat)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = 5173;
const API_BASE = 'http://clockfy.cervejariacidadeimperial.com/api/v1';
const ROOT = __dirname;
const FWD_HEADERS = ['x-api-key', 'content-type', 'accept'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function proxy(req, res) {
  const target = new URL(API_BASE + req.url.slice('/api'.length));
  const headers = {};
  for (const h of FWD_HEADERS) if (req.headers[h]) headers[h] = req.headers[h];

  const upstream = http.request(
    target,
    { method: req.method, headers, timeout: 30000 },
    (up) => {
      res.writeHead(up.statusCode, { 'Content-Type': up.headers['content-type'] || 'application/json' });
      up.pipe(res);
    }
  );
  upstream.on('timeout', () => upstream.destroy(new Error('Timeout na API')));
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Erro no proxy: ' + err.message);
  });
  req.pipe(upstream);
}

function serveStatic(req, res) {
  let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(ROOT, pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }

  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

http
  .createServer((req, res) => {
    if (req.url === '/api' || req.url.startsWith('/api/')) return proxy(req, res);
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    serveStatic(req, res);
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`Clockfy Desk rodando em http://localhost:${PORT}  (Ctrl+C para sair)`);
  });
