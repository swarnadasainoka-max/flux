import {
  addMcpServer,
  addSkill,
  addSshProfile,
  deleteMcpServer,
  deleteSkill,
  deleteSshProfile,
  hasConfiguredGeminiKey,
  saveCustomRules,
  saveIntegrations,
  saveSettings,
  state,
  toggleSkill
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

export function initPluginsHub({ showToast, onOpenSettings, onRunSshCommand }) {
  const container = document.getElementById('pluginsList');

  function render() {
    const { vercel, github, customConnectors } = state.integrations;

    container.innerHTML = `
      <!-- Security & Workspace Sandbox Controls -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">🛡 Security &amp; Workspace Permissions <span class="plugin-pill ${state.settings.restrictedMode ? 'err' : 'ok'}">${state.settings.restrictedMode ? 'Restricted' : 'Active'}</span></span>
            <span class="feature-card-desc">Control Restricted Mode, Terminal Sandbox, and approval gates for sensitive file/command actions.</span>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--text-secondary);">
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="chkSecRestricted" ${state.settings.restrictedMode ? 'checked' : ''} />
            <span>Restricted Mode (Read-Only Files)</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="chkSecSandbox" ${state.settings.terminalSandbox !== false ? 'checked' : ''} />
            <span>Terminal Sandbox</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="chkSecApproval" ${state.settings.sensitiveApproval ? 'checked' : ''} />
            <span>Require Approval for Sensitive Actions</span>
          </label>
        </div>
      </div>

      <!-- Agent Skills -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">⚡ Agent Skills <span class="plugin-pill ok">${(state.skills || []).filter((s) => s.enabled).length} Active</span></span>
            <span class="feature-card-desc">Modular domain expertise (Flutter/Android, React/Next.js, Firebase/Firestore, Auto Debugger) injected into FLUX AI.</span>
          </div>
        </div>
        <div id="skillsListBox" class="custom-connectors-list"></div>
        <div class="plugin-form-row">
          <input id="inputNewSkillName" type="text" class="text-input" placeholder="Skill name (e.g. Cloud Run Deployer)" autocomplete="off" />
          <input id="inputNewSkillInstr" type="text" class="text-input" placeholder="Skill instructions..." autocomplete="off" />
          <button type="button" class="btn btn-secondary btn-sm" id="btnAddSkill">+ Skill</button>
        </div>
      </div>

      <!-- Custom AI Rules -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">📜 Custom Rules</span>
            <span class="feature-card-desc">Project &amp; global instructions the AI agent must always follow (like Antigravity rules).</span>
          </div>
          <button type="button" class="btn btn-primary btn-xs" id="btnSaveRules">Save Rules</button>
        </div>
        <textarea id="textareaCustomRules" class="text-input admin-textarea" rows="3" placeholder="e.g. Always write TypeScript with strict types, include dark theme support, and run automated tests after edits...">${escapeHtml(state.customRules || '')}</textarea>
      </div>

      <!-- MCP Server Integration -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">🧩 MCP Servers &amp; Apps <span class="plugin-pill">${(state.mcpServers || []).length} Configured</span></span>
            <span class="feature-card-desc">Connect Model Context Protocol (MCP) HTTP/SSE servers so Flux can invoke external tools &amp; data sources.</span>
          </div>
        </div>
        <div id="mcpServersListBox" class="custom-connectors-list"></div>
        <div class="plugin-form-row">
          <input id="inputMcpName" type="text" class="text-input" placeholder="Server name (e.g. Supabase MCP)" autocomplete="off" />
          <input id="inputMcpUrl" type="url" class="text-input" placeholder="https://mcp.example.com/rpc" autocomplete="off" />
          <button type="button" class="btn btn-secondary btn-sm" id="btnAddMcp">+ Add MCP</button>
        </div>
      </div>

      <!-- SSH Remote Servers -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">🖥 SSH Remote Servers <span class="plugin-pill">${(state.sshProfiles || []).length} Saved</span></span>
            <span class="feature-card-desc">Save remote Linux/Cloud servers and launch SSH sessions directly in FLUX Terminal.</span>
          </div>
        </div>
        <div id="sshProfilesListBox" class="custom-connectors-list"></div>
        <div class="plugin-form-row">
          <input id="inputSshName" type="text" class="text-input" placeholder="Label (e.g. Prod VPS)" autocomplete="off" />
          <input id="inputSshUser" type="text" class="text-input plugin-team-input" placeholder="user (root)" autocomplete="off" />
          <input id="inputSshHost" type="text" class="text-input" placeholder="host / IP" autocomplete="off" />
          <button type="button" class="btn btn-secondary btn-sm" id="btnAddSsh">+ SSH</button>
        </div>
      </div>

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

      <!-- Connect Any Custom External App / API -->
      <div class="plugin-connect-card">
        <div class="plugin-card-top">
          <div class="feature-card-info">
            <span class="feature-card-title">🔌 Custom External App / API Connectors <span class="plugin-pill">${customConnectors.length} Added</span></span>
            <span class="feature-card-desc">Connect ANY third-party app or REST API (Supabase, Firebase, Stripe, Notion, Slack, OpenAI, custom webhooks).</span>
          </div>
        </div>
        <div id="customConnectorsList" class="custom-connectors-list"></div>
        <div class="custom-connector-form">
          <div class="plugin-form-row">
            <input id="inputConnName" type="text" class="text-input" placeholder="App Name (e.g. Supabase)" autocomplete="off" />
            <input id="inputConnUrl" type="url" class="text-input" placeholder="Base URL (https://api.example.com)" autocomplete="off" />
          </div>
          <div class="plugin-form-row">
            <input id="inputConnAuthHeader" type="text" class="text-input plugin-team-input" placeholder="Header (Authorization)" value="Authorization" autocomplete="off" />
            <input id="inputConnAuthValue" type="password" class="text-input" placeholder="Header value (Bearer sk_...)" autocomplete="off" />
            <button type="button" class="btn btn-secondary btn-sm" id="btnAddConnector">+ Add App</button>
          </div>
        </div>
      </div>

      <!-- Built-in Core Capabilities -->
      <div class="feature-card">
        <div class="feature-card-info">
          <span class="feature-card-title">Google Gemini Interactions API</span>
          <span class="feature-card-desc">${hasConfiguredGeminiKey() ? 'Connected and active for streaming multi-step coding & multi-agent orchestration.' : 'Not connected — add your API key in Settings.'}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btnPluginGeminiCfg">Configure</button>
      </div>
      <div class="feature-card">
        <div class="feature-card-info">
          <span class="feature-card-title">Live Google Search Grounding</span>
          <span class="feature-card-desc">${state.settings.searchGrounding ? 'Enabled — Flux checks real-time web sources.' : 'Disabled — toggle on for live web grounding.'}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btnPluginToggleSearch">${state.settings.searchGrounding ? 'Disable' : 'Enable'}</button>
      </div>
    `;

    // Security checkboxes
    container.querySelector('#chkSecRestricted').addEventListener('change', (e) => {
      saveSettings({ restrictedMode: e.target.checked });
      showToast(e.target.checked ? 'Restricted Mode ON (AI file writes blocked)' : 'Restricted Mode OFF', 'info');
      render();
    });
    container.querySelector('#chkSecSandbox').addEventListener('change', (e) => {
      saveSettings({ terminalSandbox: e.target.checked });
      showToast(e.target.checked ? 'Terminal Sandbox enabled' : 'Terminal Sandbox disabled', 'info');
    });
    container.querySelector('#chkSecApproval').addEventListener('change', (e) => {
      saveSettings({
        sensitiveApproval: e.target.checked,
        execMode: e.target.checked ? 'Request Review' : state.settings.execMode
      });
      showToast(e.target.checked ? 'Approval required for sensitive actions' : 'Sensitive action approval relaxed', 'info');
    });

    // Render Skills
    const skillsBox = container.querySelector('#skillsListBox');
    for (const sk of state.skills || []) {
      const row = document.createElement('div');
      row.className = 'connector-row';
      row.innerHTML = `
        <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;flex:1;min-width:0;">
          <input type="checkbox" ${sk.enabled ? 'checked' : ''} style="margin-top:3px;" />
          <div class="connector-row-info">
            <strong></strong>
            <code></code>
          </div>
        </label>
        <button type="button" class="btn btn-ghost btn-xs danger-text">Remove</button>
      `;
      row.querySelector('strong').textContent = sk.name;
      row.querySelector('code').textContent = sk.instructions;
      row.querySelector('input').addEventListener('change', (e) => {
        toggleSkill(sk.id, e.target.checked);
        render();
      });
      row.querySelector('button').addEventListener('click', () => {
        deleteSkill(sk.id);
        render();
      });
      skillsBox.appendChild(row);
    }

    container.querySelector('#btnAddSkill').addEventListener('click', () => {
      const name = container.querySelector('#inputNewSkillName').value.trim();
      const instr = container.querySelector('#inputNewSkillInstr').value.trim();
      if (!name || !instr) {
        showToast('Enter both Skill Name and Instructions.', 'error');
        return;
      }
      addSkill(name, instr);
      showToast(`Added Agent Skill "${name}"`, 'success');
      render();
    });

    // Save Custom Rules
    container.querySelector('#btnSaveRules').addEventListener('click', () => {
      saveCustomRules(container.querySelector('#textareaCustomRules').value);
      showToast('Saved Custom AI Rules!', 'success');
    });

    // Render MCP Servers
    const mcpBox = container.querySelector('#mcpServersListBox');
    if ((state.mcpServers || []).length === 0) {
      mcpBox.innerHTML = '<div class="overview-empty">No MCP servers configured yet.</div>';
    } else {
      for (const m of state.mcpServers) {
        const row = document.createElement('div');
        row.className = 'connector-row';
        row.innerHTML = `
          <div class="connector-row-info"><strong></strong><code></code></div>
          <button type="button" class="btn btn-ghost btn-xs danger-text">Remove</button>
        `;
        row.querySelector('strong').textContent = m.name;
        row.querySelector('code').textContent = m.url;
        row.querySelector('button').addEventListener('click', () => {
          deleteMcpServer(m.id);
          render();
        });
        mcpBox.appendChild(row);
      }
    }

    container.querySelector('#btnAddMcp').addEventListener('click', () => {
      const name = container.querySelector('#inputMcpName').value.trim();
      const url = container.querySelector('#inputMcpUrl').value.trim();
      if (!name || !url) {
        showToast('Enter both MCP Server name and URL.', 'error');
        return;
      }
      addMcpServer({ name, url });
      showToast(`Added MCP Server "${name}"`, 'success');
      render();
    });

    // Render SSH Profiles
    const sshBox = container.querySelector('#sshProfilesListBox');
    if ((state.sshProfiles || []).length === 0) {
      sshBox.innerHTML = '<div class="overview-empty">No SSH servers saved yet.</div>';
    } else {
      for (const s of state.sshProfiles) {
        const cmd = `ssh ${s.user}@${s.host}${s.port && s.port !== 22 ? ` -p ${s.port}` : ''}`;
        const row = document.createElement('div');
        row.className = 'connector-row';
        row.innerHTML = `
          <div class="connector-row-info"><strong></strong><code></code></div>
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn btn-secondary btn-xs" data-ssh-go>Connect</button>
            <button type="button" class="btn btn-ghost btn-xs danger-text" data-ssh-del>Remove</button>
          </div>
        `;
        row.querySelector('strong').textContent = s.name;
        row.querySelector('code').textContent = cmd;
        row.querySelector('[data-ssh-go]').addEventListener('click', () => {
          document.getElementById('pluginsModal').classList.add('hidden');
          onRunSshCommand?.(cmd);
        });
        row.querySelector('[data-ssh-del]').addEventListener('click', () => {
          deleteSshProfile(s.id);
          render();
        });
        sshBox.appendChild(row);
      }
    }

    container.querySelector('#btnAddSsh').addEventListener('click', () => {
      const name = container.querySelector('#inputSshName').value.trim();
      const user = container.querySelector('#inputSshUser').value.trim() || 'root';
      const host = container.querySelector('#inputSshHost').value.trim();
      if (!host) {
        showToast('Enter an SSH host or IP address.', 'error');
        return;
      }
      addSshProfile({ name: name || host, user, host });
      showToast(`Saved SSH profile "${name || host}"`, 'success');
      render();
    });

    // Render existing custom connectors
    const connListEl = container.querySelector('#customConnectorsList');
    if (customConnectors.length === 0) {
      connListEl.innerHTML = '<div class="overview-empty">No custom external apps connected yet.</div>';
    } else {
      for (const conn of customConnectors) {
        const row = document.createElement('div');
        row.className = 'connector-row';
        row.innerHTML = `
          <div class="connector-row-info">
            <strong></strong>
            <code></code>
          </div>
          <button type="button" class="btn btn-ghost btn-xs danger-text">Remove</button>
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
