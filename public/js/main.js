import { runAgentPrompt, runInteractiveDemo, stopAgentRun } from './agent.js';
import { initChatUI } from './chat-ui.js';
import { initEditor } from './editor.js';
import { bundleWorkspaceHtml, initPreview } from './preview.js';
import {
  createNewProject,
  getActiveProject,
  hasConfiguredGeminiKey,
  on,
  renameActiveProject,
  resetChat,
  saveSettings,
  setActiveProject,
  state
} from './state.js';
import { WORKSPACE_TEMPLATES } from './templates.js';
import { buildZipBlob, slugifyFilename, triggerDownload } from './zip.js';

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function applyTheme(theme) {
  const clean = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', clean);
  document.getElementById('themeIconSun').classList.toggle('hidden', clean === 'dark');
  document.getElementById('themeIconMoon').classList.toggle('hidden', clean === 'light');
}

function updateApiStatusPill() {
  const pill = document.getElementById('btnApiStatus');
  const label = document.getElementById('apiStatusLabel');
  const ready = hasConfiguredGeminiKey();
  pill.classList.toggle('status-ready', ready);
  pill.classList.toggle('status-missing', !ready);
  if (state.settings.apiKey?.trim()) {
    label.textContent = 'Gemini Connected';
  } else if (state.hasServerKey) {
    label.textContent = 'Server Key Active';
  } else {
    label.textContent = 'Add Gemini Key';
  }
}

function renderProjectSelector() {
  const select = document.getElementById('projectSelect');
  select.innerHTML = '';
  for (const proj of state.projects) {
    const opt = document.createElement('option');
    opt.value = proj.id;
    opt.textContent = proj.name;
    opt.selected = proj.id === state.activeProjectId;
    select.appendChild(opt);
  }
}

function initSplitPaneResizers() {
  const grid = document.getElementById('workspaceGrid');
  const agentPane = document.getElementById('agentPane');
  const previewPane = document.getElementById('previewPane');
  const iframe = document.getElementById('previewIframe');

  function attachResizer(resizerEl, side) {
    let startX = 0;
    let startWidth = 0;

    const onMove = (e) => {
      const dx = e.clientX - startX;
      if (side === 'left') {
        const next = Math.max(270, Math.min(540, startWidth + dx));
        grid.style.setProperty('--agent-width', `${next}px`);
      } else {
        const next = Math.max(280, Math.min(window.innerWidth * 0.65, startWidth - dx));
        grid.style.setProperty('--preview-width', `${next}px`);
      }
    };

    const onUp = () => {
      resizerEl.classList.remove('dragging');
      iframe.style.pointerEvents = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    resizerEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      startX = e.clientX;
      startWidth = side === 'left'
        ? agentPane.getBoundingClientRect().width
        : previewPane.getBoundingClientRect().width;
      resizerEl.classList.add('dragging');
      iframe.style.pointerEvents = 'none';
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  attachResizer(document.getElementById('resizerLeft'), 'left');
  attachResizer(document.getElementById('resizerRight'), 'right');
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

async function fetchServerStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) return;
    const data = await res.json();
    state.hasServerKey = Boolean(data.hasServerKey);
    document.getElementById('serverKeyNotice').classList.toggle('hidden', !state.hasServerKey);
    updateApiStatusPill();
  } catch {
    // Running statically without /api/status
  }
}

function bootstrap() {
  applyTheme(state.settings.theme);
  renderProjectSelector();
  updateApiStatusPill();

  const modelSelect = document.getElementById('modelSelect');
  modelSelect.value = state.settings.model;

  const toggleSearch = document.getElementById('toggleSearchGrounding');
  toggleSearch.checked = Boolean(state.settings.searchGrounding);

  let previewCtrl;
  const editorCtrl = initEditor({
    showToast,
    onContentChanged: () => previewCtrl?.scheduleRefresh(260)
  });

  previewCtrl = initPreview({
    onAskFixError: (errorText) => {
      const fixPrompt = `The live preview threw this runtime error:\n\n\`${errorText}\`\n\nPlease inspect the workspace files and fix it.`;
      runAgentPrompt(fixPrompt, {
        onWorkspaceUpdated: () => {
          editorCtrl.renderAll();
          previewCtrl.scheduleRefresh(120);
        }
      });
    }
  });

  const openSettingsModal = () => {
    document.getElementById('inputApiKey').value = state.settings.apiKey || '';
    document.getElementById('settingsModelSelect').value = state.settings.model;
    document.getElementById('settingsApiVersion').value = state.settings.apiVersion || 'v1';
    document.getElementById('settingsThinking').checked = Boolean(state.settings.thinkingSummaries);
    document.getElementById('testConnectionResult').classList.add('hidden');
    openModal('settingsModal');
  };

  const chatCtrl = initChatUI({
    onSubmitPrompt: (prompt) =>
      runAgentPrompt(prompt, {
        onWorkspaceUpdated: () => {
          editorCtrl.renderAll();
          previewCtrl.scheduleRefresh(120);
        }
      }),
    onOpenSettings: openSettingsModal,
    onRunDemo: () =>
      runInteractiveDemo({
        onWorkspaceUpdated: () => {
          editorCtrl.renderAll();
          previewCtrl.scheduleRefresh(120);
        }
      })
  });

  // Reactive subscriptions
  on('files:change', ({ source }) => {
    if (source !== 'editor') {
      editorCtrl.renderAll();
    } else {
      editorCtrl.renderFileTree();
    }
  });
  on('file:select', () => editorCtrl.renderAll());
  on('chat:change', () => chatCtrl.renderMessages());
  on('agent:status', () => chatCtrl.updateComposerState());
  on('agent:missing-key', () => {
    showToast('Add your Gemini API key in Settings to run live prompts.', 'error');
    openSettingsModal();
  });
  on('projects:list', renderProjectSelector);
  on('project:change', () => {
    renderProjectSelector();
    editorCtrl.renderAll();
    chatCtrl.renderMessages();
    previewCtrl.refreshNow();
  });
  on('settings:change', () => {
    applyTheme(state.settings.theme);
    modelSelect.value = state.settings.model;
    updateApiStatusPill();
    chatCtrl.renderMessages();
  });

  // Topbar & Agent Controls
  document.getElementById('projectSelect').addEventListener('change', (e) => {
    setActiveProject(e.target.value);
  });

  document.getElementById('btnRenameProject').addEventListener('click', () => {
    const proj = getActiveProject();
    const next = prompt('Rename workspace project:', proj.name);
    if (next && next.trim()) {
      renameActiveProject(next);
      showToast(`Renamed project to "${next.trim()}"`, 'success');
    }
  });

  modelSelect.addEventListener('change', (e) => {
    saveSettings({ model: e.target.value });
  });

  toggleSearch.addEventListener('change', (e) => {
    saveSettings({ searchGrounding: e.target.checked });
  });

  document.getElementById('btnNewChat').addEventListener('click', () => {
    if (state.isGenerating) stopAgentRun();
    resetChat();
    showToast('Started fresh agent conversation', 'success');
  });

  document.getElementById('btnStopAgent').addEventListener('click', stopAgentRun);

  // Layout Mode Switcher
  const workspaceGrid = document.getElementById('workspaceGrid');
  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-layout');
      workspaceGrid.className = `workspace-main layout-${mode}`;
      document.querySelectorAll('[data-layout]').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
    });
  });

  // Theme Toggle
  document.getElementById('btnThemeToggle').addEventListener('click', () => {
    saveSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' });
  });

  // Export Menu
  const exportMenu = document.getElementById('exportDropdown');
  const btnExportMenu = document.getElementById('btnExportMenu');
  btnExportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = exportMenu.classList.toggle('hidden');
    btnExportMenu.setAttribute('aria-expanded', String(!isHidden));
  });
  document.addEventListener('click', () => exportMenu.classList.add('hidden'));

  document.getElementById('btnExportZip').addEventListener('click', () => {
    const proj = getActiveProject();
    const blob = buildZipBlob(proj.files);
    triggerDownload(blob, `${slugifyFilename(proj.name)}.zip`);
    showToast('Downloaded project .zip archive', 'success');
  });

  document.getElementById('btnExportHtml').addEventListener('click', () => {
    const proj = getActiveProject();
    const html = bundleWorkspaceHtml(proj.files, { includeBridge: false });
    const blob = new Blob([html], { type: 'text/html; charset=utf-8' });
    triggerDownload(blob, `${slugifyFilename(proj.name)}.html`);
    showToast('Exported standalone .html bundle', 'success');
  });

  document.getElementById('btnExportJson').addEventListener('click', () => {
    const proj = getActiveProject();
    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `${slugifyFilename(proj.name)}-backup.json`);
    showToast('Exported workspace JSON backup', 'success');
  });

  // Settings Modal Wiring
  document.getElementById('btnOpenSettings').addEventListener('click', openSettingsModal);
  document.getElementById('btnApiStatus').addEventListener('click', openSettingsModal);

  const inputApiKey = document.getElementById('inputApiKey');
  const btnToggleKeyVis = document.getElementById('btnToggleKeyVis');
  btnToggleKeyVis.addEventListener('click', () => {
    const show = inputApiKey.type === 'password';
    inputApiKey.type = show ? 'text' : 'password';
    btnToggleKeyVis.textContent = show ? 'Hide' : 'Show';
  });

  document.getElementById('btnClearApiKey').addEventListener('click', () => {
    inputApiKey.value = '';
    saveSettings({ apiKey: '' });
    showToast('Removed local Gemini API key', 'success');
  });

  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    saveSettings({
      apiKey: inputApiKey.value.trim(),
      model: document.getElementById('settingsModelSelect').value,
      apiVersion: document.getElementById('settingsApiVersion').value,
      thinkingSummaries: document.getElementById('settingsThinking').checked
    });
    closeModal('settingsModal');
    showToast('Settings saved', 'success');
  });

  document.getElementById('btnTestKey').addEventListener('click', async () => {
    const resultEl = document.getElementById('testConnectionResult');
    resultEl.className = 'connection-result';
    resultEl.textContent = 'Testing connection to Gemini Interactions API...';
    resultEl.classList.remove('hidden');

    const headers = { 'Content-Type': 'application/json' };
    const candidateKey = inputApiKey.value.trim();
    if (candidateKey) headers['X-Gemini-Api-Key'] = candidateKey;

    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: document.getElementById('settingsModelSelect').value,
          apiVersion: document.getElementById('settingsApiVersion').value,
          input: 'Reply with OK.',
          stream: false,
          store: false
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || err?.error || `HTTP ${res.status}`);
      }
      resultEl.className = 'connection-result ok';
      resultEl.textContent = 'Connected successfully to Gemini Interactions API!';
    } catch (err) {
      resultEl.className = 'connection-result err';
      resultEl.textContent = `Connection failed: ${err.message}`;
    }
  });

  // New Project Template Modal
  let selectedTemplateId = WORKSPACE_TEMPLATES[0].id;
  const templateGrid = document.getElementById('templateGrid');
  const inputNewProjectName = document.getElementById('inputNewProjectName');

  function renderTemplates() {
    templateGrid.innerHTML = '';
    for (const tpl of WORKSPACE_TEMPLATES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `template-card${tpl.id === selectedTemplateId ? ' selected' : ''}`;
      card.innerHTML = `
        <span class="template-card-title"></span>
        <span class="template-card-desc"></span>
        <span class="template-card-files"></span>
      `;
      card.querySelector('.template-card-title').textContent = tpl.name;
      card.querySelector('.template-card-desc').textContent = tpl.description;
      card.querySelector('.template-card-files').textContent = Object.keys(tpl.files).join(' · ');
      card.addEventListener('click', () => {
        selectedTemplateId = tpl.id;
        renderTemplates();
      });
      templateGrid.appendChild(card);
    }
  }

  document.getElementById('btnNewProject').addEventListener('click', () => {
    inputNewProjectName.value = '';
    renderTemplates();
    openModal('newProjectModal');
    setTimeout(() => inputNewProjectName.focus(), 40);
  });

  document.getElementById('btnConfirmNewProject').addEventListener('click', () => {
    const proj = createNewProject(selectedTemplateId, inputNewProjectName.value);
    closeModal('newProjectModal');
    showToast(`Created workspace "${proj.name}"`, 'success');
  });

  // Close Modals on backdrop or close button
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      previewCtrl.refreshNow();
      showToast('Workspace saved & preview refreshed', 'success');
    }
    if (e.key === 'Escape') {
      closeModal('settingsModal');
      closeModal('newProjectModal');
      exportMenu.classList.add('hidden');
    }
  });

  initSplitPaneResizers();
  fetchServerStatus().then(() => chatCtrl.renderMessages());
}

bootstrap();
