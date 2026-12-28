import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import statusHandler from './api/status.js';
import geminiHandler from './api/gemini.js';
import healthHandler from './api/health.js';
import integrationsHandler from './api/integrations.js';
import mediaHandler from './api/media.js';
import runHandler from './api/run.js';
import authHandler from './api/auth.js';
import browserHandler from './api/browser.js';
import terminalHandler from './api/terminal.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.exe': 'application/vnd.microsoft.portable-executable'
};

function enhanceResponse(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(obj));
    return res;
  };
  res.send = (body) => {
    res.end(body);
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  enhanceResponse(res);
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/status') {
      return await statusHandler(req, res);
    }
    if (pathname === '/api/gemini') {
      return await geminiHandler(req, res);
    }
    if (pathname === '/api/health') {
      return await healthHandler(req, res);
    }
    if (pathname === '/api/integrations') {
      return await integrationsHandler(req, res);
    }
    if (pathname === '/api/media') {
      return await mediaHandler(req, res);
    }
    if (pathname === '/api/run') {
      return await runHandler(req, res);
    }
    if (pathname === '/api/browser') {
      return await browserHandler(req, res);
    }
    if (pathname === '/api/terminal') {
      return await terminalHandler(req, res);
    }
    if (pathname === '/api/auth' || pathname.startsWith('/api/auth/')) {
      if (pathname === '/api/auth/google') req.url = '/api/auth?action=login';
      else if (pathname === '/api/auth/callback') req.url = `/api/auth?action=callback&${url.searchParams.toString()}`;
      else if (pathname === '/api/auth/me') req.url = '/api/auth?action=me';
      else if (pathname === '/api/auth/logout') req.url = '/api/auth?action=logout';
      return await authHandler(req, res);
    }

    const safePath = path.normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(PUBLIC_DIR, safePath);

    try {
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
    } catch {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Server error: ${err.message}`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Flux running at http://127.0.0.1:${PORT}`);
});
