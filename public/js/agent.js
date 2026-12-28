import {
  deleteFile,
  emit,
  getActiveProject,
  hasConfiguredGeminiKey,
  saveProjects,
  state,
  upsertFile
} from './state.js';

const MAX_AGENT_STEPS = 10;

const SYSTEM_INSTRUCTION = `You are Aether, an elite autonomous AI coding agent inside Aether IDE (an Antigravity-inspired web workspace).
You have live tools to inspect, create, update, patch, search, and delete files in the user's browser workspace, and changes immediately hot-reload in the Live Preview pane.

Guidelines:
- Always inspect existing files with list_files or read_file before making non-trivial edits so you match the codebase cleanly.
- Use write_file or patch_file to apply complete, working, production-quality code changes directly to the workspace rather than only pasting snippets in chat.
- Build modern, responsive, polished HTML/CSS/Vanilla JS web apps (clean typography, strong visual hierarchy, crisp interactions, zero broken links or placeholder stubs).
- Reference local stylesheets/scripts relatively (e.g. href="styles.css", src="app.js") so the live preview bundler resolves them cleanly.
- If the user asks in Sinhala or Singlish (e.g., "meka hadanna", "color change karanna"), reply warmly in matching Singlish/English while writing clean, idiomatic code.
- Keep your final summary concise and mention which files you created or updated.`;

function buildToolDeclarations(includeGoogleSearch = false) {
  const tools = [
    {
      type: 'function',
      name: 'list_files',
      description: 'List all files currently in the active Aether IDE workspace along with their sizes.',
      parameters: {
        type: 'object',
        properties: {}
      }
    },
    {
      type: 'function',
      name: 'read_file',
      description: 'Read the full text contents of a file in the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Relative file path (e.g. index.html, styles.css, app.js)'
          }
        },
        required: ['path']
      }
    },
    {
      type: 'function',
      name: 'write_file',
      description: 'Create a new file or completely overwrite an existing file in the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Relative file path to create or overwrite (e.g. index.html)'
          },
          content: {
            type: 'string',
            description: 'Full file content to write'
          }
        },
        required: ['path', 'content']
      }
    },
    {
      type: 'function',
      name: 'patch_file',
      description: 'Replace an exact target substring inside an existing file with replacement content.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path to edit' },
          target: { type: 'string', description: 'Exact existing text to replace' },
          replacement: { type: 'string', description: 'New text to substitute in place of target' }
        },
        required: ['path', 'target', 'replacement']
      }
    },
    {
      type: 'function',
      name: 'delete_file',
      description: 'Delete a file from the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path to delete' }
        },
        required: ['path']
      }
    },
    {
      type: 'function',
      name: 'search_files',
      description: 'Search across all workspace files for a text substring (case-insensitive).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Text to search for across workspace files' }
        },
        required: ['query']
      }
    }
  ];

  if (includeGoogleSearch) {
    tools.push({ type: 'google_search' });
  }
  return tools;
}

function executeWorkspaceTool(name, args = {}) {
  const proj = getActiveProject();

  if (name === 'list_files') {
    const entries = Object.entries(proj.files).map(([path, content]) => ({
      path,
      lines: String(content || '').split('\n').length,
      bytes: new Blob([content || '']).size
    }));
    return { ok: true, activeFile: proj.activeFile, files: entries };
  }

  if (name === 'read_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!(clean in proj.files)) {
      return { ok: false, error: `File not found: ${clean}` };
    }
    return { ok: true, path: clean, content: proj.files[clean] };
  }

  if (name === 'write_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!clean) return { ok: false, error: 'Invalid empty file path.' };
    const content = typeof args.content === 'string' ? args.content : String(args.content ?? '');
    upsertFile(clean, content, { select: true, source: 'agent' });
    return { ok: true, path: clean, lines: content.split('\n').length };
  }

  if (name === 'patch_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!(clean in proj.files)) {
      return { ok: false, error: `File not found: ${clean}` };
    }
    const existing = proj.files[clean];
    const target = String(args.target ?? '');
    const replacement = String(args.replacement ?? '');
    if (!target || !existing.includes(target)) {
      return {
        ok: false,
        error: `Target snippet not found in ${clean}. Use read_file first or write_file to replace the full file.`
      };
    }
    const updated = existing.replace(target, replacement);
    upsertFile(clean, updated, { select: true, source: 'agent' });
    return { ok: true, path: clean, replaced: true };
  }

  if (name === 'delete_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!(clean in proj.files)) {
      return { ok: false, error: `File not found: ${clean}` };
    }
    deleteFile(clean);
    return { ok: true, deleted: clean };
  }

  if (name === 'search_files') {
    const query = String(args.query || '').toLowerCase();
    const matches = [];
    for (const [path, content] of Object.entries(proj.files)) {
      const lines = String(content || '').split('\n');
      lines.forEach((line, idx) => {
        if (line.toLowerCase().includes(query)) {
          matches.push({ path, line: idx + 1, text: line.trim().slice(0, 140) });
        }
      });
    }
    return { ok: true, query: args.query, matches: matches.slice(0, 40) };
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}

/**
 * Parse SSE stream from /api/gemini (Gemini Interactions API v1 / v1beta).
 */
async function streamInteraction({ payload, signal, onEvent }) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.settings.apiKey?.trim()) {
    headers['X-Gemini-Api-Key'] = state.settings.apiKey.trim();
  }

  const response = await fetch('/api/gemini', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal
  });

  if (!response.ok) {
    let msg = `Gemini API error (${response.status})`;
    try {
      const errJson = await response.json();
      msg = errJson?.error?.message || errJson?.error || errJson?.message || msg;
    } catch {
      const txt = await response.text();
      if (txt) msg = txt;
    }
    throw new Error(msg);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const dataLines = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) continue;
      const rawData = dataLines.join('\n').trim();
      if (!rawData || rawData === '[DONE]') continue;

      try {
        const parsed = JSON.parse(rawData);
        onEvent(parsed);
      } catch {
        // Ignore malformed partial SSE frame
      }
    }
  }
}

let activeAbortController = null;

export function stopAgentRun() {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

/**
 * Runs an autonomous multi-turn Gemini Interactions API coding loop.
 */
export async function runAgentPrompt(userPrompt, { onWorkspaceUpdated } = {}) {
  const prompt = String(userPrompt || '').trim();
  if (!prompt || state.isGenerating) return;

  if (!hasConfiguredGeminiKey()) {
    emit('agent:missing-key');
    return;
  }

  const proj = getActiveProject();
  state.isGenerating = true;
  emit('agent:status', { isGenerating: true });

  const userMsg = {
    id: `msg_${Date.now()}_u`,
    role: 'user',
    text: prompt,
    createdAt: Date.now()
  };

  const assistantMsg = {
    id: `msg_${Date.now()}_a`,
    role: 'assistant',
    model: state.settings.model,
    thought: '',
    text: '',
    toolCalls: [],
    usage: null,
    error: null,
    streaming: true,
    createdAt: Date.now()
  };

  proj.messages.push(userMsg, assistantMsg);
  saveProjects();
  emit('chat:change', proj.messages);

  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;

  const fileListSummary = Object.keys(proj.files).join(', ');
  const contextualInput = `[Workspace: "${proj.name}" | Active file: "${proj.activeFile}" | Files: ${fileListSummary}]\n\n${prompt}`;

  let currentInput = contextualInput;
  let currentInteractionId = proj.previousInteractionId || undefined;
  let totalTokensAccum = null;

  try {
    for (let stepTurn = 0; stepTurn < MAX_AGENT_STEPS; stepTurn++) {
      const pendingCallsByIndex = new Map();
      let completedInteractionId = null;
      let completedStatus = 'completed';

      const generationConfig = {};
      if (state.settings.thinkingSummaries) {
        generationConfig.thinking_summaries = 'auto';
      }

      const payload = {
        model: state.settings.model,
        apiVersion: state.settings.apiVersion || 'v1',
        input: currentInput,
        system_instruction: SYSTEM_INSTRUCTION,
        tools: buildToolDeclarations(Boolean(state.settings.searchGrounding)),
        generation_config: Object.keys(generationConfig).length > 0 ? generationConfig : undefined,
        previous_interaction_id: currentInteractionId,
        stream: true
      };

      await streamInteraction({
        payload,
        signal,
        onEvent: (event) => {
          const type = event.event_type;

          if (type === 'interaction.created' && event.interaction?.id) {
            completedInteractionId = event.interaction.id;
          } else if (type === 'step.start') {
            const step = event.step || {};
            if (step.type === 'function_call') {
              const callObj = {
                id: step.id || `call_${Date.now()}_${event.index}`,
                name: step.name || 'tool',
                argsStr: '',
                initialArgs: step.arguments && Object.keys(step.arguments).length > 0 ? step.arguments : null,
                target: '',
                status: 'running',
                summary: 'Running...'
              };
              pendingCallsByIndex.set(event.index, callObj);
              assistantMsg.toolCalls.push(callObj);
              emit('chat:change', proj.messages);
            } else if (step.type === 'google_search_call') {
              const searchObj = {
                id: step.id || `search_${event.index}`,
                name: 'google_search',
                target: 'Searching web...',
                status: 'running',
                summary: ''
              };
              pendingCallsByIndex.set(event.index, searchObj);
              assistantMsg.toolCalls.push(searchObj);
              emit('chat:change', proj.messages);
            }
          } else if (type === 'step.delta') {
            const delta = event.delta || {};
            if (delta.type === 'thought_summary') {
              const t = delta.content?.text || delta.text || '';
              if (t) {
                assistantMsg.thought += t;
                emit('chat:change', proj.messages);
              }
            } else if (delta.type === 'text') {
              if (delta.text) {
                assistantMsg.text += delta.text;
                emit('chat:change', proj.messages);
              }
            } else if (delta.type === 'arguments_delta') {
              const callObj = pendingCallsByIndex.get(event.index);
              if (callObj && typeof delta.arguments === 'string') {
                callObj.argsStr += delta.arguments;
              }
            } else if (delta.type === 'google_search_call') {
              const searchObj = pendingCallsByIndex.get(event.index);
              const q = delta.arguments?.queries?.[0];
              if (searchObj && q) {
                searchObj.target = q;
                searchObj.status = 'done';
                searchObj.summary = 'Grounded';
                emit('chat:change', proj.messages);
              }
            }
          } else if (type === 'interaction.completed') {
            if (event.interaction?.id) {
              completedInteractionId = event.interaction.id;
            }
            if (event.interaction?.status) {
              completedStatus = event.interaction.status;
            }
            if (event.interaction?.usage) {
              totalTokensAccum = event.interaction.usage;
            }
          } else if (type === 'error' || event.error) {
            throw new Error(event.error?.message || event.message || 'Stream error from Gemini');
          }
        }
      });

      if (completedInteractionId) {
        currentInteractionId = completedInteractionId;
        proj.previousInteractionId = completedInteractionId;
      }

      // Collect function calls that need local workspace execution
      const functionCalls = Array.from(pendingCallsByIndex.values()).filter(
        (c) => c.name !== 'google_search'
      );

      if (functionCalls.length === 0 || completedStatus === 'completed') {
        break;
      }

      // Execute workspace tools and prepare function_result blocks for next turn
      const functionResults = [];
      let mutatedWorkspace = false;

      for (const call of functionCalls) {
        let parsedArgs = call.initialArgs || {};
        if (call.argsStr) {
          try {
            parsedArgs = JSON.parse(call.argsStr);
          } catch {
            parsedArgs = call.initialArgs || {};
          }
        }

        call.target = parsedArgs.path || parsedArgs.query || '';
        const result = executeWorkspaceTool(call.name, parsedArgs);
        call.status = result.ok ? 'done' : 'error';
        call.summary = result.ok
          ? call.name === 'write_file'
            ? `${result.lines} lines`
            : call.name === 'list_files'
              ? `${result.files.length} files`
              : call.name === 'search_files'
                ? `${result.matches.length} hits`
                : 'Done'
          : 'Failed';

        if (['write_file', 'patch_file', 'delete_file'].includes(call.name) && result.ok) {
          mutatedWorkspace = true;
        }

        functionResults.push({
          type: 'function_result',
          name: call.name,
          call_id: call.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result) }]
          }
        });
      }

      if (mutatedWorkspace && onWorkspaceUpdated) {
        onWorkspaceUpdated();
      }
      emit('chat:change', proj.messages);

      currentInput = functionResults;
    }

    assistantMsg.usage = totalTokensAccum;
  } catch (err) {
    if (err.name === 'AbortError') {
      assistantMsg.text += (assistantMsg.text ? '\n\n' : '') + '_Generation stopped by user._';
    } else {
      assistantMsg.error = err.message || 'Failed to communicate with Gemini API.';
    }
  } finally {
    assistantMsg.streaming = false;
    state.isGenerating = false;
    activeAbortController = null;
    saveProjects();
    emit('chat:change', proj.messages);
    emit('agent:status', { isGenerating: false });
  }
}

/**
 * Interactive local demo run so visitors without an API key yet can experience
 * Aether's agentic workflow (thinking -> tool calls -> live code edit -> live preview).
 */
export async function runInteractiveDemo({ onWorkspaceUpdated } = {}) {
  if (state.isGenerating) return;
  const proj = getActiveProject();
  state.isGenerating = true;
  emit('agent:status', { isGenerating: true });

  const userMsg = {
    id: `msg_${Date.now()}_du`,
    role: 'user',
    text: 'Build a sleek interactive Pomodoro Focus Timer with session tracking and keyboard shortcuts.',
    createdAt: Date.now()
  };

  const assistantMsg = {
    id: `msg_${Date.now()}_da`,
    role: 'assistant',
    model: 'Interactive Demo',
    thought: '',
    text: '',
    toolCalls: [],
    usage: null,
    error: null,
    streaming: true,
    createdAt: Date.now()
  };

  proj.messages.push(userMsg, assistantMsg);
  emit('chat:change', proj.messages);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  assistantMsg.thought = 'Planning a responsive Pomodoro Focus Timer with Focus / Short Break / Long Break modes, circular SVG progress ring, Spacebar toggle, and completed session counter...';
  emit('chat:change', proj.messages);
  await wait(450);

  const demoFiles = {
    'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Aether Focus Timer</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="timer-shell">
    <div class="mode-tabs" role="tablist">
      <button class="mode-btn active" data-mins="25">Focus · 25m</button>
      <button class="mode-btn" data-mins="5">Short · 5m</button>
      <button class="mode-btn" data-mins="15">Long · 15m</button>
    </div>

    <div class="ring-wrap">
      <svg class="progress-ring" viewBox="0 0 220 220" width="220" height="220">
        <circle class="ring-bg" cx="110" cy="110" r="96" />
        <circle id="ringProgress" class="ring-fg" cx="110" cy="110" r="96" />
      </svg>
      <div class="time-readout">
        <div id="clockDisplay" class="clock">25:00</div>
        <div id="stateLabel" class="state-label">Ready to focus</div>
      </div>
    </div>

    <div class="controls">
      <button id="btnStartPause" class="btn-primary">Start Session</button>
      <button id="btnReset" class="btn-secondary">Reset</button>
    </div>

    <div class="footer-stats">
      <span>Completed today: <strong id="sessionCount">0</strong></span>
      <span>Shortcut: <kbd>Space</kbd></span>
    </div>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
    'styles.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #0d1015;
  color: #f1f5f9;
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
}
.timer-shell {
  width: min(380px, 92vw);
  padding: 28px 24px;
  border-radius: 18px;
  background: #151921;
  border: 1px solid rgba(255,255,255,0.09);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
}
.mode-tabs {
  display: flex;
  gap: 6px;
  padding: 4px;
  border-radius: 10px;
  background: #0d1015;
  border: 1px solid rgba(255,255,255,0.07);
}
.mode-btn {
  border: none;
  background: transparent;
  color: #94a3b8;
  font-size: 12.5px;
  font-weight: 500;
  padding: 7px 11px;
  border-radius: 7px;
  cursor: pointer;
}
.mode-btn.active {
  background: #1f2632;
  color: #f8fafc;
}
.ring-wrap { position: relative; width: 220px; height: 220px; display: grid; place-items: center; }
.progress-ring { transform: rotate(-90deg); }
.ring-bg { fill: none; stroke: rgba(255,255,255,0.08); stroke-width: 8; }
.ring-fg { fill: none; stroke: #10b981; stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset 0.35s ease; }
.time-readout { position: absolute; text-align: center; }
.clock { font-size: 46px; font-weight: 700; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; }
.state-label { font-size: 12.5px; color: #94a3b8; margin-top: 2px; }
.controls { display: flex; gap: 10px; width: 100%; }
.controls button { flex: 1; padding: 11px 14px; border-radius: 9px; font: inherit; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
.btn-primary { background: #10b981; color: #041d15; }
.btn-secondary { background: #1c222d; color: #e2e8f0; border-color: rgba(255,255,255,0.09); }
.footer-stats { width: 100%; display: flex; justify-content: space-between; font-size: 12px; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 14px; }
kbd { padding: 2px 6px; border-radius: 4px; background: #0d1015; border: 1px solid rgba(255,255,255,0.14); color: #e2e8f0; font-size: 11px; }
`,
    'app.js': `const ring = document.getElementById('ringProgress');
const clockEl = document.getElementById('clockDisplay');
const stateEl = document.getElementById('stateLabel');
const btnStart = document.getElementById('btnStartPause');
const sessionEl = document.getElementById('sessionCount');

const CIRCUMFERENCE = 2 * Math.PI * 96;
ring.style.strokeDasharray = CIRCUMFERENCE;

let totalSeconds = 25 * 60;
let remaining = totalSeconds;
let running = false;
let timerId = null;
let sessions = 0;

function render() {
  const m = String(Math.floor(remaining / 60)).padStart(2, '0');
  const s = String(remaining % 60).padStart(2, '0');
  clockEl.textContent = \`\${m}:\${s}\`;
  const ratio = 1 - remaining / totalSeconds;
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - ratio));
  btnStart.textContent = running ? 'Pause' : 'Start Session';
  stateEl.textContent = running ? 'Focus in progress' : 'Ready to focus';
}

function toggle() {
  running = !running;
  if (running) {
    timerId = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(timerId);
        running = false;
        sessions += 1;
        sessionEl.textContent = String(sessions);
        remaining = totalSeconds;
        console.log('Focus session completed! Total:', sessions);
      }
      render();
    }, 1000);
  } else {
    clearInterval(timerId);
  }
  render();
}

btnStart.addEventListener('click', toggle);
document.getElementById('btnReset').addEventListener('click', () => {
  clearInterval(timerId);
  running = false;
  remaining = totalSeconds;
  render();
});

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    clearInterval(timerId);
    running = false;
    totalSeconds = Number(btn.dataset.mins) * 60;
    remaining = totalSeconds;
    render();
  });
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    toggle();
  }
});

render();
`
  };

  for (const [path, content] of Object.entries(demoFiles)) {
    const call = {
      id: `demo_${path}`,
      name: 'write_file',
      target: path,
      status: 'running',
      summary: 'Writing...'
    };
    assistantMsg.toolCalls.push(call);
    emit('chat:change', proj.messages);
    await wait(320);

    upsertFile(path, content, { select: path === 'index.html', source: 'agent' });
    call.status = 'done';
    call.summary = `${content.split('\n').length} lines`;
    if (onWorkspaceUpdated) onWorkspaceUpdated();
    emit('chat:change', proj.messages);
  }

  assistantMsg.text =
    'Built the **Aether Focus Timer** across `index.html`, `styles.css`, and `app.js`.\n\n' +
    '- Switch between **Focus (25m)**, **Short Break (5m)**, and **Long Break (15m)** modes.\n' +
    '- Press **Spacebar** or click **Start Session** to animate the SVG ring and track completed sessions.\n\n' +
    'Add your **Gemini API Key** in Settings to run custom prompts with `gemini-helium`, `gemini-4-neon`, or `gemini-4-carbon`.';
  assistantMsg.streaming = false;
  state.isGenerating = false;
  saveProjects();
  emit('chat:change', proj.messages);
  emit('agent:status', { isGenerating: false });
}
