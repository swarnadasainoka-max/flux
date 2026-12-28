#!/usr/bin/env node
/**
 * Flux AI — Local PC Companion Bridge (Zero External Dependencies)
 * ----------------------------------------------------------------
 * Grants your Flux AI web workspace (https://flux-ai-ide.vercel.app) secure,
 * one-time-authorized access to your local computer:
 *  - Run any shell command / install packages (npm, pip, cargo, go, python, gcc, etc.)
 *  - Read & write files in any local folder
 *  - Open desktop apps & games
 *  - Capture live desktop screenshots for Gemini Vision
 *  - Control mouse & keyboard (including autonomous app & game play)
 *
 * Security:
 *  - Binds strictly to 127.0.0.1 (local machine only — unreachable from LAN/internet)
 *  - Requires your unique Pairing Token in Authorization: Bearer <token>
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

const PORT = Number(process.env.FLUX_PC_PORT || 4789);
const TOKEN = (process.env.FLUX_PC_TOKEN || process.argv[2] || '').trim();
const DEFAULT_CWD = process.env.FLUX_PC_CWD || process.cwd();

if (!TOKEN) {
  console.error('Missing Pairing Token. Start with: FLUX_PC_TOKEN=<token> node flux-pc-bridge.mjs');
  process.exit(1);
}

const PLATFORM = process.platform; // 'win32' | 'darwin' | 'linux'

function isAllowedOrigin(origin = '') {
  if (!origin) return true;
  return (
    origin === 'https://flux-ai-ide.vercel.app' ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  );
}

function setCors(req, res) {
  const origin = req.headers.origin || '';
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '600');
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

async function runPowerShell(script) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { maxBuffer: 25 * 1024 * 1024, timeout: 30000 }
  );
}

async function captureDesktopScreenshot() {
  const tmpFile = path.join(os.tmpdir(), `flux-screen-${Date.now()}.png`);
  try {
    if (PLATFORM === 'win32') {
      const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save('${tmpFile.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output "$($bounds.Width)x$($bounds.Height)"
`;
      const { stdout } = await runPowerShell(ps);
      const dims = (stdout || '').trim().split('x');
      const data = await fs.readFile(tmpFile);
      return {
        ok: true,
        width: Number(dims[0]) || 1920,
        height: Number(dims[1]) || 1080,
        mimeType: 'image/png',
        data: data.toString('base64')
      };
    }

    if (PLATFORM === 'darwin') {
      await execFileAsync('screencapture', ['-x', '-t', 'png', tmpFile], { timeout: 15000 });
      const data = await fs.readFile(tmpFile);
      return { ok: true, mimeType: 'image/png', data: data.toString('base64') };
    }

    // Linux fallback chain
    const tools = [
      ['scrot', [tmpFile]],
      ['gnome-screenshot', ['-f', tmpFile]],
      ['import', ['-window', 'root', tmpFile]]
    ];
    let captured = false;
    for (const [bin, args] of tools) {
      try {
        await execFileAsync(bin, args, { timeout: 15000 });
        captured = true;
        break;
      } catch {
        // Try next screenshot tool
      }
    }
    if (!captured) {
      return { ok: false, error: 'No screenshot utility found on Linux. Install scrot or imagemagick.' };
    }
    const data = await fs.readFile(tmpFile);
    return { ok: true, mimeType: 'image/png', data: data.toString('base64') };
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}

async function performMouseAction({ action = 'click', x = 0, y = 0, button = 'left' }) {
  const nx = Math.round(Number(x) || 0);
  const ny = Math.round(Number(y) || 0);

  if (PLATFORM === 'win32') {
    const downFlag = button === 'right' ? '0x0008' : '0x0002';
    const upFlag = button === 'right' ? '0x0010' : '0x0004';
    const clickSnippet =
      action === 'move'
        ? ''
        : action === 'double_click'
          ? `[FluxMouse]::mouse_event(${downFlag},0,0,0,0); [FluxMouse]::mouse_event(${upFlag},0,0,0,0); Start-Sleep -Milliseconds 60; [FluxMouse]::mouse_event(${downFlag},0,0,0,0); [FluxMouse]::mouse_event(${upFlag},0,0,0,0);`
          : `[FluxMouse]::mouse_event(${downFlag},0,0,0,0); [FluxMouse]::mouse_event(${upFlag},0,0,0,0);`;

    const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class FluxMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo);
}
"@
[FluxMouse]::SetCursorPos(${nx}, ${ny}) | Out-Null
Start-Sleep -Milliseconds 25
${clickSnippet}
`;
    await runPowerShell(ps);
    return { ok: true, action, x: nx, y: ny, button };
  }

  if (PLATFORM === 'linux') {
    const btnNum = button === 'right' ? '3' : '1';
    if (action === 'move') {
      await execFileAsync('xdotool', ['mousemove', String(nx), String(ny)]);
    } else if (action === 'double_click') {
      await execFileAsync('xdotool', ['mousemove', String(nx), String(ny), 'click', '--repeat', '2', btnNum]);
    } else {
      await execFileAsync('xdotool', ['mousemove', String(nx), String(ny), 'click', btnNum]);
    }
    return { ok: true, action, x: nx, y: ny, button };
  }

  if (PLATFORM === 'darwin') {
    await execFileAsync('cliclick', [action === 'move' ? `m:${nx},${ny}` : `c:${nx},${ny}`]);
    return { ok: true, action, x: nx, y: ny, button };
  }

  return { ok: false, error: `Unsupported platform for mouse control: ${PLATFORM}` };
}

function toWinSendKeys(key) {
  const map = {
    enter: '{ENTER}',
    return: '{ENTER}',
    space: ' ',
    tab: '{TAB}',
    escape: '{ESC}',
    esc: '{ESC}',
    backspace: '{BACKSPACE}',
    delete: '{DELETE}',
    up: '{UP}',
    arrowup: '{UP}',
    down: '{DOWN}',
    arrowdown: '{DOWN}',
    left: '{LEFT}',
    arrowleft: '{LEFT}',
    right: '{RIGHT}',
    arrowright: '{RIGHT}'
  };
  const lower = String(key || '').toLowerCase().trim();
  return map[lower] || String(key || '');
}

async function performKeyboardAction({ action = 'press', keys = '', text = '' }) {
  if (PLATFORM === 'win32') {
    const payload = action === 'type' ? String(text || keys || '') : toWinSendKeys(keys || text);
    const escaped = payload.replace(/'/g, "''");
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${escaped}')
`;
    await runPowerShell(ps);
    return { ok: true, action, sent: payload };
  }

  if (PLATFORM === 'linux') {
    if (action === 'type') {
      await execFileAsync('xdotool', ['type', '--delay', '20', String(text || keys)]);
    } else {
      await execFileAsync('xdotool', ['key', String(keys || text)]);
    }
    return { ok: true, action, sent: text || keys };
  }

  if (PLATFORM === 'darwin') {
    const safe = String(text || keys).replace(/"/g, '\\"');
    await execFileAsync('osascript', ['-e', `tell application "System Events" to keystroke "${safe}"`]);
    return { ok: true, action, sent: text || keys };
  }

  return { ok: false, error: `Unsupported platform for keyboard control: ${PLATFORM}` };
}

const server = http.createServer(async (req, res) => {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && (req.url === '/' || req.url === '/status')) {
    const pairUrl = `https://flux-ai-ide.vercel.app/?pc_pair=${encodeURIComponent(TOKEN)}`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>FLUX AI — Local PC Bridge</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07080a;color:#eef0f4;font-family:system-ui,sans-serif;padding:20px}.card{max-width:480px;background:#121316;border:1px solid #262932;border-radius:16px;padding:26px}.btn{display:block;text-align:center;padding:11px 16px;border-radius:10px;background:#eef0f4;color:#07080a;font-weight:600;text-decoration:none;margin-top:16px}</style></head>
<body><div class="card"><h2 style="margin-top:0">∞ FLUX AI PC Bridge ONLINE</h2><p style="color:#9ba3b4">Connected host: <strong>${os.hostname()}</strong> (${PLATFORM})<br>Workspace: <code>${DEFAULT_CWD}</code></p><a class="btn" href="${pairUrl}">Open FLUX AI &amp; Auto-Connect →</a><p style="font-size:12px;color:#94a3b4;margin-top:14px">Using Brave? Turn Brave Shields OFF for <code>flux-ai-ide.vercel.app</code> so localhost pairing works.</p></div></body></html>`);
    return;
  }

  const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (auth !== TOKEN) {
    return sendJson(res, 401, { ok: false, error: 'Invalid Flux PC Pairing Token.' });
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  try {
    if (req.method === 'GET' && url.pathname === '/ping') {
      return sendJson(res, 200, {
        ok: true,
        app: 'Flux Local PC Bridge',
        platform: PLATFORM,
        hostname: os.hostname(),
        arch: process.arch,
        cwd: DEFAULT_CWD,
        nodeVersion: process.version
      });
    }

    if (req.method !== 'POST') {
      return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    }

    const body = await readJson(req);

    if (url.pathname === '/exec') {
      const command = String(body.command || '').trim();
      if (!command) return sendJson(res, 400, { ok: false, error: 'Missing command' });
      const cwd = body.cwd ? path.resolve(DEFAULT_CWD, body.cwd) : DEFAULT_CWD;
      const timeout = Math.min(180000, Math.max(5000, Number(body.timeoutMs) || 60000));
      try {
        const { stdout, stderr } = await execAsync(command, {
          cwd,
          timeout,
          maxBuffer: 15 * 1024 * 1024
        });
        return sendJson(res, 200, {
          ok: true,
          exitCode: 0,
          cwd,
          stdout: (stdout || '').slice(0, 12000),
          stderr: (stderr || '').slice(0, 6000)
        });
      } catch (err) {
        return sendJson(res, 200, {
          ok: false,
          exitCode: typeof err.code === 'number' ? err.code : 1,
          cwd,
          stdout: (err.stdout || '').slice(0, 12000),
          stderr: (err.stderr || err.message || '').slice(0, 6000)
        });
      }
    }

    if (url.pathname === '/fs/list') {
      const targetDir = body.dir ? path.resolve(DEFAULT_CWD, body.dir) : DEFAULT_CWD;
      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      return sendJson(res, 200, {
        ok: true,
        dir: targetDir,
        entries: entries.slice(0, 150).map((e) => ({
          name: e.name,
          type: e.isDirectory() ? 'dir' : 'file'
        }))
      });
    }

    if (url.pathname === '/fs/read') {
      const target = path.resolve(DEFAULT_CWD, String(body.path || ''));
      const content = await fs.readFile(target, 'utf8');
      return sendJson(res, 200, { ok: true, path: target, content: content.slice(0, 200000) });
    }

    if (url.pathname === '/fs/write') {
      const target = path.resolve(DEFAULT_CWD, String(body.path || ''));
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, String(body.content ?? ''), 'utf8');
      return sendJson(res, 200, { ok: true, path: target, bytes: Buffer.byteLength(String(body.content ?? ''), 'utf8') });
    }

    if (url.pathname === '/fs/delete') {
      const target = path.resolve(DEFAULT_CWD, String(body.path || ''));
      await fs.rm(target, { recursive: true, force: true });
      return sendJson(res, 200, { ok: true, deleted: target });
    }

    if (url.pathname === '/open') {
      const target = String(body.target || '').trim();
      if (!target) return sendJson(res, 400, { ok: false, error: 'Missing target app or URL' });
      const cmd =
        PLATFORM === 'win32'
          ? `start "" "${target.replace(/"/g, '')}"`
          : PLATFORM === 'darwin'
            ? `open "${target.replace(/"/g, '\\"')}"`
            : `xdg-open "${target.replace(/"/g, '\\"')}"`;
      await execAsync(cmd, { timeout: 10000 });
      return sendJson(res, 200, { ok: true, opened: target });
    }

    if (url.pathname === '/screen/capture') {
      const shot = await captureDesktopScreenshot();
      return sendJson(res, 200, shot);
    }

    if (url.pathname === '/input/mouse') {
      const resMouse = await performMouseAction(body);
      return sendJson(res, 200, resMouse);
    }

    if (url.pathname === '/input/keyboard') {
      const resKey = await performKeyboardAction(body);
      return sendJson(res, 200, resKey);
    }

    return sendJson(res, 404, { ok: false, error: `Unknown endpoint: ${url.pathname}` });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err?.message || 'Bridge internal error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  ∞ FLUX AI — Local PC Bridge ONLINE`);
  console.log(`  Listening : http://127.0.0.1:${PORT}`);
  console.log(`  Platform  : ${PLATFORM} (${os.hostname()})`);
  console.log(`  Workspace : ${DEFAULT_CWD}`);
  console.log(`  Keep this window open to give Flux AI live PC, terminal, and game control.\n`);
});
