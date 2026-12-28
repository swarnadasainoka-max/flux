import {
  addRequestLog,
  clearRequestLogs,
  hasConfiguredGeminiKey,
  on,
  saveSettings,
  state
} from './state.js';
import { triggerDownload } from './zip.js';

const DEFAULT_ADMIN_SHA256 = '84202e8092a681f1ea1d73d3e1e48b68f3f2ccdda6654d5970f43be16d266237';
const DEFAULT_ADMIN_B64 = 'Zmx1eDpKRVRIQUAyMDI2';

async function hashPin(pin) {
  const bytes = new TextEncoder().encode(`flux-admin:${pin}`);
  if (window.crypto?.subtle) {
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic encoding if non-secure context
  return btoa(`flux:${pin}`);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function initAdminPanel({ showToast }) {
  const modal = document.getElementById('adminModal');
  const pinGate = document.getElementById('adminPinGate');
  const consoleBody = document.getElementById('adminConsoleBody');
  const pinUnlockInput = document.getElementById('adminPinUnlockInput');
  const pinError = document.getElementById('adminPinError');

  const kpiApiState = document.getElementById('kpiApiState');
  const kpiTotalReqs = document.getElementById('kpiTotalReqs');
  const kpiTotalTokens = document.getElementById('kpiTotalTokens');
  const kpiProjectsFiles = document.getElementById('kpiProjectsFiles');

  const healthModelSelect = document.getElementById('adminHealthModel');
  const btnRunHealth = document.getElementById('btnRunLiveHealth');
  const healthOutput = document.getElementById('adminHealthOutput');

  const defaultModelSelect = document.getElementById('adminDefaultModel');
  const maxStepsInput = document.getElementById('adminMaxSteps');
  const systemPromptInput = document.getElementById('adminSystemPrompt');

  const logsCount = document.getElementById('adminLogsCount');
  const logsTable = document.getElementById('adminLogsTable');

  const pinStatusText = document.getElementById('adminPinStatusText');
  const newPinInput = document.getElementById('adminNewPinInput');

  let unlockedThisSession = false;

  function switchTab(tabName) {
    document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-admin-tab') === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['health', 'policy', 'logs', 'security'].forEach((name) => {
      const panel = document.getElementById(`adminPanel-${name}`);
      if (panel) panel.classList.toggle('hidden', name !== tabName);
    });
  }

  function renderMetrics() {
    const ready = hasConfiguredGeminiKey();
    kpiApiState.textContent = state.settings.apiKey?.trim()
      ? 'Custom Key'
      : state.hasServerKey
        ? 'Server Active'
        : 'Key Missing';
    kpiApiState.className = `kpi-val ${ready ? 'ok' : 'err'}`;

    kpiTotalReqs.textContent = String(state.requestLogs.length);
    const totalTokens = state.requestLogs.reduce((sum, l) => sum + Number(l.tokens || 0), 0);
    kpiTotalTokens.textContent = totalTokens.toLocaleString();

    const fileTotal = state.projects.reduce((sum, p) => sum + Object.keys(p.files || {}).length, 0);
    kpiProjectsFiles.textContent = `${state.projects.length} / ${fileTotal}`;

    pinStatusText.textContent = state.settings.adminPinHash
      ? 'Custom Admin Password protection is active.'
      : 'Default Admin Password protection is active. Set a custom password below anytime.';
  }

  function renderLogs() {
    const logs = state.requestLogs;
    logsCount.textContent = `${logs.length} recorded ${logs.length === 1 ? 'request' : 'requests'}`;
    logsTable.innerHTML = '';

    if (logs.length === 0) {
      logsTable.innerHTML = '<div class="console-empty">No API requests recorded yet. Send a message or run a live health check.</div>';
      return;
    }

    for (const log of logs.slice(0, 60)) {
      const row = document.createElement('div');
      row.className = 'log-row';
      const timeStr = new Date(log.time).toLocaleTimeString();
      const statusCls = log.ok ? 'ok' : 'err';
      const statusText = log.ok ? 'OK' : 'ERR';

      row.innerHTML = `
        <div class="log-row-main">
          <div class="log-row-top">
            <span class="log-pill ${statusCls}">${statusText}</span>
            <span>${escapeHtml(log.model || 'gemini-helium')}</span>
            <span style="color:var(--text-muted)">${escapeHtml(log.mode || 'Remote')}</span>
          </div>
          <div class="log-row-sub"></div>
        </div>
        <div class="log-row-meta">${log.latencyMs ? `${log.latencyMs}ms` : ''} · ${Number(log.tokens || 0)} tok · ${timeStr}</div>
      `;
      row.querySelector('.log-row-sub').textContent = log.error
        ? `Error: ${log.error}`
        : log.prompt || 'Live health check';
      logsTable.appendChild(row);
    }
  }

  function syncPolicyInputs() {
    healthModelSelect.value = state.settings.model || 'gemini-helium';
    defaultModelSelect.value = state.settings.model || 'gemini-helium';
    maxStepsInput.value = String(state.settings.maxAgentSteps || 10);
    systemPromptInput.value = state.settings.customSystemPrompt || '';
  }

  async function runLiveHealthCheck() {
    const model = healthModelSelect.value;
    btnRunHealth.disabled = true;
    btnRunHealth.textContent = 'Checking...';
    healthOutput.className = 'health-result-box';
    healthOutput.textContent = `Running live Gemini Interactions API handshake on "${model}"...`;

    const headers = { 'Content-Type': 'application/json' };
    if (state.settings.apiKey?.trim()) {
      headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
    }

    try {
      const res = await fetch('/api/health', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          apiVersion: state.settings.apiVersion || 'v1'
        })
      });
      const data = await res.json();

      addRequestLog({
        model: data.model || model,
        mode: 'Health Check',
        prompt: 'POST /api/health diagnostic ping',
        tokens: data.usage?.total_tokens || 0,
        latencyMs: data.latencyMs || 0,
        ok: Boolean(data.ok),
        error: data.ok ? null : data.error
      });

      if (data.ok) {
        healthOutput.className = 'health-result-box ok';
        healthOutput.textContent = [
          `STATUS      : ONLINE (HTTP ${data.httpStatus || 200})`,
          `KEY SOURCE  : ${data.keySource === 'server_env' ? 'Encrypted Server Env (GEMINI_API_KEY)' : 'Browser Override Key'}`,
          `MODEL       : ${data.model} (${data.apiVersion})`,
          `LATENCY     : ${data.latencyMs} ms`,
          `REPLY       : "${data.reply}"`,
          `TOKENS      : ${data.usage?.total_tokens ?? 'n/a'}`
        ].join('\n');
        showToast('Gemini API live check passed!', 'success');
      } else {
        healthOutput.className = 'health-result-box err';
        healthOutput.textContent = [
          `STATUS      : FAILED (HTTP ${data.httpStatus || 'ERR'})`,
          `KEY SOURCE  : ${data.keySource || 'unknown'}`,
          `MODEL       : ${data.model || model}`,
          `LATENCY     : ${data.latencyMs || 0} ms`,
          `ERROR       : ${data.error || 'Unknown error'}`
        ].join('\n');
        showToast('Gemini API check failed — see diagnostics.', 'error');
      }
    } catch (err) {
      healthOutput.className = 'health-result-box err';
      healthOutput.textContent = `STATUS: NETWORK ERROR\nDETAIL: ${err.message}`;
    } finally {
      btnRunHealth.disabled = false;
      btnRunHealth.textContent = 'Run Live Check';
      renderMetrics();
      renderLogs();
    }
  }

  function openAdminModal() {
    renderMetrics();
    renderLogs();
    syncPolicyInputs();
    switchTab('health');

    const needsPin = !unlockedThisSession;
    pinGate.classList.toggle('hidden', !needsPin);
    consoleBody.classList.toggle('hidden', needsPin);
    pinError.classList.add('hidden');
    pinUnlockInput.value = '';
    modal.classList.remove('hidden');

    if (needsPin) {
      setTimeout(() => pinUnlockInput.focus(), 40);
    }
  }

  // Event wiring
  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-admin-tab')));
  });

  btnRunHealth.addEventListener('click', runLiveHealthCheck);

  document.getElementById('btnSaveAdminPolicy').addEventListener('click', () => {
    const steps = Math.max(1, Math.min(15, Number(maxStepsInput.value) || 10));
    saveSettings({
      model: defaultModelSelect.value,
      maxAgentSteps: steps,
      customSystemPrompt: systemPromptInput.value.trim()
    });
    showToast('Saved Flux Admin policy', 'success');
  });

  document.getElementById('btnResetSystemPrompt').addEventListener('click', () => {
    systemPromptInput.value = '';
    saveSettings({ customSystemPrompt: '' });
    showToast('Reset system instruction to Flux default', 'success');
  });

  document.getElementById('btnExportLogs').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.requestLogs, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `flux-audit-logs-${Date.now()}.json`);
    showToast('Exported audit logs JSON', 'success');
  });

  document.getElementById('btnClearLogs').addEventListener('click', () => {
    clearRequestLogs();
    renderMetrics();
    renderLogs();
    showToast('Cleared request audit logs', 'success');
  });

  document.getElementById('btnSetAdminPin').addEventListener('click', async () => {
    const pin = newPinInput.value.trim();
    if (pin.length < 4) {
      showToast('Admin Password must be at least 4 characters.', 'error');
      return;
    }
    const hashed = await hashPin(pin);
    saveSettings({ adminPinHash: hashed });
    unlockedThisSession = true;
    newPinInput.value = '';
    renderMetrics();
    showToast('Custom Admin Password saved!', 'success');
  });

  document.getElementById('btnRemoveAdminPin').addEventListener('click', () => {
    saveSettings({ adminPinHash: '' });
    unlockedThisSession = true;
    renderMetrics();
    showToast('Reset to default Admin Password', 'success');
  });

  async function tryUnlockPin() {
    const candidate = pinUnlockInput.value.trim();
    const hashed = await hashPin(candidate);
    const customHash = state.settings.adminPinHash;
    const isValid = customHash
      ? hashed === customHash
      : hashed === DEFAULT_ADMIN_SHA256 || hashed === DEFAULT_ADMIN_B64;

    if (isValid) {
      unlockedThisSession = true;
      pinGate.classList.add('hidden');
      consoleBody.classList.remove('hidden');
      pinError.classList.add('hidden');
      showToast('Admin Panel unlocked', 'success');
    } else {
      pinError.classList.remove('hidden');
    }
  }

  document.getElementById('btnAdminPinUnlock').addEventListener('click', tryUnlockPin);
  pinUnlockInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tryUnlockPin();
  });

  document.getElementById('btnAdminBackupAll').addEventListener('click', () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      app: 'Flux AI',
      projects: state.projects,
      automations: state.automations,
      requestLogs: state.requestLogs
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `flux-full-backup-${Date.now()}.json`);
    showToast('Exported full Flux workspace backup', 'success');
  });

  document.getElementById('btnAdminResetAll').addEventListener('click', () => {
    if (!confirm('Reset all local Flux projects, conversations, and logs?')) return;
    localStorage.clear();
    location.reload();
  });

  on('logs:change', () => {
    renderMetrics();
    renderLogs();
  });

  return { openAdminModal, runLiveHealthCheck };
}
