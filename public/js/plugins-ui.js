import {
  hasConfiguredGeminiKey,
  saveIntegrations,
  saveSettings,
  state
} from './state.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function callIntegrationTest(provider, token) {
  const res = await fetch('/api/integrations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Integration-Token': token
    },
    body: JSON.stringify({ provider, action: 'test' })
  });
  return res.json();
}

export function initPluginsHub({ showToast, onOpenSettings, onOpenPreview, onExportZip }) {
  const container = document.getElementById('pluginsList');

  function render() {
    const { vercel, github, customConnectors } = state.integrations;

    container.innerHTML = `
      <!-- Vercel Plugin Card -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">▲ Vercel ${vercel.connected ? `<span class="plugin-pill ok">Connected · ${escapeHtml(vercel.username || 'Active')}</span>` : '<span class="plugin-pill">Not Connected</span>'}</span>
            <span class="feature-card-desc">Let Flux deploy any workspace app live to your Vercel account directly from chat.</span>
          </div>
          ${vercel.connected ? '<button type="button" class="btn btn-ghost btn-xs" id="btnDisconnectVercel">Disconnect</button>' : ''}
        </div>
        <div class="plugin-form-row">
          <input id="inputVercelToken" type="password" class="text-input" placeholder="Vercel Access Token (vercel.com/account/tokens)" value="${escapeHtml(vercel.token || '')}" autocomplete="off" />
          <input id="inputVercelTeam" type="text" class="text-input plugin-team-input" placeholder="Team ID (optional)" value="${escapeHtml(vercel.teamId || '')}" autocomplete="off" />
          <button type="button" class="btn btn-primary btn-sm" id="btnConnectVercel">${vercel.connected ? 'Update' : 'Connect'}</button>
        </div>
      </div>

      <!-- GitHub Plugin Card -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">🐙 GitHub ${github.connected ? `<span class="plugin-pill ok">Connected · @${escapeHtml(github.username || 'user')}</span>` : '<span class="plugin-pill">Not Connected</span>'}</span>
            <span class="feature-card-desc">Let Flux create repositories and push workspace files directly to GitHub.</span>
          </div>
          ${github.connected ? '<button type="button" class="btn btn-ghost btn-xs" id="btnDisconnectGitHub">Disconnect</button>' : ''}
        </div>
        <div class="plugin-form-row">
          <input id="inputGitHubToken" type="password" class="text-input" placeholder="GitHub Personal Access Token (ghp_... or github_pat_...)" value="${escapeHtml(github.token || '')}" autocomplete="off" />
          <button type="button" class="btn btn-primary btn-sm" id="btnConnectGitHub">${github.connected ? 'Update' : 'Connect'}</button>
        </div>
      </div>

      <!-- Custom App / API Connectors (Supabase, Firebase, Slack, Notion, Webhooks, REST APIs) -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">🔌 Custom App / API Connectors (${customConnectors.length})</span>
            <span class="feature-card-desc">Connect any external app or REST API (Supabase, Firebase, Slack/Discord Webhooks, Notion, Stripe, custom backend) so Flux can call it autonomously.</span>
          </div>
        </div>
        <div id="customConnectorsList" class="custom-connectors-list"></div>
        <div class="custom-connector-form">
          <input id="inputConnName" type="text" class="text-input" placeholder="App Name (e.g. Supabase, Slack)" />
          <input id="inputConnUrl" type="url" class="text-input" placeholder="Base URL (e.g. https://xyz.supabase.co/rest/v1)" />
          <div class="plugin-form-row">
            <input id="inputConnAuthHeader" type="text" class="text-input" placeholder="Auth Header (e.g. Authorization or apikey)" value="Authorization" />
            <input id="inputConnAuthValue" type="password" class="text-input" placeholder="Auth Value (e.g. Bearer sk-...)" autocomplete="off" />
            <button type="button" class="btn btn-secondary btn-sm" id="btnAddConnector">+ Add App</button>
          </div>
        </div>
      </div>

      <!-- Built-in Capabilities -->
      <div class="feature-card">
        <div class="feature-card-info">
          <span class="feature-card-title">Google Gemini Interactions API</span>
          <span class="feature-card-desc">${hasConfiguredGeminiKey() ? 'Active — Streaming reasoning & autonomous tools ready.' : 'Add API key in Settings to activate.'}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btnPluginGeminiCfg">Settings</button>
      </div>

      <div class="feature-card">
        <div class="feature-card-info">
          <span class="feature-card-title">Live Google Search Grounding</span>
          <span class="feature-card-desc">Ground coding answers and live docs with Google Search.</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btnPluginToggleSearch">${state.settings.searchGrounding ? 'Enabled ✓' : 'Enable'}</button>
      </div>
    `;

    // Render existing custom connectors
    const connListEl = container.querySelector('#customConnectorsList');
    if (customConnectors.length === 0) {
      connListEl.innerHTML = '<div class="field-help">No custom external apps connected yet.</div>';
    } else {
      for (const conn of customConnectors) {
        const row = document.createElement('div');
        row.className = 'connector-row';
        row.innerHTML = `
          <div class="connector-row-info">
            <strong></strong>
            <code></code>
          </div>
          <button type="button" class="btn btn-ghost btn-xs">Remove</button>
        `;
        row.querySelector('strong').textContent = conn.name;
        row.querySelector('code').textContent = conn.baseUrl;
        row.querySelector('button').addEventListener('click', () => {
          state.integrations.customConnectors = state.integrations.customConnectors.filter((c) => c.id !== conn.id);
          saveIntegrations();
          render();
          showToast(`Removed connector "${conn.name}"`, 'success');
        });
        connListEl.appendChild(row);
      }
    }

    // Connect Vercel
    container.querySelector('#btnConnectVercel').addEventListener('click', async () => {
      const token = container.querySelector('#inputVercelToken').value.trim();
      const teamId = container.querySelector('#inputVercelTeam').value.trim();
      if (!token) {
        showToast('Enter a Vercel Access Token first.', 'error');
        return;
      }
      const btn = container.querySelector('#btnConnectVercel');
      btn.disabled = true;
      btn.textContent = 'Verifying...';
      try {
        const res = await callIntegrationTest('vercel', token);
        if (!res.ok) throw new Error(res.error || 'Verification failed');
        state.integrations.vercel = {
          connected: true,
          token,
          teamId,
          username: res.username || res.email || 'Connected'
        };
        saveIntegrations();
        render();
        showToast(`Vercel connected (${state.integrations.vercel.username})!`, 'success');
      } catch (err) {
        showToast(`Vercel connection failed: ${err.message}`, 'error');
        btn.disabled = false;
        btn.textContent = 'Connect';
      }
    });

    container.querySelector('#btnDisconnectVercel')?.addEventListener('click', () => {
      state.integrations.vercel = { connected: false, token: '', teamId: '', username: '' };
      saveIntegrations();
      render();
      showToast('Disconnected Vercel plugin', 'success');
    });

    // Connect GitHub
    container.querySelector('#btnConnectGitHub').addEventListener('click', async () => {
      const token = container.querySelector('#inputGitHubToken').value.trim();
      if (!token) {
        showToast('Enter a GitHub Personal Access Token first.', 'error');
        return;
      }
      const btn = container.querySelector('#btnConnectGitHub');
      btn.disabled = true;
      btn.textContent = 'Verifying...';
      try {
        const res = await callIntegrationTest('github', token);
        if (!res.ok) throw new Error(res.error || 'Verification failed');
        state.integrations.github = {
          connected: true,
          token,
          username: res.login || 'Connected'
        };
        saveIntegrations();
        render();
        showToast(`GitHub connected (@${state.integrations.github.username})!`, 'success');
      } catch (err) {
        showToast(`GitHub connection failed: ${err.message}`, 'error');
        btn.disabled = false;
        btn.textContent = 'Connect';
      }
    });

    container.querySelector('#btnDisconnectGitHub')?.addEventListener('click', () => {
      state.integrations.github = { connected: false, token: '', username: '' };
      saveIntegrations();
      render();
      showToast('Disconnected GitHub plugin', 'success');
    });

    // Add Custom App Connector
    container.querySelector('#btnAddConnector').addEventListener('click', () => {
      const name = container.querySelector('#inputConnName').value.trim();
      const baseUrl = container.querySelector('#inputConnUrl').value.trim();
      const authHeaderName = container.querySelector('#inputConnAuthHeader').value.trim();
      const authHeaderValue = container.querySelector('#inputConnAuthValue').value.trim();
      if (!name || !baseUrl) {
        showToast('Enter both App Name and Base URL.', 'error');
        return;
      }
      state.integrations.customConnectors.push({
        id: `conn_${Date.now()}`,
        name,
        baseUrl: baseUrl.replace(/\/+$/, ''),
        authHeaderName,
        authHeaderValue
      });
      saveIntegrations();
      render();
      showToast(`Connected "${name}" — Flux can now use it in chat!`, 'success');
    });

    container.querySelector('#btnPluginGeminiCfg').addEventListener('click', () => {
      document.getElementById('pluginsModal').classList.add('hidden');
      onOpenSettings();
    });

    container.querySelector('#btnPluginToggleSearch').addEventListener('click', () => {
      saveSettings({ searchGrounding: !state.settings.searchGrounding });
      render();
    });
  }

  return { render };
}
