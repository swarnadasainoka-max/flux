/**
 * Frontend client for the Flux Local PC Bridge (http://127.0.0.1:4789).
 * Supports native Windows FluxPCBridge.exe (zero dependencies, 1-click auto-pair via ?pc_pair=...)
 * as well as the Node.js cross-platform bridge script.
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
    defaultCwd: ''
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

/**
 * When FluxPCBridge.exe launches on Windows, it opens
 * https://flux-ai-ide.vercel.app/?pc_pair=<TOKEN> automatically.
 * Capture & persist that token once and clean the URL bar immediately!
 */
export function captureAutoPairFromUrl() {
  try {
    const url = new URL(window.location.href);
    const pairToken = (url.searchParams.get('pc_pair') || '').trim();
    if (pairToken && pairToken.startsWith('fluxpc_')) {
      savePcConfig({ token: pairToken });
      url.searchParams.delete('pc_pair');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      return true;
    }
  } catch {
    // Ignore URL parse error
  }
  return false;
}

// Keep already-open tabs synced automatically when FluxPCBridge.exe pairs in another tab
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_PC_KEY && e.newValue) {
      try {
        const next = JSON.parse(e.newValue);
        if (next?.token && next.token !== pcBridgeState.config.token) {
          pcBridgeState.config = { ...pcBridgeState.config, ...next };
          pingPcBridge();
        }
      } catch {
        // Ignore
      }
    }
  });
}

async function pcFetch(endpoint, method = 'GET', body = null) {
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

export async function pingPcBridge() {
  try {
    const data = await pcFetch('/ping', 'GET');
    if (data?.ok) {
      pcBridgeState.connected = true;
      pcBridgeState.info = data;
      emit('pc:change', pcBridgeState);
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
    return { ok: false, error: 'Local PC Bridge is not running on 127.0.0.1:4789' };
  }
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

/**
 * Trigger direct download of the standalone native Windows x64 executable (FluxPCBridge.exe).
 * Zero dependencies required — no Node.js or Python needed on the user's PC!
 */
export function downloadWindowsExe() {
  const a = document.createElement('a');
  a.href = '/downloads/FluxPCBridge.exe';
  a.download = 'FluxPCBridge.exe';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 250);
}

/**
 * Fallback 1-click Windows .bat launcher (for users who prefer the Node.js script).
 */
export function downloadWindowsLauncher() {
  const origin = window.location.origin;
  const token = pcBridgeState.config.token;
  const bat = `@echo off
title FLUX AI - Local PC Bridge
echo ======================================================
echo   FLUX AI Local PC Bridge (One-Time Authorization)
echo ======================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is required for the .bat script. Download FluxPCBridge.exe instead!
  pause
  exit /b 1
)
set FLUX_DIR=%USERPROFILE%\\.flux-ai
if not exist "%FLUX_DIR%" mkdir "%FLUX_DIR%"
curl -fsSL "${origin}/downloads/flux-pc-bridge.mjs" -o "%FLUX_DIR%\\flux-pc-bridge.mjs"
set FLUX_PC_TOKEN=${token}
node "%FLUX_DIR%\\flux-pc-bridge.mjs"
pause
`;
  triggerDownload(new Blob([bat], { type: 'text/plain; charset=utf-8' }), 'start-flux-pc.bat');
}

/**
 * 1-click macOS / Linux launcher (.sh).
 */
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
