import { initAdminPanel } from './admin.js';
import { resolveToolApproval, runAgentPrompt, runInteractiveDemo, stopAgentRun } from './agent.js';
import { initAntigravityStudio } from './antigravity-studio.js';
import { initGoogleAuth } from './auth.js';
import { initBuiltInBrowser } from './browser-ui.js';
import { initChatUI } from './chat-ui.js';
import { initEditor } from './editor.js';
import { getConnectedFolderInfo, pickLocalFolder } from './fs-bridge.js';
import {
  captureAutoPairFromUrl,
  downloadUnixLauncher,
  downloadWindowsLauncher,
  pcBridgeState,
  pcBuildExe,
  pcExec,
  pcToggleStartup,
  pingPcBridge,
  savePcConfig
} from './pc-bridge.js';
import { initPluginsHub } from './plugins-ui.js';
import { bundleWorkspaceHtml, initPreview } from './preview.js';
import {
  addCustomAutomation,
  bindLocalFolderToActiveProject,
  clearActiveWorkspaceFiles,
  createNewProject,
  deleteConversation,
  deleteProject,
  emit,
  formatRelativeTime,
  getActiveConversation,
  getActiveProject,
  hasConfiguredGeminiKey,
  navigateBack,
  navigateForward,
  on,
  renameActiveProject,
  saveSettings,
  selectConversation,
  setActiveFile,
  setActiveProject,
  startNewConversation,
  state,
  upsertFile
} from './state.js';
import { WORKSPACE_TEMPLATES } from './templates.js';
import { buildZipBlob, slugifyFilename, triggerDownload } from './zip.js';

const MODEL_LABELS = {
  'gemini-helium': 'Gemini Helium',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite',
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'gemma-4-31b-it': 'Gemma 4 31B'
};

const EFFORT_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low'
};

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function applyTheme(theme) {
  const clean = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', clean);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function closeAllPopovers(exceptId = null) {
  document.querySelectorAll('.popover-menu').forEach((menu) => {
    if (menu.id !== exceptId) menu.classList.add('hidden');
  });
}

function updateApiIndicator() {
  const btn = document.getElementById('btnApiStatus');
  const label = document.getElementById('apiStatusLabel');
  const ready = hasConfiguredGeminiKey();
  btn.classList.toggle('ready', ready);
  if (state.settings.apiKey?.trim()) {
    label.textContent = 'Flux · Custom Key';
  } else if (state.hasServerKey) {
    label.textContent = 'Flux · Ready';
  } else {
    label.textContent = 'Connect Key';
  }
}

function updateNavButtons() {
  document.getElementById('btnNavBack').disabled = state.navIndex <= 0;
  document.getElementById('btnNavForward').disabled = state.navIndex >= state.navHistory.length - 1;
}

function updateComposerMeta() {
  const proj = getActiveProject();
  const folderInfo = getConnectedFolderInfo();
  const folderBtn = document.getElementById('btnPickLocalFolder');
  const folderLabel = document.getElementById('localFolderLabel');
  if (folderBtn && folderLabel) {
    const isLiveLinked = folderInfo.connected;
    folderBtn.classList.toggle('connected', isLiveLinked);
    folderLabel.textContent = isLiveLinked
      ? `${folderInfo.name} (Synced)`
      : proj?.localFolderName
        ? `Re-link ${proj.localFolderName}`
        : 'Select Folder';
  }
  document.getElementById('envModeLabel').textContent = state.settings.envMode || 'Remote';
  document.getElementById('composerProjectLabel').textContent = proj ? proj.name : 'No Project';
  document.getElementById('composerBranchLabel').textContent = proj?.branch || 'main';
  document.getElementById('modelPickerName').textContent =
    MODEL_LABELS[state.settings.model] || state.settings.model;
  document.getElementById('modelPickerEffort').textContent =
    EFFORT_LABELS[state.settings.thinkingEffort] || 'High';
  document.getElementById('execModeLabel').textContent = state.settings.execMode || 'Turbo';

  document.querySelectorAll('[data-model]').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-model') === state.settings.model);
  });
  document.querySelectorAll('[data-effort]').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-effort') === state.settings.thinkingEffort);
  });
  document.querySelectorAll('[data-exec]').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-exec') === state.settings.execMode);
  });
  document.getElementById('toggleSearchGrounding').checked = Boolean(state.settings.searchGrounding);
}

function renderProjectsSidebar() {
  const tree = document.getElementById('projectsTree');
  tree.innerHTML = '';

  if (state.projects.length === 0) {
    const emptyBtn = document.createElement('button');
    emptyBtn.type = 'button';
    emptyBtn.className = 'nav-row';
    emptyBtn.style.color = 'var(--text-muted)';
    emptyBtn.style.fontSize = '12px';
    emptyBtn.innerHTML = '<span>+ Create your first project</span>';
    emptyBtn.addEventListener('click', () => document.getElementById('btnNewProject').click());
    tree.appendChild(emptyBtn);
    return;
  }

  for (const proj of state.projects) {
    const group = document.createElement('div');
    group.className = 'project-group';

    const row = document.createElement('div');
    row.className = `project-row${proj.id === state.activeProjectId ? ' active' : ''}`;
    const iconSvg =
      proj.icon === 'cloud'
        ? '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12h7.2a2.6 2.6 0 0 0 .4-5.17A3.8 3.8 0 0 0 4.8 5.6 2.8 2.8 0 0 0 4.5 12Z"/></svg>'
        : '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 4.5A1.3 1.3 0 0 1 3.5 3.2h2.8l1.3 1.5h4.9a1.3 1.3 0 0 1 1.3 1.3v5.5a1.3 1.3 0 0 1-1.3 1.3h-9a1.3 1.3 0 0 1-1.3-1.3V4.5Z"/></svg>';

    row.innerHTML = `
      <div class="project-row-left">
        ${iconSvg}
        <span class="project-row-name"></span>
      </div>
      <div style="display:flex;align-items:center;gap:2px;">
        <button type="button" class="project-row-add" data-add-conv title="New conversation">+</button>
        <button type="button" class="project-row-add" data-del-proj title="Delete project">×</button>
      </div>
    `;
    row.querySelector('.project-row-name').textContent = proj.name;
    row.addEventListener('click', () => setActiveProject(proj.id));
    row.querySelector('[data-add-conv]').addEventListener('click', (e) => {
      e.stopPropagation();
      startNewConversation(proj.id);
    });
    row.querySelector('[data-del-proj]').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteProject(proj.id);
    });
    group.appendChild(row);

    const convList = document.createElement('div');
    convList.className = 'conv-list';

    const visibleConvs = proj.conversations.filter(
      (c) => c.messages.length > 0 || (proj.id === state.activeProjectId && c.id === state.activeConversationId)
    );

    for (const conv of visibleConvs) {
      const cRow = document.createElement('div');
      const isActive = proj.id === state.activeProjectId && conv.id === state.activeConversationId;
      cRow.className = `conv-row${isActive ? ' active' : ''}`;

      const isStreamingHere = isActive && state.isGenerating;
      const metaHtml = isStreamingHere
        ? '<span class="conv-status-dot running"></span>'
        : `<span class="conv-time">${formatRelativeTime(conv.updatedAt)}</span><button type="button" class="conv-del-btn" title="Delete conversation">×</button>`;

      cRow.innerHTML = `<span class="conv-title"></span><span class="conv-meta">${metaHtml}</span>`;
      cRow.querySelector('.conv-title').textContent = conv.title || 'New Conversation';

      cRow.addEventListener('click', () => selectConversation(proj.id, conv.id));
      const delBtn = cRow.querySelector('.conv-del-btn');
      if (delBtn) {
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteConversation(proj.id, conv.id);
        });
      }
      convList.appendChild(cRow);
    }

    if (visibleConvs.length > 0) {
      group.appendChild(convList);
    }
    tree.appendChild(group);
  }
}

function initDrawerControls() {
  const drawer = document.getElementById('workspaceDrawer');
  const resizer = document.getElementById('drawerResizer');
  const drawerBody = document.getElementById('drawerBody');
  const toggleBtn = document.getElementById('btnToggleWorkspace');
  const updateDot = document.getElementById('workspaceUpdateDot');
  const stageFrame = document.getElementById('mainStageFrame');
  const iframe = document.getElementById('previewIframe');

  function setDrawerOpen(open) {
    state.drawerOpen = Boolean(open);
    drawer.classList.toggle('hidden', !state.drawerOpen);
    resizer.classList.toggle('hidden', !state.drawerOpen);
    toggleBtn.classList.toggle('active', state.drawerOpen);
    if (state.drawerOpen) updateDot.classList.add('hidden');
    emit('drawer:change', state.drawerOpen);
  }

  function setDrawerTab(tab) {
    state.drawerTab = tab;
    drawerBody.className = `drawer-body mode-${tab}`;
    document.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-drawer-tab') === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    const showPreviewTools = tab === 'preview' || tab === 'split';
    document.getElementById('viewportControls').classList.toggle('hidden', !showPreviewTools);
  }

  function openWorkspaceTab(tab = 'preview') {
    setDrawerTab(tab);
    setDrawerOpen(true);
  }

  toggleBtn.addEventListener('click', () => setDrawerOpen(!state.drawerOpen));
  document.getElementById('btnCloseDrawer').addEventListener('click', () => setDrawerOpen(false));
  document.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setDrawerTab(btn.getAttribute('data-drawer-tab')));
  });

  // Drag resizer for Right Workspace Drawer
  let startX = 0;
  let startWidth = 0;
  const onMove = (e) => {
    const dx = startX - e.clientX;
    const maxW = stageFrame.getBoundingClientRect().width * 0.74;
    const next = Math.max(320, Math.min(maxW, startWidth + dx));
    stageFrame.style.setProperty('--drawer-width', `${next}px`);
  };
  const onUp = () => {
    resizer.classList.remove('dragging');
    iframe.style.pointerEvents = '';
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  resizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    startX = e.clientX;
    startWidth = drawer.getBoundingClientRect().width;
    resizer.classList.add('dragging');
    iframe.style.pointerEvents = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  return {
    setDrawerOpen,
    setDrawerTab,
    openWorkspaceTab,
    markWorkspaceUpdated: () => {
      if (!state.drawerOpen) updateDot.classList.remove('hidden');
    }
  };
}

async function fetchServerStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) return;
    const data = await res.json();
    state.hasServerKey = Boolean(data.hasServerKey);
    document.getElementById('serverKeyNotice').classList.toggle('hidden', !state.hasServerKey);
    updateApiIndicator();
  } catch {
    // Offline/static mode
  }
}

function bootstrap() {
  applyTheme(state.settings.theme);
  updateApiIndicator();
  updateNavButtons();
  updateComposerMeta();
  renderProjectsSidebar();

  const drawerCtrl = initDrawerControls();

  let previewCtrl;
  const editorCtrl = initEditor({
    showToast,
    onContentChanged: () => previewCtrl?.scheduleRefresh(260)
  });

  const runPromptFlow = (text) =>
    runAgentPrompt(text, {
      onWorkspaceUpdated: () => {
        editorCtrl.renderAll();
        previewCtrl.scheduleRefresh(120);
        drawerCtrl.markWorkspaceUpdated();
      },
      onAutoOpenPreview: () => drawerCtrl.openWorkspaceTab('preview')
    });

  previewCtrl = initPreview({
    onAskFixError: (errorText) => {
      runPromptFlow(`The live preview threw a runtime error:\n\n\`${errorText}\`\n\nPlease inspect the workspace files and fix it.`);
    }
  });

  const openSettingsModal = () => {
    document.getElementById('inputDisplayName').value = state.settings.displayName || '';
    document.getElementById('inputApiKey').value = state.settings.apiKey || '';
    document.getElementById('settingsModelSelect').value = state.settings.model;
    document.getElementById('settingsApiVersion').value = state.settings.apiVersion || 'v1';
    document.getElementById('settingsThinking').checked = Boolean(state.settings.thinkingSummaries);
    document.getElementById('testConnectionResult').classList.add('hidden');
    openModal('settingsModal');
  };

  const adminCtrl = initAdminPanel({ showToast });
  initGoogleAuth({ showToast, openModal, closeModal });

  const EXT_TO_LANG = {
    py: 'python',
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    c: 'c',
    java: 'java',
    go: 'go',
    rs: 'rust',
    js: 'javascript',
    mjs: 'javascript',
    ts: 'typescript',
    php: 'php',
    rb: 'ruby',
    cs: 'csharp',
    sh: 'bash'
  };

  document.getElementById('btnRunCode')?.addEventListener('click', async () => {
    const proj = getActiveProject();
    const activePath = proj?.activeFile || '';
    const code = activePath && proj?.files ? proj.files[activePath] : '';
    if (!activePath || !code) {
      showToast('Open a Python, C++, JS, Go, Rust, or Java file in the editor first.', 'error');
      return;
    }
    const ext = activePath.split('.').pop().toLowerCase();
    if (ext === 'html' || ext === 'htm') {
      drawerCtrl.openWorkspaceTab('preview');
      previewCtrl.refreshNow();
      return;
    }
    const language = EXT_TO_LANG[ext];
    if (!language) {
      showToast(`Cannot directly execute .${ext} files here. Open Terminal or connect FluxAI.exe.`, 'info');
      return;
    }

    drawerCtrl.openWorkspaceTab('terminal');
    showToast(`Running ${activePath} (${language})...`, 'info');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (state.settings.apiKey?.trim()) headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
      const res = await fetch('/api/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({ language, code })
      });
      const data = await res.json();
      pcBridgeState.terminalHistory.push({
        time: Date.now(),
        command: `run ${activePath} (${data.engine || language})`,
        cwd: proj.name,
        stdout: data.stdout || (data.ok ? '(completed with no output)' : ''),
        stderr: data.stderr || (data.ok ? '' : data.error || 'Execution failed'),
        exitCode: data.exitCode ?? (data.ok ? 0 : 1)
      });
      emit('pc:terminal', pcBridgeState.terminalHistory);
    } catch (err) {
      showToast(`Execution error: ${err?.message || 'Network error'}`, 'error');
    }
  });

  // Built-in Multi-Tab Browser (Antigravity-style)
  initBuiltInBrowser({
    openWorkspaceTab: (tab) => drawerCtrl.openWorkspaceTab(tab),
    showToast
  });

  // Antigravity Studio (Multi-Agent Manager, Artifacts & Auto QA, Git Worktrees, Interactive Notebooks)
  const studioCtrl = initAntigravityStudio({
    showToast,
    openModal,
    closeModal,
    onSendToChat: (msg) => runPromptFlow(msg)
  });

  // One-Click Build .exe / Windows Desktop Package button in Code Editor
  document.getElementById('btnBuildExe')?.addEventListener('click', async () => {
    const proj = getActiveProject();
    const activePath = proj?.activeFile || '';
    const code = activePath && proj?.files ? proj.files[activePath] : '';
    if (!activePath || !code) {
      showToast('Open a Python, C++, C, Go, Rust, C#, or HTML file first.', 'error');
      return;
    }
    const baseName = slugifyFilename(activePath.replace(/\.[^.]+$/, ''), 'flux-app');
    const outExe = `${baseName}.exe`;
    drawerCtrl.openWorkspaceTab('terminal');

    if (pcBridgeState.connected) {
      showToast(`Compiling native ${outExe} on your PC...`, 'info');
      const res = await pcBuildExe({ filename: activePath, content: code, outputName: outExe });
      if (res?.ok) {
        showToast(`Built ${res.exePath || outExe}!`, 'success');
      } else {
        showToast(res?.error || `Build failed — check Terminal output.`, 'error');
      }
      return;
    }

    // Web Mode: Verify in Cloud Compiler + generate downloadable Windows Desktop App / Native Build Kit!
    const ext = (activePath.split('.').pop() || '').toLowerCase();
    showToast(`Building Windows package for ${activePath}...`, 'info');
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (state.settings.apiKey?.trim()) headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
      const res = await fetch('/api/terminal', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          command: `build-exe ${activePath} -o ${outExe}`,
          files: proj.files || {},
          projectName: proj.name || 'workspace'
        })
      });
      const data = await res.json();
      pcBridgeState.terminalHistory.push({
        time: Date.now(),
        command: `build-exe ${activePath} -o ${outExe}`,
        cwd: `/flux/${proj.name}`,
        stdout: data.stdout || '',
        stderr: data.stderr || '',
        exitCode: data.exitCode ?? (data.ok ? 0 : 1)
      });
      emit('pc:terminal', pcBridgeState.terminalHistory);

      if (ext === 'html' || ext === 'htm') {
        const bundled = bundleWorkspaceHtml(proj.files || {});
        const hta = `<!DOCTYPE html>
<html>
<head>
<meta http-equiv="x-ua-compatible" content="ie=edge" />
<HTA:APPLICATION APPLICATIONNAME="${baseName}" BORDER="thick" CAPTION="yes" MAXIMIZEBUTTON="yes" MINIMIZEBUTTON="yes" SYSMENU="yes" />
</head>
<body style="margin:0;padding:0;">${bundled}</body>
</html>`;
        triggerDownload(new Blob([hta], { type: 'application/hta; charset=utf-8' }), `${baseName}.hta`);
        showToast(`Downloaded ${baseName}.hta (double-click on Windows to run as standalone app!) — or use FluxAI.exe for native .exe!`, 'success');
      } else {
        const buildCmd =
          ext === 'go' ? `go build -o "${outExe}" "${activePath}"`
            : ext === 'cpp' || ext === 'cc' ? `g++ -std=c++20 -O2 "${activePath}" -o "${outExe}"`
              : ext === 'c' ? `gcc -O2 "${activePath}" -o "${outExe}"`
                : ext === 'rs' ? `rustc -O "${activePath}" -o "${outExe}"`
                  : ext === 'cs' ? `"C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe" /optimize+ /out:"${outExe}" "${activePath}"`
                    : `pyinstaller --onefile --name "${baseName}" "${activePath}"`;
        const bat = `@echo off\r\ntitle FLUX AI Build - ${outExe}\r\necho Building ${outExe}...\r\n${buildCmd}\r\nif %errorlevel%==0 (\r\n  echo.\r\n  echo SUCCESS! Built ${outExe}\r\n) else (\r\n  echo Build failed. Make sure the compiler is installed or open FluxAI.exe Desktop App.\r\n)\r\npause\r\n`;
        const zipFiles = { ...(proj.files || {}), 'build-exe.bat': bat };
        triggerDownload(buildZipBlob(zipFiles), `${baseName}-windows-build.zip`);
        showToast(`Downloaded ${baseName}-windows-build.zip (extract & double-click build-exe.bat, or open FluxAI.exe for 1-click native .exe!).`, 'success');
      }
    } catch (err) {
      showToast(`Build failed: ${err?.message || 'Network error'}`, 'error');
    }
  });

  const exportZipNow = () => {
    const proj = getActiveProject();
    if (!proj || Object.keys(proj.files || {}).length === 0) {
      showToast('No files in workspace to export yet.', 'error');
      return;
    }
    triggerDownload(buildZipBlob(proj.files), `${slugifyFilename(proj.name, 'flux-project')}.zip`);
    showToast('Downloaded project .zip archive', 'success');
  };

  const handlePickLocalFolder = async () => {
    try {
      const picked = await pickLocalFolder();
      if (!picked) return;
      bindLocalFolderToActiveProject(picked.name, picked.files);
      updateComposerMeta();
      const count = Object.keys(picked.files).length;
      if (picked.mode === 'import') {
        showToast(
          `Loaded folder "${picked.name}" (${count} ${count === 1 ? 'file' : 'files'}). Connect FluxPCBridge.exe for automatic live saving back to disk!`,
          'success'
        );
      } else {
        showToast(
          `Connected folder "${picked.name}" (${count} ${count === 1 ? 'file' : 'files'}). Flux will now write directly to this folder!`,
          'success'
        );
      }
    } catch (err) {
      showToast(`Could not open folder: ${err?.message || 'Permission denied'}`, 'error');
    }
  };

  const prefillPrompt = (prefix) => {
    const input = document.getElementById('chatInput');
    if (input) {
      input.value = prefix;
      input.focus();
      input.setSelectionRange(prefix.length, prefix.length);
    }
  };

  const chatCtrl = initChatUI({
    showToast,
    onSubmitPrompt: runPromptFlow,
    onOpenWorkspaceTab: (tab) => drawerCtrl.openWorkspaceTab(tab),
    onSlashCommand: (cmd) => {
      if (cmd === '/image') { prefillPrompt('Generate an image of '); return true; }
      if (cmd === '/logo') { prefillPrompt('Design a professional brand logo for '); return true; }
      if (cmd === '/video') { prefillPrompt('Generate a cinematic video of '); return true; }
      if (cmd === '/voice') { prefillPrompt('Generate a voiceover audio saying: '); return true; }
      if (cmd === '/music') { prefillPrompt('Compose a music track in style: '); return true; }
      if (cmd === '/pc') { openPcBridgeModal(); return true; }
      if (cmd === '/agents') { studioCtrl.openAgentsModal(); return true; }
      if (cmd === '/artifacts') { studioCtrl.openArtifactsModal(); return true; }
      if (cmd === '/git') { studioCtrl.openGitModal(); return true; }
      if (cmd === '/notebook') { studioCtrl.openNotebookModal(); return true; }
      if (cmd === '/test') {
        studioCtrl.openArtifactsModal();
        document.getElementById('btnRunAutoTests')?.click();
        return true;
      }
      if (cmd === '/browser') { drawerCtrl.openWorkspaceTab('browser'); return true; }
      if (cmd === '/terminal') { drawerCtrl.openWorkspaceTab('terminal'); return true; }
      if (cmd === '/folder') { handlePickLocalFolder(); return true; }
      if (cmd === '/preview') { drawerCtrl.openWorkspaceTab('preview'); return true; }
      if (cmd === '/code') { drawerCtrl.openWorkspaceTab('code'); return true; }
      if (cmd === '/split') { drawerCtrl.openWorkspaceTab('split'); return true; }
      if (cmd === '/admin') { adminCtrl.openAdminModal(); return true; }
      if (cmd === '/new') { startNewConversation(); drawerCtrl.setDrawerOpen(false); chatCtrl.focusInput(); return true; }
      if (cmd === '/export') { exportZipNow(); return true; }
      if (cmd === '/settings') { openSettingsModal(); return true; }
      if (cmd === '/demo') {
        runInteractiveDemo({
          onWorkspaceUpdated: () => {
            editorCtrl.renderAll();
            previewCtrl.scheduleRefresh(120);
          },
          onAutoOpenPreview: () => drawerCtrl.openWorkspaceTab('preview')
        });
        return true;
      }
      return false;
    }
  });

  // Reactive subscriptions
  on('files:change', ({ source }) => {
    if (source !== 'editor') editorCtrl.renderAll();
    else editorCtrl.renderFileTree();
  });
  on('file:select', () => editorCtrl.renderAll());
  on('chat:change', () => chatCtrl.renderMessages());
  on('chat:timer', ({ id, elapsedSec }) => {
    const el = document.querySelector(`[data-timer-msg="${id}"] span:first-child`);
    if (el) el.textContent = `Thinking ${elapsedSec}s`;
  });
  on('attachments:change', () => chatCtrl.renderAttachedChips());
  on('agent:status', () => {
    chatCtrl.updateComposerState();
    renderProjectsSidebar();
  });
  on('agent:missing-key', () => {
    showToast('Connect your Gemini API key in Settings to start chatting.', 'error');
    openSettingsModal();
  });
  on('nav:change', updateNavButtons);
  on('projects:list', () => {
    renderProjectsSidebar();
    updateComposerMeta();
  });
  on('project:change', () => {
    editorCtrl.renderAll();
    previewCtrl.refreshNow();
    updateComposerMeta();
  });
  on('conversation:change', () => {
    chatCtrl.renderMessages();
    renderProjectsSidebar();
    updateComposerMeta();
  });
  on('settings:change', () => {
    applyTheme(state.settings.theme);
    updateApiIndicator();
    updateComposerMeta();
    chatCtrl.updateWelcomeHeadline();
  });

  // Top Chrome & Sidebar Controls
  const leftSidebar = document.getElementById('leftSidebar');
  const btnToggleSidebar = document.getElementById('btnToggleSidebar');
  btnToggleSidebar.addEventListener('click', () => {
    const collapsed = leftSidebar.classList.toggle('collapsed');
    btnToggleSidebar.classList.toggle('active', !collapsed);
  });

  document.getElementById('btnBrandMenu').addEventListener('click', () => {
    startNewConversation();
    drawerCtrl.setDrawerOpen(false);
    chatCtrl.focusInput();
  });

  document.getElementById('btnNavBack').addEventListener('click', navigateBack);
  document.getElementById('btnNavForward').addEventListener('click', navigateForward);

  document.getElementById('btnNewConversation').addEventListener('click', () => {
    if (state.isGenerating) stopAgentRun();
    startNewConversation();
    drawerCtrl.setDrawerOpen(false);
    chatCtrl.focusInput();
  });

  document.getElementById('btnStopAgent').addEventListener('click', stopAgentRun);

  // Composer Context Bar Popovers
  const togglePopover = (menuId, e) => {
    e?.stopPropagation();
    const menu = document.getElementById(menuId);
    const willOpen = menu.classList.contains('hidden');
    closeAllPopovers();
    if (willOpen) menu.classList.remove('hidden');
  };

  document.getElementById('btnEnvPicker').addEventListener('click', (e) => togglePopover('envDropdown', e));
  document.querySelectorAll('[data-env-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveSettings({ envMode: btn.getAttribute('data-env-mode') });
      closeAllPopovers();
    });
  });

  document.getElementById('btnComposerProject').addEventListener('click', (e) => {
    const dd = document.getElementById('composerProjectDropdown');
    dd.innerHTML = '<div class="popover-heading">Switch Project</div>';
    for (const p of state.projects) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `popover-item${p.id === state.activeProjectId ? ' active' : ''}`;
      btn.innerHTML = `<span></span><small>${Object.keys(p.files).length} files</small>`;
      btn.querySelector('span').textContent = p.name;
      btn.addEventListener('click', () => {
        setActiveProject(p.id);
        closeAllPopovers();
      });
      dd.appendChild(btn);
    }
    const sep = document.createElement('div');
    sep.className = 'popover-sep';
    dd.appendChild(sep);
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'popover-item';
    addBtn.textContent = '+ New Project...';
    addBtn.addEventListener('click', () => {
      closeAllPopovers();
      document.getElementById('btnNewProject').click();
    });
    dd.appendChild(addBtn);
    togglePopover('composerProjectDropdown', e);
  });

  document.getElementById('btnPickLocalFolder').addEventListener('click', handlePickLocalFolder);
  document.getElementById('btnComposerBranch').addEventListener('click', () => {
    studioCtrl.openGitModal();
  });

  // Model & Thinking Effort Dropdown
  document.getElementById('btnModelPicker').addEventListener('click', (e) => togglePopover('modelDropdown', e));
  document.querySelectorAll('[data-model]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveSettings({ model: btn.getAttribute('data-model') });
      closeAllPopovers();
    });
  });
  document.querySelectorAll('[data-effort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveSettings({ thinkingEffort: btn.getAttribute('data-effort') });
      closeAllPopovers();
    });
  });

  // Execution Mode (Turbo / Balanced / Plan) & Web Search
  document.getElementById('btnExecutionMode').addEventListener('click', (e) => togglePopover('execModeDropdown', e));
  document.querySelectorAll('[data-exec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveSettings({ execMode: btn.getAttribute('data-exec') });
      closeAllPopovers();
    });
  });
  document.getElementById('toggleSearchGrounding').addEventListener('change', (e) => {
    saveSettings({ searchGrounding: e.target.checked });
  });

  // Attach local code file or image from composer '+'
  document.getElementById('composerFileUpload').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    const imgFiles = files.filter((f) => f.type && f.type.startsWith('image/'));
    const codeFiles = files.filter((f) => !f.type || !f.type.startsWith('image/'));

    if (imgFiles.length > 0) {
      await chatCtrl.attachImageFiles(imgFiles);
    }
    for (const file of codeFiles) {
      const text = await file.text();
      upsertFile(file.name, text, { select: false });
      if (!state.attachedFiles.includes(file.name)) {
        state.attachedFiles.push(file.name);
      }
    }
    e.target.value = '';
    if (codeFiles.length > 0) {
      chatCtrl.renderAttachedChips();
      editorCtrl.renderAll();
      previewCtrl.scheduleRefresh(150);
      showToast(`Attached ${codeFiles.length} file${codeFiles.length > 1 ? 's' : ''} to workspace`, 'success');
    }
  });

  // Dedicated Upload Image button in composer
  document.getElementById('composerImageUpload')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      await chatCtrl.attachImageFiles(files);
      chatCtrl.focusInput();
    }
  });

  // Top-right More Menu & Export Actions
  document.getElementById('btnMoreMenu').addEventListener('click', (e) => togglePopover('moreDropdown', e));
  document.getElementById('btnMenuOpenFolder').addEventListener('click', () => { closeAllPopovers(); handlePickLocalFolder(); });
  document.getElementById('btnExportZip').addEventListener('click', () => { closeAllPopovers(); exportZipNow(); });
  document.getElementById('btnExportHtml').addEventListener('click', () => {
    closeAllPopovers();
    const proj = getActiveProject();
    if (!proj || Object.keys(proj.files || {}).length === 0) {
      showToast('No files in workspace to export yet.', 'error');
      return;
    }
    const html = bundleWorkspaceHtml(proj.files, { includeBridge: false });
    triggerDownload(new Blob([html], { type: 'text/html; charset=utf-8' }), `${slugifyFilename(proj.name, 'flux')}.html`);
    showToast('Exported standalone .html bundle', 'success');
  });
  document.getElementById('btnExportJson').addEventListener('click', () => {
    closeAllPopovers();
    const proj = getActiveProject();
    if (!proj) {
      showToast('Create a project first before exporting.', 'error');
      return;
    }
    triggerDownload(new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' }), `${slugifyFilename(proj.name, 'flux')}-backup.json`);
    showToast('Exported project JSON backup', 'success');
  });
  document.getElementById('btnMenuRenameProject').addEventListener('click', () => {
    closeAllPopovers();
    const proj = getActiveProject();
    if (!proj) {
      showToast('Create a project first.', 'error');
      return;
    }
    const next = prompt('Rename project:', proj.name);
    if (next && next.trim()) {
      renameActiveProject(next);
      showToast(`Renamed project to "${next.trim()}"`, 'success');
    }
  });
  document.getElementById('btnMenuClearFiles').addEventListener('click', () => {
    closeAllPopovers();
    if (!confirm('Clear all files from the active workspace?')) return;
    clearActiveWorkspaceFiles();
    editorCtrl.renderAll();
    previewCtrl.refreshNow();
    showToast('Workspace cleared', 'success');
  });
  document.getElementById('btnMenuToggleTheme').addEventListener('click', () => {
    closeAllPopovers();
    saveSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' });
  });

  // Settings Modal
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
    showToast('Cleared local override key', 'success');
  });

  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    saveSettings({
      displayName: document.getElementById('inputDisplayName').value.trim(),
      apiKey: inputApiKey.value.trim(),
      model: document.getElementById('settingsModelSelect').value,
      apiVersion: document.getElementById('settingsApiVersion').value,
      thinkingSummaries: document.getElementById('settingsThinking').checked
    });
    closeModal('settingsModal');
    showToast('Flux settings saved', 'success');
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

  // New Project Modal
  let selectedTemplateId = WORKSPACE_TEMPLATES[0].id;
  const templateGrid = document.getElementById('templateGrid');
  const inputNewProjectName = document.getElementById('inputNewProjectName');

  function renderTemplates() {
    templateGrid.innerHTML = '';
    for (const tpl of WORKSPACE_TEMPLATES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `template-card${tpl.id === selectedTemplateId ? ' selected' : ''}`;
      card.innerHTML = `<span class="template-card-title"></span><span class="template-card-desc"></span><span class="template-card-files"></span>`;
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
    showToast(`Created project "${proj.name}"`, 'success');
  });

  // Automations Modal
  function renderAutomations() {
    const list = document.getElementById('automationsList');
    list.innerHTML = '';
    for (const auto of state.automations) {
      const card = document.createElement('div');
      card.className = 'feature-card';
      card.innerHTML = `
        <div class="feature-card-info">
          <span class="feature-card-title"></span>
          <span class="feature-card-desc"></span>
        </div>
        <button type="button" class="btn btn-primary btn-xs">Run</button>
      `;
      card.querySelector('.feature-card-title').textContent = auto.title;
      card.querySelector('.feature-card-desc').textContent = auto.description;
      card.querySelector('button').addEventListener('click', () => {
        closeModal('automationsModal');
        runPromptFlow(auto.prompt);
      });
      list.appendChild(card);
    }
  }

  document.getElementById('btnOpenAutomations').addEventListener('click', () => {
    renderAutomations();
    openModal('automationsModal');
  });

  document.getElementById('btnAddAutomation').addEventListener('click', () => {
    const title = prompt('Automation name (e.g. Build REST API UI):');
    if (!title?.trim()) return;
    const promptText = prompt('Prompt instructions to run:');
    if (!promptText?.trim()) return;
    addCustomAutomation(title, promptText);
    renderAutomations();
    showToast('Saved custom automation', 'success');
  });

  // Connected Apps & Plugins Hub
  const pluginsHub = initPluginsHub({
    showToast,
    onOpenSettings: openSettingsModal,
    onRunSshCommand: (cmd) => {
      drawerCtrl.openWorkspaceTab('terminal');
      const termInput = document.getElementById('pcTerminalInput');
      if (termInput) {
        termInput.value = cmd;
        termInput.focus();
      }
      showToast(`SSH command ready in Terminal: ${cmd}`, 'info');
    }
  });

  document.getElementById('btnOpenPlugins').addEventListener('click', () => {
    pluginsHub.render();
    openModal('pluginsModal');
  });

  // Local PC Bridge Modal & Live PC Terminal Tab
  const pcStatusDot = document.getElementById('pcStatusDot');
  const pcStatusLabel = document.getElementById('pcStatusLabel');
  const pcModalStatusBanner = document.getElementById('pcModalStatusBanner');
  const pcModalDot = document.getElementById('pcModalDot');
  const pcModalStatusTitle = document.getElementById('pcModalStatusTitle');
  const pcModalStatusSub = document.getElementById('pcModalStatusSub');
  const pcDefaultCwdInput = document.getElementById('pcDefaultCwdInput');
  const pcTokenInput = document.getElementById('pcTokenInput');
  const pcTermStatusDot = document.getElementById('pcTermStatusDot');
  const pcTermStatusText = document.getElementById('pcTermStatusText');
  const pcTermCwd = document.getElementById('pcTermCwd');
  const pcTerminalOutput = document.getElementById('pcTerminalOutput');
  const pcTerminalInput = document.getElementById('pcTerminalInput');
  const pcTerminalForm = document.getElementById('pcTerminalForm');

  const pcDetectedToolsRow = document.getElementById('pcDetectedToolsRow');
  const pcStartupRow = document.getElementById('pcStartupRow');
  const pcManualTokenGroup = document.getElementById('pcManualTokenGroup');

  function renderPcBridgeUi() {
    const online = pcBridgeState.connected;
    const isDesktop = pcBridgeState.isDesktopApp;
    const info = pcBridgeState.info;
    pcStatusDot.classList.toggle('online', online);
    pcStatusLabel.textContent = isDesktop ? 'Desktop App' : online ? 'PC Connected' : 'Desktop App';
    pcModalStatusBanner.classList.toggle('online', online);
    pcModalDot.classList.toggle('online', online);
    // Terminal is ALWAYS ready (either Local PC Native Shell or Cloud Terminal!)
    pcTermStatusDot.classList.add('online');
    if (pcManualTokenGroup) {
      pcManualTokenGroup.classList.toggle('hidden', isDesktop);
    }

    if (online && info) {
      pcModalStatusTitle.textContent = isDesktop
        ? `FLUX AI Desktop Active · ${info.hostname || 'This PC'}`
        : `Connected · ${info.hostname || 'Local PC'}`;
      pcModalStatusSub.textContent = `${info.platform || ''} (${info.arch || ''}) · ${info.runtime || info.nodeVersion || info.node || 'Ready'}`;
      pcTermStatusText.textContent = `Native PC Shell · ${info.hostname || 'Local PC'}`;
      pcTermCwd.textContent = pcBridgeState.config.defaultCwd || info.cwd || info.defaultCwd || '';
      if (pcStartupRow) {
        pcStartupRow.classList.toggle('hidden', info.platform !== 'windows');
      }
      if (pcDetectedToolsRow && Array.isArray(info.tools) && info.tools.length > 0) {
        pcDetectedToolsRow.innerHTML = '';
        for (const t of info.tools.slice(0, 14)) {
          const pill = document.createElement('span');
          pill.className = 'pc-cap-pill';
          pill.style.borderColor = 'rgba(16, 185, 129, 0.35)';
          pill.style.color = 'var(--accent)';
          pill.textContent = `✓ ${t}`;
          pcDetectedToolsRow.appendChild(pill);
        }
      }
    } else {
      pcModalStatusTitle.textContent = 'Web Mode (Desktop App Available)';
      pcModalStatusSub.textContent = 'Install & open FluxAI.exe for standalone Desktop App mode with full PC & multi-language support.';
      pcTermStatusText.textContent = 'Cloud Terminal Ready';
      pcTermCwd.textContent = `/flux/${getActiveProject()?.name || 'workspace'}`;
      if (pcStartupRow) pcStartupRow.classList.add('hidden');
    }
    renderPcTerminal();
  }

  on('preview:live-url', (url) => {
    previewCtrl.setLiveUrl(url);
    if (url) drawerCtrl.openWorkspaceTab('preview');
  });

  on('workspace:open-tab', (tab) => {
    if (tab) drawerCtrl.openWorkspaceTab(tab);
  });

  function renderPcTerminal() {
    pcTerminalOutput.innerHTML = '';
    if (pcBridgeState.terminalHistory.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'pc-term-empty';
      if (pcBridgeState.connected) {
        empty.innerHTML = '<span>Native PC Shell is active! Run any command below (e.g. <code>python main.py</code>, <code>g++ main.cpp -o app.exe</code>, <code>go build -o app.exe</code>, <code>pyinstaller --onefile app.py</code>, <code>npm install</code>) or ask Flux in chat.</span>';
      } else {
        empty.innerHTML = '<span><strong>Cloud Terminal is ready!</strong> Type commands below right now: <code>help</code>, <code>ls</code>, <code>python app.py</code>, <code>g++ main.cpp -o app.exe</code>, <code>go run main.go</code>, <code>node -e "console.log(42)"</code>, or <code>build-exe main.cpp</code>.<br/><span style="opacity:.78;">For native Windows .exe compiling &amp; full PC control, open FluxAI.exe Desktop App.</span></span>';
      }
      pcTerminalOutput.appendChild(empty);
      return;
    }

    for (const entry of pcBridgeState.terminalHistory) {
      const row = document.createElement('div');
      row.className = 'pc-term-entry';
      const cmdLine = document.createElement('div');
      cmdLine.className = 'pc-term-cmd';
      cmdLine.textContent = `$ ${entry.command}`;
      row.appendChild(cmdLine);
      if (entry.stdout) {
        const pre = document.createElement('pre');
        pre.className = 'pc-term-stdout';
        pre.textContent = entry.stdout;
        row.appendChild(pre);
      }
      if (entry.stderr) {
        const pre = document.createElement('pre');
        pre.className = 'pc-term-stderr';
        pre.textContent = entry.stderr;
        row.appendChild(pre);
      }
      pcTerminalOutput.appendChild(row);
    }
    pcTerminalOutput.scrollTop = pcTerminalOutput.scrollHeight;
  }

  function openPcBridgeModal() {
    pcDefaultCwdInput.value = pcBridgeState.config.defaultCwd || '';
    pcTokenInput.value = pcBridgeState.config.token || '';
    renderPcBridgeUi();
    openModal('pcBridgeModal');
    pingPcBridge({ auto: true });
  }

  document.getElementById('btnOpenPcBridge').addEventListener('click', openPcBridgeModal);
  document.getElementById('btnTermConnectPc').addEventListener('click', openPcBridgeModal);
  document.getElementById('btnTermClear').addEventListener('click', () => {
    pcBridgeState.terminalHistory = [];
    renderPcTerminal();
  });

  document.getElementById('btnPcCheckNow').addEventListener('click', async () => {
    const tokenVal = pcTokenInput.value.trim();
    if (tokenVal && tokenVal !== pcBridgeState.config.token) {
      savePcConfig({ token: tokenVal });
    }
    const res = await pingPcBridge();
    if (res.ok) {
      showToast(`Connected to ${res.info?.hostname || 'Local PC'}!`, 'success');
    } else {
      showToast(res.error || 'Install & open FluxAI.exe Desktop App for instant PC access.', 'error');
    }
  });

  document.getElementById('btnDownloadWinBridge')?.addEventListener('click', () => {
    downloadWindowsLauncher();
    showToast('Downloaded start-flux-pc.bat — double-click it once to connect your PC!', 'success');
  });

  document.getElementById('btnDownloadUnixBridge')?.addEventListener('click', () => {
    downloadUnixLauncher();
    showToast('Downloaded start-flux-pc.sh — run "bash start-flux-pc.sh" once to connect!', 'success');
  });

  document.getElementById('btnSavePcConfig').addEventListener('click', () => {
    savePcConfig({
      defaultCwd: pcDefaultCwdInput.value.trim(),
      token: pcTokenInput.value.trim() || pcBridgeState.config.token
    });
    showToast('Saved Local PC settings', 'success');
    pingPcBridge();
  });

  document.getElementById('btnCopyPcCmd').addEventListener('click', async () => {
    const tokenVal = pcTokenInput.value.trim() || pcBridgeState.config.token;
    if (tokenVal !== pcBridgeState.config.token) savePcConfig({ token: tokenVal });
    const cmd = `FLUX_PC_TOKEN="${tokenVal}" node flux-pc-bridge.mjs`;
    try {
      await navigator.clipboard.writeText(cmd);
      showToast('Copied bridge command to clipboard', 'success');
    } catch {
      showToast(cmd, 'info');
    }
  });

  document.getElementById('btnPcOpenTerminal').addEventListener('click', () => {
    closeModal('pcBridgeModal');
    drawerCtrl.openWorkspaceTab('terminal');
  });

  pcTerminalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cmd = pcTerminalInput.value.trim();
    if (!cmd) return;
    if (cmd.toLowerCase() === 'clear' || cmd.toLowerCase() === 'cls') {
      pcTerminalInput.value = '';
      pcBridgeState.terminalHistory = [];
      renderPcTerminal();
      return;
    }

    pcTerminalInput.value = '';
    pcTerminalInput.disabled = true;
    try {
      if (pcBridgeState.connected) {
        await pcExec(cmd);
      } else {
        const proj = getActiveProject();
        const headers = { 'Content-Type': 'application/json' };
        if (state.settings.apiKey?.trim()) headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
        const res = await fetch('/api/terminal', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            command: cmd,
            files: proj?.files || {},
            projectName: proj?.name || 'workspace'
          })
        });
        const data = await res.json();
        pcBridgeState.terminalHistory.push({
          time: Date.now(),
          command: cmd,
          cwd: `/flux/${proj?.name || 'workspace'}`,
          stdout: data.stdout || '',
          stderr: data.stderr || (data.ok ? '' : data.error || ''),
          exitCode: data.exitCode ?? (data.ok ? 0 : 1)
        });
        if (pcBridgeState.terminalHistory.length > 80) {
          pcBridgeState.terminalHistory.shift();
        }
        emit('pc:terminal', pcBridgeState.terminalHistory);
      }
    } catch (err) {
      showToast(`Command failed: ${err?.message || 'Terminal error'}`, 'error');
    } finally {
      pcTerminalInput.disabled = false;
      pcTerminalInput.focus();
    }
  });

  on('pc:change', renderPcBridgeUi);
  on('pc:terminal', renderPcTerminal);
  renderPcBridgeUi();

  // Right Overview & Links Rail (Antigravity-style)
  const overviewRail = document.getElementById('overviewRail');
  const overviewFilesCount = document.getElementById('overviewFilesCount');
  const overviewConnectedList = document.getElementById('overviewConnectedList');
  const overviewLinksList = document.getElementById('overviewLinksList');
  const overviewLinksBadge = document.getElementById('overviewLinksBadge');

  function renderOverviewRail() {
    const proj = getActiveProject();
    const conv = getActiveConversation();
    const hasMessages = (conv?.messages?.length || 0) > 0;
    const showRail = hasMessages && !state.drawerOpen;
    overviewRail.classList.toggle('hidden', !showRail);

    overviewFilesCount.textContent = String(Object.keys(proj?.files || {}).length);

    // Connected Apps list
    overviewConnectedList.innerHTML = '';
    const connectedItems = [];
    if (pcBridgeState.connected) {
      connectedItems.push({ label: `🖥 Local PC · ${pcBridgeState.info?.hostname || 'Online'}` });
    }
    if (state.integrations.vercel?.connected) {
      connectedItems.push({ label: `▲ Vercel · ${state.integrations.vercel.username}` });
    }
    if (state.integrations.github?.connected) {
      connectedItems.push({ label: `🐙 GitHub · @${state.integrations.github.username}` });
    }
    for (const c of state.integrations.customConnectors || []) {
      connectedItems.push({ label: `🔌 ${c.name}` });
    }
    if (connectedItems.length === 0) {
      overviewConnectedList.innerHTML = '<div class="overview-empty">Click Connect PC or Plugins to link tools</div>';
    } else {
      for (const item of connectedItems) {
        const div = document.createElement('div');
        div.className = 'overview-link-item';
        div.innerHTML = '<span class="overview-link-text"></span>';
        div.querySelector('.overview-link-text').textContent = item.label;
        overviewConnectedList.appendChild(div);
      }
    }

    // Links list
    const links = state.links || [];
    overviewLinksBadge.textContent = String(links.length);
    overviewLinksList.innerHTML = '';
    if (links.length === 0) {
      overviewLinksList.innerHTML = '<div class="overview-empty">Deployed URLs &amp; repos appear here</div>';
    } else {
      for (const lnk of links.slice(0, 8)) {
        const a = document.createElement('a');
        a.className = 'overview-link-item';
        a.href = lnk.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        const icon = lnk.kind === 'github' ? '🐙' : '🌐';
        a.innerHTML = `<span>${icon}</span><span class="overview-link-text"></span>`;
        a.querySelector('.overview-link-text').textContent = lnk.title;
        overviewLinksList.appendChild(a);
      }
    }
  }

  document.getElementById('btnOverviewReview').addEventListener('click', () => drawerCtrl.openWorkspaceTab('preview'));
  document.getElementById('btnOverviewBrowser')?.addEventListener('click', () => drawerCtrl.openWorkspaceTab('browser'));
  document.getElementById('btnOverviewFiles').addEventListener('click', () => drawerCtrl.openWorkspaceTab('code'));
  document.getElementById('btnOverviewTerminal').addEventListener('click', () => {
    drawerCtrl.openWorkspaceTab('terminal');
  });
  document.getElementById('btnOverviewPlugins').addEventListener('click', () => {
    pluginsHub.render();
    openModal('pluginsModal');
  });

  on('chat:change', renderOverviewRail);
  on('files:change', renderOverviewRail);
  on('conversation:change', renderOverviewRail);
  on('project:change', renderOverviewRail);
  on('integrations:change', renderOverviewRail);
  on('pc:change', renderOverviewRail);
  on('links:change', renderOverviewRail);
  on('drawer:change', renderOverviewRail);

  // Interactive Tool Approval Card (Request Review Mode)
  const approvalCard = document.getElementById('toolApprovalCard');
  const approvalToolId = document.getElementById('approvalToolId');
  const approvalArgsPreview = document.getElementById('approvalArgsPreview');
  const approvalBtns = Array.from(document.querySelectorAll('.approval-option'));
  let selectedApprovalChoice = 'once';

  function setApprovalChoice(choice) {
    selectedApprovalChoice = choice;
    approvalBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-approval') === choice));
  }

  approvalBtns.forEach((btn) => {
    btn.addEventListener('click', () => setApprovalChoice(btn.getAttribute('data-approval')));
  });

  document.getElementById('btnApprovalSubmit').addEventListener('click', () => {
    resolveToolApproval(selectedApprovalChoice);
  });
  document.getElementById('btnApprovalSkip').addEventListener('click', () => {
    resolveToolApproval('deny');
  });

  on('approval:change', (pending) => {
    if (!pending) {
      approvalCard.classList.add('hidden');
      return;
    }
    setApprovalChoice('once');
    approvalToolId.textContent = pending.toolKey || pending.toolName;
    if (pending.args && Object.keys(pending.args).length > 0) {
      approvalArgsPreview.textContent = JSON.stringify(pending.args, null, 2);
      approvalArgsPreview.classList.remove('hidden');
    } else {
      approvalArgsPreview.classList.add('hidden');
    }
    approvalCard.classList.remove('hidden');
  });

  renderOverviewRail();

  // Quick Search Modal (Cmd+K)
  const searchInput = document.getElementById('quickSearchInput');
  const searchResults = document.getElementById('quickSearchResults');

  function renderQuickSearch(query = '') {
    const q = query.trim().toLowerCase();
    searchResults.innerHTML = '';
    const rows = [];

    for (const p of state.projects) {
      if (!q || p.name.toLowerCase().includes(q)) {
        rows.push({
          label: p.name,
          desc: `Project · ${Object.keys(p.files || {}).length} files`,
          action: () => setActiveProject(p.id)
        });
      }
      for (const c of p.conversations) {
        if (c.messages.length === 0) continue;
        if (!q || c.title.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) {
          rows.push({
            label: c.title,
            desc: `Conversation · ${p.name}`,
            action: () => selectConversation(p.id, c.id)
          });
        }
      }
      for (const f of Object.keys(p.files || {})) {
        if (!q || f.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) {
          rows.push({
            label: f,
            desc: `File · ${p.name}`,
            action: () => {
              setActiveProject(p.id);
              setActiveFile(f);
              drawerCtrl.openWorkspaceTab('code');
            }
          });
        }
      }
    }

    if (rows.length === 0) {
      searchResults.innerHTML = '<div class="console-empty">No matching conversations or files.</div>';
      return;
    }

    for (const item of rows.slice(0, 14)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-row';
      btn.innerHTML = `<span class="suggestion-label"></span><span class="suggestion-desc"></span>`;
      btn.querySelector('.suggestion-label').textContent = item.label;
      btn.querySelector('.suggestion-desc').textContent = item.desc;
      btn.addEventListener('click', () => {
        closeModal('searchModal');
        item.action();
      });
      searchResults.appendChild(btn);
    }
  }

  const openQuickSearch = () => {
    searchInput.value = '';
    renderQuickSearch('');
    openModal('searchModal');
    setTimeout(() => searchInput.focus(), 30);
  };

  document.getElementById('btnQuickSearch').addEventListener('click', openQuickSearch);
  searchInput.addEventListener('input', () => renderQuickSearch(searchInput.value));

  // Modal close handlers & global click/keyboard shortcuts
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });
  document.addEventListener('click', () => closeAllPopovers());

  window.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openQuickSearch();
    } else if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      btnToggleSidebar.click();
    } else if (mod && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      drawerCtrl.setDrawerOpen(!state.drawerOpen);
    } else if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      previewCtrl.refreshNow();
      showToast('Workspace saved & preview refreshed', 'success');
    } else if (e.key === 'Escape') {
      ['settingsModal', 'newProjectModal', 'automationsModal', 'pluginsModal', 'pcBridgeModal', 'searchModal', 'adminModal', 'authModal', 'agentsModal', 'artifactsModal', 'gitModal', 'notebookModal'].forEach(closeModal);
      closeAllPopovers();
    }
  });

  const btnEnablePcStartup = document.getElementById('btnEnablePcStartup');
  const btnDisablePcStartup = document.getElementById('btnDisablePcStartup');
  if (btnEnablePcStartup) {
    btnEnablePcStartup.addEventListener('click', async () => {
      const res = await pcToggleStartup(true);
      showToast(res?.ok ? 'Enabled Auto-Start with Windows!' : (res?.error || 'Could not enable startup'), res?.ok ? 'success' : 'error');
    });
  }
  if (btnDisablePcStartup) {
    btnDisablePcStartup.addEventListener('click', async () => {
      const res = await pcToggleStartup(false);
      showToast(res?.ok ? 'Disabled Auto-Start with Windows.' : (res?.error || 'Could not disable startup'), res?.ok ? 'success' : 'error');
    });
  }

  const isAdminRouteInit =
    window.location.pathname.replace(/\/+$/, '') === '/admin' ||
    new URLSearchParams(window.location.search).get('admin') === '1';

  // Auto-pair if launched from FluxPCBridge.exe (?pc_pair=<TOKEN>), then silently ping
  const autoPaired = captureAutoPairFromUrl();
  if (!isAdminRouteInit || autoPaired) {
    pingPcBridge({ auto: !autoPaired }).then((res) => {
      if (autoPaired && res?.ok) {
        showToast(`Auto-connected to ${res.info?.hostname || 'your PC'}!`, 'success');
      }
    });
  }

  fetchServerStatus().then(() => {
    if (isAdminRouteInit) {
      adminCtrl.openAdminModal();
    }
  });
}

bootstrap();
