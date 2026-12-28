/**
 * Unified PC & Native Desktop App Bridge client.
 * - When running inside the standalone FLUX AI Desktop App (FluxAI.exe), automatically
 *   uses same-origin /api/pc/* (zero CORS, zero pairing tokens, native Windows Folder Picker!).
 * - When running on the web (https://flux-ai-ide.vercel.app), falls back to 127.0.0.1:4789.
 */

import { emit } from './state.js';
import { triggerDownload } from './zip.js';

const STORAGE_PC_KEY = 'flux_pc_bridge_v1';

function generatePairingToken() {
  const bytes = new Uint8Array(18);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return 'fluxpc_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function loadPcConfig() {
  const defaults = {
    url: 'http://127.0.0.1:4789',
    token: generatePairingToken(),
    defaultCwd: '',
    bridgeEnabled: false
  };
  try {
    const raw = localStorage.getItem(STORAGE_PC_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_PC_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw);
    return { ...defaults, ...parsed, token: parsed.token || defaults.token };
  } catch {
    return defaults;
  }
}

export const pcBridgeState = {
  config: loadPcConfig(),
  isDesktopApp: false,
  connected: false,
  info: null,
  terminalHistory: []
};

export function savePcConfig(patch = {}) {
  pcBridgeState.config = { ...pcBridgeState.config, ...patch };
  try {
    localStorage.setItem(STORAGE_PC_KEY, JSON.stringify(pcBridgeState.config));
  } catch {
    // Ignore storage quota issues
  }
  emit('pc:change', pcBridgeState);
}

export function captureAutoPairFromUrl() {
  try {
    const url = new URL(window.location.href);
    const pairToken = (url.searchParams.get('pc_pair') || '').trim();
    if (pairToken && pairToken.startsWith('fluxpc_')) {
      savePcConfig({ token: pairToken, bridgeEnabled: true });
      url.searchParams.delete('pc_pair');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      return true;
    }
  } catch {
    // Ignore URL parse error
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_PC_KEY && e.newValue) {
      try {
        const next = JSON.parse(e.newValue);
        if (next?.token && next.token !== pcBridgeState.config.token) {
          pcBridgeState.config = { ...pcBridgeState.config, ...next };
          pingPcBridge({ auto: false });
        }
      } catch {
        // Ignore
      }
    }
  });
}

async function pcFetch(endpoint, method = 'GET', body = null) {
  if (pcBridgeState.isDesktopApp) {
    const headers = {};
    if (body !== null) headers['Content-Type'] = 'application/json';
    const res = await fetch(`/api/pc${endpoint}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined
    });
    return res.json();
  }

  const { url, token } = pcBridgeState.config;
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${url.replace(/\/+$/, '')}${endpoint}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  return res.json();
}

export async function pingPcBridge({ auto = false } = {}) {
  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');

  // 1. Check same-origin standalone FLUX AI Desktop App (/api/pc/ping) — zero permission popups!
  if (isLocalHost) {
    try {
      const nativeRes = await fetch('/api/pc/ping', { method: 'GET' });
      if (nativeRes.ok) {
        const data = await nativeRes.json();
        if (data?.ok) {
          pcBridgeState.isDesktopApp = true;
          pcBridgeState.connected = true;
          pcBridgeState.info = data;
          emit('pc:change', pcBridgeState);
          return { ok: true, info: data, desktop: true };
        }
      }
    } catch {
      // Not running inside standalone desktop app
    }
  }

  // On HTTPS web pages (especially /admin), avoid triggering browser Private Network Access popups
  // unless the user explicitly paired/enabled the local bridge or clicked Check Connection.
  if (auto && !isLocalHost && !pcBridgeState.config.bridgeEnabled) {
    return { ok: false, skipped: true };
  }

  // 2. External Local PC Bridge on 127.0.0.1:4789
  pcBridgeState.isDesktopApp = false;
  try {
    const data = await pcFetch('/ping', 'GET');
    if (data?.ok) {
      pcBridgeState.connected = true;
      pcBridgeState.info = data;
      if (!pcBridgeState.config.bridgeEnabled) {
        savePcConfig({ bridgeEnabled: true });
      } else {
        emit('pc:change', pcBridgeState);
      }
      return { ok: true, info: data };
    }
    pcBridgeState.connected = false;
    pcBridgeState.info = null;
    emit('pc:change', pcBridgeState);
    return { ok: false, error: data?.error || 'Unauthorized' };
  } catch {
    pcBridgeState.connected = false;
    pcBridgeState.info = null;
    emit('pc:change', pcBridgeState);
    return { ok: false, error: 'Install & open FluxAI.exe Desktop App for instant native PC control.' };
  }
}

export async function pcPickFolder() {
  return pcFetch('/pick-folder', 'POST', {});
}

export async function pcExec(command, cwd = '', opts = {}) {
  const res = await pcFetch('/exec', 'POST', {
    command,
    cwd: cwd || pcBridgeState.config.defaultCwd || '',
    shell: opts.shell || '',
    timeoutMs: opts.timeoutMs || 120000
  });
  pcBridgeState.terminalHistory.push({
    time: Date.now(),
    command,
    cwd: res.cwd || cwd,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    exitCode: res.exitCode ?? (res.ok ? 0 : 1)
  });
  if (pcBridgeState.terminalHistory.length > 60) {
    pcBridgeState.terminalHistory.shift();
  }
  emit('pc:terminal', pcBridgeState.terminalHistory);
  return res;
}

export async function pcStartServer(command, cwd = '', port = 0) {
  const res = await pcFetch('/start-server', 'POST', {
    command,
    cwd: cwd || pcBridgeState.config.defaultCwd || '',
    port: Number(port) || 0
  });
  pcBridgeState.terminalHistory.push({
    time: Date.now(),
    command: `[server] ${command}`,
    cwd: res.cwd || cwd,
    stdout: res.ok ? `Started background server (PID ${res.pid || 'ok'})${res.url ? ` at ${res.url}` : ''}` : '',
    stderr: res.ok ? '' : (res.error || 'Failed to start server'),
    exitCode: res.ok ? 0 : 1
  });
  emit('pc:terminal', pcBridgeState.terminalHistory);
  return res;
}

export async function pcInstall({ manager, pkg, cwd = '', global = false }) {
  const res = await pcFetch('/install', 'POST', {
    manager,
    package: pkg,
    cwd: cwd || pcBridgeState.config.defaultCwd || '',
    global: Boolean(global)
  });
  pcBridgeState.terminalHistory.push({
    time: Date.now(),
    command: res.command || `${manager} install ${pkg}`,
    cwd: res.cwd || cwd,
    stdout: res.stdout || '',
    stderr: res.stderr || res.error || '',
    exitCode: res.exitCode ?? (res.ok ? 0 : 1)
  });
  if (pcBridgeState.terminalHistory.length > 60) {
    pcBridgeState.terminalHistory.shift();
  }
  emit('pc:terminal', pcBridgeState.terminalHistory);
  return res;
}

export function pcListDir(dir = '') {
  return pcFetch('/fs/list', 'POST', { dir: dir || pcBridgeState.config.defaultCwd || '' });
}

export function pcReadFile(filePath) {
  return pcFetch('/fs/read', 'POST', { path: filePath });
}

export function pcWriteFile(filePath, content) {
  return pcFetch('/fs/write', 'POST', { path: filePath, content });
}

export function pcOpenApp(target) {
  return pcFetch('/open', 'POST', { target });
}

export function pcScreenshot() {
  return pcFetch('/screen/capture', 'POST', {});
}

export function pcMouse({ action, x, y, button = 'left', delta = 0 }) {
  return pcFetch('/input/mouse', 'POST', { action, x, y, button, delta });
}

export function pcKeyboard({ action, keys, text, holdMs = 0 }) {
  return pcFetch('/input/keyboard', 'POST', { action, keys, text, holdMs });
}

export function pcToggleStartup(enable = true) {
  return pcFetch('/startup', 'POST', { enable: Boolean(enable) });
}

export async function pcBuildExe({ filename, content = '', outputName = '', cwd = '' }) {
  const res = await pcFetch('/build-exe', 'POST', {
    filename,
    content,
    outputName,
    cwd: cwd || pcBridgeState.config.defaultCwd || ''
  });
  pcBridgeState.terminalHistory.push({
    time: Date.now(),
    command: `build-exe ${filename}${outputName ? ` -o ${outputName}` : ''}`,
    cwd: res.cwd || cwd || '',
    stdout: res.stdout || (res.ok ? `Built ${res.exePath || outputName}` : ''),
    stderr: res.stderr || (res.ok ? '' : res.error || 'Build failed'),
    exitCode: res.exitCode ?? (res.ok ? 0 : 1)
  });
  if (pcBridgeState.terminalHistory.length > 60) {
    pcBridgeState.terminalHistory.shift();
  }
  emit('pc:terminal', pcBridgeState.terminalHistory);
  return res;
}

export function downloadWindowsLauncher() {
  const origin = window.location.origin;
  const token = pcBridgeState.config.token;
  const bat = `@echo off
title FLUX AI - Local PC Bridge
set FLUX_DIR=%USERPROFILE%\\.flux-ai
if not exist "%FLUX_DIR%" mkdir "%FLUX_DIR%"
curl -fsSL "${origin}/downloads/flux-pc-bridge.mjs" -o "%FLUX_DIR%\\flux-pc-bridge.mjs"
set FLUX_PC_TOKEN=${token}
node "%FLUX_DIR%\\flux-pc-bridge.mjs"
pause
`;
  triggerDownload(new Blob([bat], { type: 'text/plain; charset=utf-8' }), 'start-flux-pc.bat');
}

export function downloadUnixLauncher() {
  const origin = window.location.origin;
  const token = pcBridgeState.config.token;
  const sh = `#!/usr/bin/env bash
set -e
mkdir -p "$HOME/.flux-ai"
curl -fsSL "${origin}/downloads/flux-pc-bridge.mjs" -o "$HOME/.flux-ai/flux-pc-bridge.mjs"
export FLUX_PC_TOKEN="${token}"
node "$HOME/.flux-ai/flux-pc-bridge.mjs"
`;
  triggerDownload(new Blob([sh], { type: 'text/x-shellscript; charset=utf-8' }), 'start-flux-pc.sh');
}
