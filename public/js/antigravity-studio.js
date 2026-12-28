/**
 * Antigravity Studio Modules for FLUX AI:
 *  1. Multi-Agent Manager & Parallel Sub-Agent Orchestrator
 *  2. Artifacts Studio (Plans, Reports, Test Results, Screenshots) + Auto Testing Engine
 *  3. Git Worktrees, Branch Switcher & Change Review (Diffs + Snapshots)
 *  4. Interactive AI Notebook Runner (.fluxnb / runnable Python, JS, C++, Go cells)
 */
import {
  addArtifact,
  commitWorkspaceSnapshot,
  createWorktreeBranch,
  deleteArtifact,
  emit,
  ensureActiveProject,
  formatRelativeTime,
  getActiveProject,
  getWorkspaceDiffs,
  on,
  state,
  switchWorktreeBranch,
  upsertFile
} from './state.js';
import { triggerDownload } from './zip.js';

const agentControllers = new Map();

function buildHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (state.settings.apiKey?.trim()) {
    headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
  }
  return headers;
}

function extractInteractionText(data) {
  if (typeof data?.output_text === 'string' && data.output_text) return data.output_text;
  const parts = [];
  for (const step of data?.steps || []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const c of step.content) {
        if (c?.type === 'text' && c.text) parts.push(c.text);
      }
    }
  }
  for (const o of data?.outputs || []) {
    if (o?.type === 'text' && o.text) parts.push(o.text);
  }
  return parts.join('\n').trim();
}

/**
 * Spawn one or more parallel AI Sub-Agents concurrently via /api/gemini
 */
export async function spawnParallelAgents(tasks = []) {
  const list = Array.isArray(tasks) ? tasks.filter((t) => t && t.prompt) : [];
  if (list.length === 0) return [];

  const proj = getActiveProject();
  const fileList = Object.keys(proj?.files || {});
  const filesContext = fileList.length
    ? `\nWorkspace files: ${fileList.join(', ')}\n` +
      fileList
        .slice(0, 6)
        .map((f) => `--- ${f} ---\n${String(proj.files[f] || '').slice(0, 1200)}`)
        .join('\n')
    : '\nWorkspace is currently empty.';

  const activeSkills = (state.skills || [])
    .filter((s) => s.enabled)
    .map((s) => `- ${s.name}: ${s.instructions}`)
    .join('\n');

  const runners = list.map(async (task) => {
    const id = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    agentControllers.set(id, controller);

    const record = {
      id,
      role: String(task.role || 'Specialist Sub-Agent').trim(),
      prompt: String(task.prompt || '').trim(),
      status: 'running',
      startedAt: Date.now(),
      finishedAt: null,
      output: '',
      error: ''
    };
    state.subAgents.unshift(record);
    if (state.subAgents.length > 30) state.subAgents = state.subAgents.slice(0, 30);
    emit('subagents:change', state.subAgents);

    try {
      const sys = [
        `You are a specialized parallel Sub-Agent (${record.role}) inside FLUX AI (created by JETHA HANSIKA, Grade 8).`,
        'Return a concise, actionable, high-precision engineering report or code solution for your assigned task.',
        activeSkills ? `Active Skills:\n${activeSkills}` : '',
        state.customRules ? `Custom Rules:\n${state.customRules}` : ''
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: buildHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          model: state.settings.model || 'gemini-3.5-flash-lite',
          apiVersion: state.settings.apiVersion || 'v1',
          system_instruction: sys,
          input: `Task for ${record.role}:\n${record.prompt}\n${filesContext}`,
          stream: false,
          store: false,
          generation_config: { thinking_level: 'low' }
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || data?.error || `HTTP ${res.status}`);
      }
      record.output = extractInteractionText(data) || 'Sub-agent completed task.';
      record.status = 'done';
      record.finishedAt = Date.now();

      addArtifact({
        title: `${record.role} — Report`,
        kind: 'report',
        content: `# ${record.role}\n\n**Task:** ${record.prompt}\n\n---\n\n${record.output}`
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        record.status = 'stopped';
        record.error = 'Stopped by user';
      } else {
        record.status = 'error';
        record.error = err?.message || 'Sub-agent failed';
      }
      record.finishedAt = Date.now();
    } finally {
      agentControllers.delete(id);
      emit('subagents:change', state.subAgents);
    }

    return record;
  });

  return Promise.all(runners);
}

export function stopSubAgent(id) {
  const ctrl = agentControllers.get(id);
  if (ctrl) ctrl.abort();
}

export function stopAllSubAgents() {
  for (const ctrl of agentControllers.values()) {
    ctrl.abort();
  }
}

/**
 * Automated Software Testing & Diagnostics Sweep
 */
export async function runAutomatedTestSuite() {
  const proj = getActiveProject();
  const files = proj?.files || {};
  const fileNames = Object.keys(files);
  const checks = [];

  if (fileNames.length === 0) {
    checks.push({ name: 'Workspace Files', pass: false, detail: 'No files in active workspace yet.' });
  } else {
    checks.push({ name: 'Workspace Inventory', pass: true, detail: `${fileNames.length} file(s) found: ${fileNames.join(', ')}` });
  }

  // 1. HTML structural check
  for (const name of fileNames.filter((f) => /\.html?$/i.test(f))) {
    const html = String(files[name] || '');
    const hasTitle = /<title[^>]*>.+<\/title>/i.test(html);
    const hasViewport = /name=["']viewport["']/i.test(html);
    const missingRefs = [];
    const refRe = /(?:src|href)=["']([^"']+)["']/gi;
    let m;
    while ((m = refRe.exec(html))) {
      const ref = m[1].replace(/^\.\//, '');
      if (!/^https?:|^data:|^#|^mailto:/i.test(ref) && !(ref in files)) {
        missingRefs.push(ref);
      }
    }
    checks.push({
      name: `HTML Audit (${name})`,
      pass: missingRefs.length === 0,
      detail:
        missingRefs.length > 0
          ? `Missing local references: ${missingRefs.join(', ')}`
          : `Valid references · Title: ${hasTitle ? 'Yes' : 'Missing'} · Responsive viewport: ${hasViewport ? 'Yes' : 'Missing'}`
    });
  }

  // 2. JSON syntax checks
  for (const name of fileNames.filter((f) => /\.(json|fluxnb)$/i.test(f))) {
    try {
      JSON.parse(String(files[name] || ''));
      checks.push({ name: `JSON Syntax (${name})`, pass: true, detail: 'Valid JSON structure' });
    } catch (err) {
      checks.push({ name: `JSON Syntax (${name})`, pass: false, detail: err.message });
    }
  }

  // 3. Executable script verification (JS / Python / C++ / Go)
  const runnable = fileNames.find((f) => /\.(js|mjs|py|cpp|go)$/i.test(f) && !f.endsWith('.min.js'));
  if (runnable) {
    const ext = runnable.split('.').pop().toLowerCase();
    const langMap = { js: 'javascript', mjs: 'javascript', py: 'python', cpp: 'cpp', go: 'go' };
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ language: langMap[ext], code: files[runnable] })
      });
      const data = await res.json();
      checks.push({
        name: `Runtime Execution (${runnable})`,
        pass: Boolean(data.ok),
        detail: data.ok
          ? `Exit 0 · Output: ${(data.stdout || '(no stdout)').slice(0, 140)}`
          : `Exit ${data.exitCode ?? 1} · ${(data.stderr || data.error || 'Failed').slice(0, 180)}`
      });
    } catch (err) {
      checks.push({ name: `Runtime Execution (${runnable})`, pass: false, detail: err.message });
    }
  }

  // 4. Console error check
  const consoleErrs = (state.consoleLogs || []).filter((l) => l.level === 'error');
  checks.push({
    name: 'Preview Console Errors',
    pass: consoleErrs.length === 0,
    detail: consoleErrs.length === 0 ? '0 runtime console errors' : `${consoleErrs.length} error(s): ${consoleErrs[0]?.text || ''}`
  });

  const passedCount = checks.filter((c) => c.pass).length;
  const mdLines = [
    `# Automated QA & Test Report`,
    `**Project:** ${proj?.name || 'Workspace'} · **Branch:** \`${proj?.branch || 'main'}\``,
    `**Summary:** ${passedCount} / ${checks.length} checks passed`,
    '',
    ...checks.map((c) => `- ${c.pass ? '✅' : '❌'} **${c.name}**: ${c.detail}`)
  ];

  const artifact = addArtifact({
    title: `QA Test Report (${passedCount}/${checks.length} Passed)`,
    kind: 'test_report',
    content: mdLines.join('\n')
  });

  return { ok: passedCount === checks.length, passed: passedCount, total: checks.length, checks, artifact };
}

export function initAntigravityStudio({ showToast, openModal, closeModal, onSendToChat }) {
  // =========================================================================
  // 1. Multi-Agent Manager Modal
  // =========================================================================
  const agentsListEl = document.getElementById('subAgentsList');
  const agentsRunningBadge = document.getElementById('agentsRunningBadge');
  const btnOpenAgents = document.getElementById('btnOpenAgents');
  const agentRoleInput = document.getElementById('newAgentRoleInput');
  const agentPromptInput = document.getElementById('newAgentPromptInput');

  function renderSubAgents() {
    const runningCount = state.subAgents.filter((a) => a.status === 'running').length;
    if (agentsRunningBadge) {
      agentsRunningBadge.textContent = String(runningCount);
      agentsRunningBadge.classList.toggle('hidden', runningCount === 0);
    }
    if (!agentsListEl) return;
    agentsListEl.innerHTML = '';

    if (state.subAgents.length === 0) {
      agentsListEl.innerHTML =
        '<div class="overview-empty" style="padding:14px;text-align:center;">No sub-agents launched yet. Launch a single specialist or click <strong>Run 3 Parallel Agents</strong> above!</div>';
      return;
    }

    for (const ag of state.subAgents) {
      const card = document.createElement('div');
      card.className = 'studio-item-card';
      const elapsed = ag.finishedAt
        ? `${((ag.finishedAt - ag.startedAt) / 1000).toFixed(1)}s`
        : `${Math.max(1, Math.round((Date.now() - ag.startedAt) / 1000))}s...`;
      const pillClass =
        ag.status === 'done' ? 'ok' : ag.status === 'running' ? 'running' : 'err';

      card.innerHTML = `
        <div class="studio-item-head">
          <div style="min-width:0;">
            <strong class="studio-item-title"></strong>
            <span class="plugin-pill ${pillClass}">${ag.status.toUpperCase()} · ${elapsed}</span>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            ${ag.status === 'running' ? '<button type="button" class="btn btn-ghost btn-xs danger-text" data-stop-ag>Stop</button>' : ''}
            ${ag.output ? '<button type="button" class="btn btn-secondary btn-xs" data-send-ag>Send to Chat</button>' : ''}
          </div>
        </div>
        <div class="field-help" style="margin:4px 0 6px;"></div>
        <pre class="studio-item-pre"></pre>
      `;
      card.querySelector('.studio-item-title').textContent = ag.role;
      card.querySelector('.field-help').textContent = ag.prompt;
      card.querySelector('.studio-item-pre').textContent =
        ag.output || ag.error || 'Working in background...';

      card.querySelector('[data-stop-ag]')?.addEventListener('click', () => stopSubAgent(ag.id));
      card.querySelector('[data-send-ag]')?.addEventListener('click', () => {
        closeModal('agentsModal');
        onSendToChat?.(`Apply findings from Sub-Agent (${ag.role}):\n\n${ag.output.slice(0, 2500)}`);
      });
      agentsListEl.appendChild(card);
    }
  }

  btnOpenAgents?.addEventListener('click', () => {
    renderSubAgents();
    openModal('agentsModal');
  });

  document.getElementById('btnLaunchSubAgent')?.addEventListener('click', () => {
    const role = (agentRoleInput?.value || 'Specialist Agent').trim();
    const prompt = (agentPromptInput?.value || '').trim();
    if (!prompt) {
      showToast('Enter a task prompt for the sub-agent.', 'error');
      return;
    }
    agentPromptInput.value = '';
    showToast(`Launched parallel sub-agent: ${role}`, 'success');
    spawnParallelAgents([{ role, prompt }]);
  });

  document.getElementById('btnLaunchParallelSwarm')?.addEventListener('click', () => {
    const topic = (agentPromptInput?.value || '').trim() || `Audit and improve the current project (${getActiveProject()?.name || 'workspace'})`;
    showToast('Launching 3 parallel specialist agents (Frontend, Backend/Security, QA Debugger)...', 'success');
    spawnParallelAgents([
      { role: 'Frontend & Responsive UI Agent', prompt: `UI/UX & Responsive audit for: ${topic}` },
      { role: 'Backend & Security Agent', prompt: `Architecture, API & Security audit for: ${topic}` },
      { role: 'Auto Debugger & QA Agent', prompt: `Find bugs, edge cases & test checklist for: ${topic}` }
    ]);
  });

  document.getElementById('btnStopAllSubAgents')?.addEventListener('click', () => {
    stopAllSubAgents();
    showToast('Stopped all running sub-agents', 'info');
  });

  // =========================================================================
  // 2. Artifacts Studio & Auto Testing Modal
  // =========================================================================
  const artifactsListEl = document.getElementById('artifactsList');
  const artifactsCountBadge = document.getElementById('overviewArtifactsCount');

  function renderArtifacts() {
    if (artifactsCountBadge) {
      artifactsCountBadge.textContent = String(state.artifacts.length);
    }
    if (!artifactsListEl) return;
    artifactsListEl.innerHTML = '';

    if (state.artifacts.length === 0) {
      artifactsListEl.innerHTML =
        '<div class="overview-empty" style="padding:14px;text-align:center;">No artifacts yet. Run <strong>Auto Test Suite</strong> or launch a Sub-Agent to generate plans, QA reports, and screenshots!</div>';
      return;
    }

    for (const art of state.artifacts) {
      const card = document.createElement('div');
      card.className = 'studio-item-card';
      card.innerHTML = `
        <div class="studio-item-head">
          <div style="min-width:0;">
            <strong class="studio-item-title"></strong>
            <span class="plugin-pill ok">${art.kind}</span>
            <span class="field-help" style="margin-left:6px;">${formatRelativeTime(art.createdAt)}</span>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button type="button" class="btn btn-secondary btn-xs" data-dl-art>Download .md</button>
            <button type="button" class="btn btn-ghost btn-xs danger-text" data-del-art>Delete</button>
          </div>
        </div>
        ${art.imageUrl ? `<img src="${art.imageUrl}" alt="Artifact screenshot" style="max-width:100%;border-radius:8px;margin-top:8px;border:1px solid var(--border-subtle);" />` : ''}
        <pre class="studio-item-pre" style="margin-top:6px;"></pre>
      `;
      card.querySelector('.studio-item-title').textContent = art.title;
      card.querySelector('.studio-item-pre').textContent = art.content || '(empty)';
      card.querySelector('[data-dl-art]').addEventListener('click', () => {
        const slug = art.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'artifact';
        triggerDownload(new Blob([art.content || ''], { type: 'text/markdown; charset=utf-8' }), `${slug}.md`);
      });
      card.querySelector('[data-del-art]').addEventListener('click', () => deleteArtifact(art.id));
      artifactsListEl.appendChild(card);
    }
  }

  const openArtifactsModal = () => {
    renderArtifacts();
    openModal('artifactsModal');
  };

  document.getElementById('btnOpenArtifacts')?.addEventListener('click', openArtifactsModal);
  document.getElementById('btnOverviewArtifacts')?.addEventListener('click', openArtifactsModal);
  document.getElementById('btnRunAutoTests')?.addEventListener('click', async () => {
    showToast('Running Automated QA & Test Suite...', 'info');
    const result = await runAutomatedTestSuite();
    renderArtifacts();
    showToast(`Auto Tests complete: ${result.passed}/${result.total} passed`, result.ok ? 'success' : 'info');
  });

  // =========================================================================
  // 3. Git Worktrees & Change Review Modal
  // =========================================================================
  const gitBranchListEl = document.getElementById('gitBranchesList');
  const gitDiffListEl = document.getElementById('gitDiffList');
  const gitCommitsListEl = document.getElementById('gitCommitsList');
  const gitNewBranchInput = document.getElementById('gitNewBranchInput');
  const gitCommitMsgInput = document.getElementById('gitCommitMsgInput');

  function renderGitModal() {
    const proj = getActiveProject();
    if (!gitBranchListEl || !gitDiffListEl || !gitCommitsListEl) return;

    const worktrees = proj?.worktrees || { main: { files: proj?.files || {} } };
    const activeBranch = proj?.branch || 'main';
    gitBranchListEl.innerHTML = '';
    for (const [brName, wt] of Object.entries(worktrees)) {
      const row = document.createElement('div');
      row.className = 'connector-row';
      const fCount = Object.keys(brName === activeBranch ? proj?.files || {} : wt.files || {}).length;
      row.innerHTML = `
        <div class="connector-row-info">
          <strong>${brName === activeBranch ? '● ' : ''}${brName}</strong>
          <code>${fCount} file(s) · ${brName === activeBranch ? 'Active Worktree' : 'Isolated Worktree'}</code>
        </div>
        ${brName === activeBranch ? '<span class="plugin-pill ok">Active</span>' : '<button type="button" class="btn btn-secondary btn-xs" data-sw-br>Switch</button>'}
      `;
      row.querySelector('[data-sw-br]')?.addEventListener('click', () => {
        const res = switchWorktreeBranch(brName);
        if (res.ok) {
          showToast(`Switched worktree to "${brName}"`, 'success');
          renderGitModal();
        }
      });
      gitBranchListEl.appendChild(row);
    }

    const diffs = getWorkspaceDiffs();
    gitDiffListEl.innerHTML = '';
    if (diffs.length === 0) {
      gitDiffListEl.innerHTML = '<div class="overview-empty">Working tree clean — zero uncommitted changes.</div>';
    } else {
      for (const d of diffs) {
        const row = document.createElement('div');
        row.className = 'connector-row';
        const badgeColor = d.status === 'added' ? 'ok' : d.status === 'deleted' ? 'err' : 'running';
        row.innerHTML = `
          <div class="connector-row-info">
            <strong></strong>
            <code>+${d.addedLines} / -${d.removedLines} lines</code>
          </div>
          <span class="plugin-pill ${badgeColor}">${d.status.toUpperCase()}</span>
        `;
        row.querySelector('strong').textContent = d.path;
        gitDiffListEl.appendChild(row);
      }
    }

    const commits = proj?.commits || [];
    gitCommitsListEl.innerHTML = '';
    for (const c of commits.slice(0, 8)) {
      const row = document.createElement('div');
      row.className = 'connector-row';
      row.innerHTML = `
        <div class="connector-row-info">
          <strong></strong>
          <code>${c.id} · ${c.branch} · ${formatRelativeTime(c.time)}</code>
        </div>
      `;
      row.querySelector('strong').textContent = c.message;
      gitCommitsListEl.appendChild(row);
    }
  }

  const openGitModal = () => {
    renderGitModal();
    openModal('gitModal');
  };

  document.getElementById('btnCreateWorktree')?.addEventListener('click', () => {
    const name = (gitNewBranchInput?.value || '').trim();
    if (!name) {
      showToast('Enter a branch / worktree name (e.g. feat/mobile-ui).', 'error');
      return;
    }
    const res = createWorktreeBranch(name);
    if (res.ok) {
      gitNewBranchInput.value = '';
      showToast(`Created & switched to Git worktree "${res.branch}"`, 'success');
      renderGitModal();
    } else {
      showToast(res.error || 'Could not create branch', 'error');
    }
  });

  document.getElementById('btnCommitSnapshot')?.addEventListener('click', () => {
    const msg = (gitCommitMsgInput?.value || '').trim() || 'Checkpoint commit';
    const commit = commitWorkspaceSnapshot(msg);
    gitCommitMsgInput.value = '';
    showToast(`Committed snapshot ${commit.id} on ${commit.branch}`, 'success');
    renderGitModal();
  });

  // =========================================================================
  // 4. Interactive Notebook Runner (.fluxnb)
  // =========================================================================
  const notebookCellsEl = document.getElementById('notebookCellsList');
  let activeNotebook = {
    filename: 'workflow.fluxnb',
    title: 'FLUX AI Interactive Notebook',
    cells: [
      { id: 'c1', type: 'markdown', content: '# FLUX AI Interactive Notebook\nWrite Markdown notes and execute Python, JavaScript, C++, or Go cells live.' },
      { id: 'c2', type: 'code', language: 'javascript', content: 'const items = [10, 20, 30, 40];\nconsole.log("Total:", items.reduce((a, b) => a + b, 0));', output: '' },
      { id: 'c3', type: 'code', language: 'python', content: 'print("Hello from Python Notebook Cell!", sum(range(1, 11)))', output: '' }
    ]
  };

  function loadNotebookFromWorkspace() {
    const proj = getActiveProject();
    const nbFile = Object.keys(proj?.files || {}).find((f) => f.endsWith('.fluxnb'));
    if (nbFile) {
      try {
        const parsed = JSON.parse(proj.files[nbFile]);
        if (Array.isArray(parsed.cells)) {
          activeNotebook = { filename: nbFile, title: parsed.title || nbFile, cells: parsed.cells };
        }
      } catch {
        // Keep default
      }
    }
  }

  function saveNotebookToWorkspace() {
    ensureActiveProject('Notebook Studio');
    upsertFile(
      activeNotebook.filename,
      JSON.stringify({ title: activeNotebook.title, cells: activeNotebook.cells }, null, 2),
      { select: false, source: 'user' }
    );
  }

  async function runNotebookCell(cell) {
    cell.output = 'Running...';
    renderNotebook();
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ language: cell.language || 'javascript', code: cell.content })
      });
      const data = await res.json();
      cell.output = data.ok
        ? (data.stdout || '(no output)')
        : `Error: ${data.stderr || data.error || 'Execution failed'}`;
    } catch (err) {
      cell.output = `Error: ${err.message}`;
    }
    renderNotebook();
  }

  function renderNotebook() {
    if (!notebookCellsEl) return;
    notebookCellsEl.innerHTML = '';

    for (const cell of activeNotebook.cells) {
      const card = document.createElement('div');
      card.className = 'studio-item-card';

      if (cell.type === 'markdown') {
        card.innerHTML = `
          <div class="studio-item-head">
            <span class="plugin-pill">Markdown</span>
            <button type="button" class="btn btn-ghost btn-xs danger-text" data-del-cell>Remove</button>
          </div>
          <textarea class="text-input admin-textarea" rows="3" style="margin-top:6px;"></textarea>
        `;
        const ta = card.querySelector('textarea');
        ta.value = cell.content || '';
        ta.addEventListener('input', () => {
          cell.content = ta.value;
          saveNotebookToWorkspace();
        });
      } else {
        card.innerHTML = `
          <div class="studio-item-head">
            <select class="select-input select-compact" data-cell-lang>
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
              <option value="cpp">C++</option>
              <option value="go">Go</option>
              <option value="rust">Rust</option>
            </select>
            <div style="display:flex;gap:6px;">
              <button type="button" class="run-code-btn" data-run-cell>▶ Run Cell</button>
              <button type="button" class="btn btn-ghost btn-xs danger-text" data-del-cell>Remove</button>
            </div>
          </div>
          <textarea class="text-input admin-textarea" rows="4" style="margin-top:6px;"></textarea>
          <pre class="studio-item-pre" style="margin-top:6px;display:${cell.output ? 'block' : 'none'};"></pre>
        `;
        const sel = card.querySelector('[data-cell-lang]');
        sel.value = cell.language || 'javascript';
        sel.addEventListener('change', () => {
          cell.language = sel.value;
          saveNotebookToWorkspace();
        });
        const ta = card.querySelector('textarea');
        ta.value = cell.content || '';
        ta.addEventListener('input', () => {
          cell.content = ta.value;
          saveNotebookToWorkspace();
        });
        const out = card.querySelector('.studio-item-pre');
        out.textContent = cell.output || '';
        card.querySelector('[data-run-cell]').addEventListener('click', () => runNotebookCell(cell));
      }

      card.querySelector('[data-del-cell]').addEventListener('click', () => {
        activeNotebook.cells = activeNotebook.cells.filter((c) => c.id !== cell.id);
        saveNotebookToWorkspace();
        renderNotebook();
      });

      notebookCellsEl.appendChild(card);
    }
  }

  const openNotebookModal = () => {
    loadNotebookFromWorkspace();
    renderNotebook();
    openModal('notebookModal');
  };

  document.getElementById('btnOpenNotebooks')?.addEventListener('click', openNotebookModal);
  document.getElementById('btnNotebookAddCode')?.addEventListener('click', () => {
    activeNotebook.cells.push({
      id: `cell_${Date.now()}`,
      type: 'code',
      language: 'python',
      content: 'print("New FLUX Notebook cell!")',
      output: ''
    });
    saveNotebookToWorkspace();
    renderNotebook();
  });
  document.getElementById('btnNotebookAddMd')?.addEventListener('click', () => {
    activeNotebook.cells.push({
      id: `cell_${Date.now()}`,
      type: 'markdown',
      content: '## Section Notes\nWrite documentation here...'
    });
    saveNotebookToWorkspace();
    renderNotebook();
  });
  document.getElementById('btnNotebookRunAll')?.addEventListener('click', async () => {
    for (const cell of activeNotebook.cells) {
      if (cell.type === 'code') {
        await runNotebookCell(cell);
      }
    }
    showToast('Finished running all notebook cells', 'success');
  });

  // Reactive subscriptions
  on('subagents:change', renderSubAgents);
  on('artifacts:change', renderArtifacts);
  on('git:change', renderGitModal);
  renderSubAgents();
  renderArtifacts();

  return {
    openAgentsModal: () => { renderSubAgents(); openModal('agentsModal'); },
    openArtifactsModal,
    openGitModal,
    openNotebookModal,
    spawnParallelAgents,
    runAutomatedTestSuite
  };
}
