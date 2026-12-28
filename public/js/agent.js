import {
  addRequestLog,
  deleteFile,
  emit,
  getActiveConversation,
  getActiveProject,
  hasConfiguredGeminiKey,
  saveProjects,
  state,
  upsertFile
} from './state.js';

const MAX_AGENT_STEPS = 10;

const SYSTEM_INSTRUCTION_AGENT = `You are Flux, an autonomous AI coding agent inside the Flux workspace (an Antigravity-inspired AI engineering studio).
You have live workspace tools to inspect, create, update, patch, search, and delete files in the user's project, and every change immediately hot-reloads in the Live Preview drawer.

Guidelines:
- For coding, UI, or web app requests, inspect existing files with list_files or read_file when relevant, then apply clean, complete, production-ready changes using write_file or patch_file rather than only pasting code in chat.
- For casual conversation, questions, explanations, or brainstorming, respond directly and concisely without unnecessary file edits.
- Build modern, responsive, refined HTML/CSS/Vanilla JS apps with clean typography, crisp hierarchy, and smooth interactions. Keep stylesheet/script references relative (href="styles.css", src="app.js").
- If the user writes in Sinhala or Singlish, reply warmly in matching Singlish/English while writing clean, idiomatic code.
- Keep your final summary concise and clearly mention the files you created or updated.`;

const SYSTEM_INSTRUCTION_CHAT = `You are Flux, a sharp, helpful AI assistant powered by Google Gemini. Answer concisely, accurately, and clearly. Match Sinhala/Singlish if the user writes in Sinhala or Singlish.`;

const SYSTEM_INSTRUCTION_PLAN = `You are Flux in Plan Only mode. You may inspect workspace files using list_files, read_file, and search_files, but do NOT modify files yet. Present a clear, concise implementation plan and wait for the user's go-ahead.`;

function buildToolDeclarations({ envMode, execMode, includeGoogleSearch }) {
  if (envMode === 'Chat') {
    return includeGoogleSearch ? [{ type: 'google_search' }] : [];
  }

  const readOnlyTools = [
    {
      type: 'function',
      name: 'list_files',
      description: 'List all files currently in the active Flux project workspace.',
      parameters: { type: 'object', properties: {} }
    },
    {
      type: 'function',
      name: 'read_file',
      description: 'Read the full text contents of a file in the active workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path (e.g. index.html)' }
        },
        required: ['path']
      }
    },
    {
      type: 'function',
      name: 'search_files',
      description: 'Search across workspace files for a case-insensitive text substring.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search text' }
        },
        required: ['query']
      }
    }
  ];

  const writeTools = [
    {
      type: 'function',
      name: 'write_file',
      description: 'Create a new file or completely overwrite an existing file in the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path (e.g. index.html, styles.css, app.js)' },
          content: { type: 'string', description: 'Full file content to write' }
        },
        required: ['path', 'content']
      }
    },
    {
      type: 'function',
      name: 'patch_file',
      description: 'Replace an exact target snippet inside an existing file with replacement text.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path to edit' },
          target: { type: 'string', description: 'Exact substring to replace' },
          replacement: { type: 'string', description: 'Replacement text' }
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
    }
  ];

  const tools = execMode === 'Plan' ? [...readOnlyTools] : [...readOnlyTools, ...writeTools];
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
      return { ok: false, error: `Target snippet not found in ${clean}.` };
    }
    upsertFile(clean, existing.replace(target, replacement), { select: true, source: 'agent' });
    return { ok: true, path: clean, replaced: true };
  }

  if (name === 'delete_file') {
    const clean = String(args.path || '').replace(/^\/+/, '').trim();
    if (!(clean in proj.files)) return { ok: false, error: `File not found: ${clean}` };
    deleteFile(clean);
    return { ok: true, deleted: clean };
  }

  if (name === 'search_files') {
    const query = String(args.query || '').toLowerCase();
    const matches = [];
    for (const [path, content] of Object.entries(proj.files)) {
      String(content || '')
        .split('\n')
        .forEach((line, idx) => {
          if (line.toLowerCase().includes(query)) {
            matches.push({ path, line: idx + 1, text: line.trim().slice(0, 140) });
          }
        });
    }
    return { ok: true, query: args.query, matches: matches.slice(0, 40) };
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}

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
        onEvent(JSON.parse(rawData));
      } catch {
        // Ignore partial chunk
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

function makeConversationTitle(prompt) {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  return cleaned.length > 32 ? `${cleaned.slice(0, 32)}...` : cleaned || 'Conversation';
}

export async function runAgentPrompt(userPrompt, { onWorkspaceUpdated, onAutoOpenPreview } = {}) {
  const prompt = String(userPrompt || '').trim();
  if (!prompt || state.isGenerating) return;

  if (!hasConfiguredGeminiKey()) {
    emit('agent:missing-key');
    return;
  }

  const proj = getActiveProject();
  const conv = getActiveConversation();

  if (conv.messages.length === 0) {
    conv.title = makeConversationTitle(prompt);
  }
  conv.updatedAt = Date.now();
  proj.updatedAt = Date.now();

  state.isGenerating = true;
  emit('agent:status', { isGenerating: true });

  const mentionedFiles = [...state.attachedFiles];
  state.attachedFiles = [];
  emit('attachments:change');

  const userMsg = {
    id: `msg_${Date.now()}_u`,
    role: 'user',
    text: prompt,
    attachments: mentionedFiles,
    createdAt: Date.now()
  };

  const assistantMsg = {
    id: `msg_${Date.now()}_a`,
    role: 'assistant',
    model: state.settings.model,
    thought: '',
    text: '',
    toolCalls: [],
    modifiedFiles: [],
    usage: null,
    error: null,
    streaming: true,
    createdAt: Date.now()
  };

  conv.messages.push(userMsg, assistantMsg);
  saveProjects();
  emit('projects:list', state.projects);
  emit('chat:change', conv.messages);

  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;

  const envMode = state.settings.envMode || 'Remote';
  const execMode = state.settings.execMode || 'Turbo';
  const defaultInstruction =
    envMode === 'Chat'
      ? SYSTEM_INSTRUCTION_CHAT
      : execMode === 'Plan'
        ? SYSTEM_INSTRUCTION_PLAN
        : SYSTEM_INSTRUCTION_AGENT;
  const systemInstruction = state.settings.customSystemPrompt?.trim() || defaultInstruction;
  const maxSteps = Math.max(1, Math.min(15, Number(state.settings.maxAgentSteps) || MAX_AGENT_STEPS));
  const requestStartedAt = Date.now();

  let contextualInput = prompt;
  if (envMode !== 'Chat') {
    const fileKeys = Object.keys(proj.files);
    const fileListSummary = fileKeys.length > 0 ? fileKeys.join(', ') : '(empty workspace — no files yet)';
    const folderNote = proj.localFolderName ? ` | Local PC Folder: "${proj.localFolderName}" (files written here save directly to user disk)` : '';
    let attachedSnippet = '';
    for (const f of mentionedFiles) {
      if (f in proj.files) {
        attachedSnippet += `\n\n--- Mentioned file: ${f} ---\n${proj.files[f].slice(0, 6000)}`;
      }
    }
    contextualInput = `[Project: "${proj.name}"${folderNote} | Files: ${fileListSummary}]${attachedSnippet}\n\n${prompt}`;
  }

  let currentInput = contextualInput;
  let currentInteractionId = conv.previousInteractionId || undefined;
  let totalTokensAccum = null;
  let anyFileModified = false;

  const extractStepText = (contentArr) => {
    if (!Array.isArray(contentArr)) return '';
    return contentArr
      .filter((c) => c && (c.type === 'text' || typeof c.text === 'string'))
      .map((c) => c.text || '')
      .join('');
  };

  try {
    const tools = buildToolDeclarations({
      envMode,
      execMode,
      includeGoogleSearch: Boolean(state.settings.searchGrounding)
    });

    for (let stepTurn = 0; stepTurn < maxSteps; stepTurn++) {
      const pendingCallsByIndex = new Map();
      let completedInteractionId = null;
      let completedStatus = 'completed';
      let turnTextReceived = false;

      const generationConfig = {};
      if (state.settings.thinkingSummaries) {
        generationConfig.thinking_summaries = 'auto';
      }
      if (state.settings.thinkingEffort) {
        generationConfig.thinking_level = state.settings.thinkingEffort;
      }

      const payload = {
        model: state.settings.model,
        apiVersion: state.settings.apiVersion || 'v1',
        input: currentInput,
        system_instruction: systemInstruction,
        tools: tools.length > 0 ? tools : undefined,
        generation_config: Object.keys(generationConfig).length > 0 ? generationConfig : undefined,
        previous_interaction_id: currentInteractionId,
        stream: true
      };

      await streamInteraction({
        payload,
        signal,
        onEvent: (event) => {
          const type = event.event_type;

          if ((type === 'interaction.created' || type === 'interaction.start') && (event.interaction?.id || event.id)) {
            completedInteractionId = event.interaction?.id || event.id;
          } else if (type === 'step.start') {
            const step = event.step || {};
            if (step.type === 'model_output') {
              const initialText = extractStepText(step.content);
              if (initialText) {
                turnTextReceived = true;
                assistantMsg.text += initialText;
                emit('chat:change', conv.messages);
              }
            } else if (step.type === 'thought') {
              const initialThought =
                (typeof step.summary === 'string' ? step.summary : '') ||
                extractStepText(step.summary) ||
                extractStepText(step.content);
              if (initialThought) {
                assistantMsg.thought += initialThought;
                emit('chat:change', conv.messages);
              }
            } else if (step.type === 'function_call') {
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
              emit('chat:change', conv.messages);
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
              emit('chat:change', conv.messages);
            }
          } else if (type === 'step.delta' || type === 'content.delta') {
            const delta = event.delta || {};
            if (delta.type === 'thought_summary') {
              const t = delta.content?.text || delta.text || '';
              if (t) {
                assistantMsg.thought += t;
                emit('chat:change', conv.messages);
              }
            } else if (delta.type === 'text') {
              const chunk = delta.text || delta.content?.text || '';
              if (chunk) {
                turnTextReceived = true;
                assistantMsg.text += chunk;
                emit('chat:change', conv.messages);
              }
            } else if (delta.type === 'arguments_delta') {
              const callObj = pendingCallsByIndex.get(event.index);
              if (callObj && typeof delta.arguments === 'string') {
                callObj.argsStr += delta.arguments;
              }
            } else if (delta.type === 'function_call') {
              const callObj = pendingCallsByIndex.get(event.index);
              if (callObj && delta.arguments && typeof delta.arguments === 'object') {
                callObj.initialArgs = delta.arguments;
              }
            } else if (delta.type === 'google_search_call') {
              const searchObj = pendingCallsByIndex.get(event.index);
              const q = delta.arguments?.queries?.[0];
              if (searchObj && q) {
                searchObj.target = q;
                searchObj.status = 'done';
                searchObj.summary = 'Grounded';
                emit('chat:change', conv.messages);
              }
            }
          } else if (type === 'interaction.completed' || type === 'interaction.complete') {
            const inter = event.interaction || event;
            if (inter?.id) completedInteractionId = inter.id;
            if (inter?.status) completedStatus = inter.status;
            if (inter?.usage) totalTokensAccum = inter.usage;

            // Fallback: if model output text arrived only in completed interaction payload
            if (!turnTextReceived) {
              let fallbackText = '';
              if (typeof inter?.output_text === 'string' && inter.output_text) {
                fallbackText = inter.output_text;
              } else if (Array.isArray(inter?.steps)) {
                fallbackText = inter.steps
                  .filter((s) => s?.type === 'model_output')
                  .map((s) => extractStepText(s.content))
                  .join('');
              } else if (Array.isArray(inter?.outputs)) {
                fallbackText = extractStepText(inter.outputs);
              }
              if (fallbackText) {
                turnTextReceived = true;
                assistantMsg.text += fallbackText;
                emit('chat:change', conv.messages);
              }
            }
          } else if (type === 'error' || event.error) {
            throw new Error(event.error?.message || event.message || 'Stream error from Gemini');
          }
        }
      });

      if (completedInteractionId) {
        currentInteractionId = completedInteractionId;
        conv.previousInteractionId = completedInteractionId;
      }

      const functionCalls = Array.from(pendingCallsByIndex.values()).filter(
        (c) => c.name !== 'google_search'
      );

      if (functionCalls.length === 0 || completedStatus === 'completed') {
        break;
      }

      const functionResults = [];
      let mutatedTurn = false;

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
          mutatedTurn = true;
          anyFileModified = true;
          if (call.target && !assistantMsg.modifiedFiles.includes(call.target)) {
            assistantMsg.modifiedFiles.push(call.target);
          }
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

      if (mutatedTurn && onWorkspaceUpdated) {
        onWorkspaceUpdated();
      }
      emit('chat:change', conv.messages);

      currentInput = functionResults;
    }

    assistantMsg.usage = totalTokensAccum;
    if (anyFileModified && execMode === 'Turbo' && onAutoOpenPreview) {
      onAutoOpenPreview();
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      assistantMsg.text += (assistantMsg.text ? '\n\n' : '') + '_Stopped by user._';
    } else {
      assistantMsg.error = err.message || 'Failed to communicate with Gemini API.';
    }
  } finally {
    addRequestLog({
      model: state.settings.model,
      mode: `${envMode}/${execMode}`,
      prompt: prompt.slice(0, 120),
      tokens: assistantMsg.usage?.total_tokens || 0,
      latencyMs: Date.now() - requestStartedAt,
      toolsCount: assistantMsg.toolCalls.length,
      ok: !assistantMsg.error,
      error: assistantMsg.error
    });
    assistantMsg.streaming = false;
    conv.updatedAt = Date.now();
    state.isGenerating = false;
    activeAbortController = null;
    saveProjects();
    emit('chat:change', conv.messages);
    emit('projects:list', state.projects);
    emit('agent:status', { isGenerating: false });
  }
}

/**
 * Interactive local demo triggered via `/demo` command.
 */
export async function runInteractiveDemo({ onWorkspaceUpdated, onAutoOpenPreview } = {}) {
  if (state.isGenerating) return;
  const proj = getActiveProject();
  const conv = getActiveConversation();

  if (conv.messages.length === 0) {
    conv.title = 'Build Focus Timer App';
  }
  state.isGenerating = true;
  emit('agent:status', { isGenerating: true });

  const userMsg = {
    id: `msg_${Date.now()}_du`,
    role: 'user',
    text: 'Build a sleek interactive Pomodoro Focus Timer with session tracking and Spacebar shortcut.',
    createdAt: Date.now()
  };

  const assistantMsg = {
    id: `msg_${Date.now()}_da`,
    role: 'assistant',
    model: 'Flux Demo',
    thought: '',
    text: '',
    toolCalls: [],
    modifiedFiles: [],
    usage: null,
    error: null,
    streaming: true,
    createdAt: Date.now()
  };

  conv.messages.push(userMsg, assistantMsg);
  emit('projects:list', state.projects);
  emit('chat:change', conv.messages);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  assistantMsg.thought = 'Designing a minimalist Focus Timer with circular SVG ring, 25m / 5m / 15m presets, Spacebar shortcut, and completed session counter...';
  emit('chat:change', conv.messages);
  await wait(420);

  const demoFiles = {
    'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Flux Focus Timer</title>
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
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #07080a; color: #eceff4; font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; }
.timer-shell { width: min(380px, 92vw); padding: 28px 24px; border-radius: 18px; background: #111317; border: 1px solid rgba(255,255,255,0.09); display: flex; flex-direction: column; align-items: center; gap: 22px; }
.mode-tabs { display: flex; gap: 6px; padding: 4px; border-radius: 10px; background: #07080a; border: 1px solid rgba(255,255,255,0.07); }
.mode-btn { border: none; background: transparent; color: #9aa0ab; font-size: 12.5px; font-weight: 500; padding: 7px 11px; border-radius: 7px; cursor: pointer; }
.mode-btn.active { background: #1d2129; color: #f8fafc; }
.ring-wrap { position: relative; width: 220px; height: 220px; display: grid; place-items: center; }
.progress-ring { transform: rotate(-90deg); }
.ring-bg { fill: none; stroke: rgba(255,255,255,0.08); stroke-width: 8; }
.ring-fg { fill: none; stroke: #10b981; stroke-width: 8; stroke-linecap: round; transition: stroke-dashoffset 0.35s ease; }
.time-readout { position: absolute; text-align: center; }
.clock { font-size: 46px; font-weight: 700; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; }
.state-label { font-size: 12.5px; color: #9aa0ab; margin-top: 2px; }
.controls { display: flex; gap: 10px; width: 100%; }
.controls button { flex: 1; padding: 11px 14px; border-radius: 9px; font: inherit; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
.btn-primary { background: #10b981; color: #041d15; }
.btn-secondary { background: #1b1f27; color: #e2e8f0; border-color: rgba(255,255,255,0.09); }
.footer-stats { width: 100%; display: flex; justify-content: space-between; font-size: 12px; color: #9aa0ab; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 14px; }
kbd { padding: 2px 6px; border-radius: 4px; background: #07080a; border: 1px solid rgba(255,255,255,0.14); color: #e2e8f0; font-size: 11px; }
`,
    'app.js': `const ring = document.getElementById('ringProgress');
const clockEl = document.getElementById('clockDisplay');
const stateEl = document.getElementById('stateLabel');
const btnStart = document.getElementById('btnStartPause');
const sessionEl = document.getElementById('sessionCount');
const CIRCUMFERENCE = 2 * Math.PI * 96;
ring.style.strokeDasharray = CIRCUMFERENCE;
let totalSeconds = 25 * 60, remaining = totalSeconds, running = false, timerId = null, sessions = 0;

function render() {
  const m = String(Math.floor(remaining / 60)).padStart(2, '0');
  const s = String(remaining % 60).padStart(2, '0');
  clockEl.textContent = \`\${m}:\${s}\`;
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (remaining / totalSeconds));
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
      }
      render();
    }, 1000);
  } else {
    clearInterval(timerId);
  }
  render();
}

btnStart.addEventListener('click', toggle);
document.getElementById('btnReset').addEventListener('click', () => { clearInterval(timerId); running = false; remaining = totalSeconds; render(); });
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
window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); toggle(); } });
render();
`
  };

  for (const [path, content] of Object.entries(demoFiles)) {
    const call = { id: `demo_${path}`, name: 'write_file', target: path, status: 'running', summary: 'Writing...' };
    assistantMsg.toolCalls.push(call);
    emit('chat:change', conv.messages);
    await wait(280);
    upsertFile(path, content, { select: path === 'index.html', source: 'agent' });
    call.status = 'done';
    call.summary = `${content.split('\n').length} lines`;
    assistantMsg.modifiedFiles.push(path);
    if (onWorkspaceUpdated) onWorkspaceUpdated();
    emit('chat:change', conv.messages);
  }

  assistantMsg.text = 'Built the **Flux Focus Timer** across `index.html`, `styles.css`, and `app.js`. Use the card above or the top-right workspace button to inspect the live preview and source code.';
  assistantMsg.streaming = false;
  conv.updatedAt = Date.now();
  proj.updatedAt = Date.now();
  state.isGenerating = false;
  saveProjects();
  emit('chat:change', conv.messages);
  emit('projects:list', state.projects);
  emit('agent:status', { isGenerating: false });
  if (onAutoOpenPreview) onAutoOpenPreview();
}
