import {
  getActiveProject,
  hasConfiguredGeminiKey,
  setActiveFile,
  state
} from './state.js';

const STARTER_PROMPTS = [
  'Redesign the workspace into a sleek SaaS pricing calculator with monthly/annual toggle',
  'Build a responsive weather & clock dashboard with live ticking time and theme switcher',
  'Create a smooth HTML5 Canvas Snake arcade game with high-score tracking',
  'Add a dark/light toggle and smooth entrance animations to the current app'
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Safe minimal Markdown renderer for assistant replies.
 */
function renderMarkdown(md) {
  const escaped = escapeHtml(md);
  const codeBlocks = [];

  let text = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, body) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code class="lang-${lang}">${body.trimEnd()}</code></pre>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Headings
  text = text
    .replace(/^### (.+)$/gm, '<h4>$1</h4>')
    .replace(/^## (.+)$/gm, '<h3>$1</h3>');

  // Inline formatting
  text = text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/_([^_]+)_/g, '<em>$1</em>');

  // Bullet lists
  const lines = text.split('\n');
  const out = [];
  let inList = false;

  for (const line of lines) {
    const liMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (liMatch) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${liMatch[1]}</li>`);
    } else {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      if (line.trim() === '') {
        out.push('');
      } else if (/^<(h3|h4|pre)/.test(line) || line.includes('\u0000CODE')) {
        out.push(line);
      } else {
        out.push(`<p>${line}</p>`);
      }
    }
  }
  if (inList) out.push('</ul>');

  return out
    .join('\n')
    .replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)]);
}

export function initChatUI({ onSubmitPrompt, onOpenSettings, onRunDemo }) {
  const chatMessages = document.getElementById('chatMessages');
  const chatForm = document.getElementById('chatForm');
  const chatInput = document.getElementById('chatInput');
  const btnSendPrompt = document.getElementById('btnSendPrompt');
  const btnStopAgent = document.getElementById('btnStopAgent');

  function renderEmptyState() {
    const keyReady = hasConfiguredGeminiKey();
    const wrap = document.createElement('div');
    wrap.className = 'empty-agent-state';

    wrap.innerHTML = `
      <div>
        <h2 class="empty-agent-title">Build anything with Aether</h2>
        <p class="empty-agent-desc">
          Describe a feature, layout, or full app. Aether reads your files, edits multiple files autonomously, and updates the live preview in real time.
        </p>
      </div>
    `;

    if (!keyReady) {
      const card = document.createElement('div');
      card.className = 'key-setup-card';
      card.innerHTML = `
        <p><strong>Connect your Gemini API Key</strong> to run live prompts with Gemini Helium, 4 Neon, or 4 Carbon — or try the built-in interactive demo right away.</p>
        <div class="key-setup-actions">
          <button type="button" class="btn btn-primary btn-xs" id="btnEmptyOpenSettings">Add Gemini API Key</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnEmptyRunDemo">Try Interactive Demo</button>
        </div>
      `;
      card.querySelector('#btnEmptyOpenSettings').addEventListener('click', onOpenSettings);
      card.querySelector('#btnEmptyRunDemo').addEventListener('click', onRunDemo);
      wrap.appendChild(card);
    }

    const promptsBox = document.createElement('div');
    promptsBox.className = 'quick-prompts';
    for (const p of STARTER_PROMPTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-prompt-btn';
      btn.innerHTML = `<span></span><span class="quick-prompt-arrow">→</span>`;
      btn.querySelector('span').textContent = p;
      btn.addEventListener('click', () => {
        if (!hasConfiguredGeminiKey()) {
          chatInput.value = p;
          onOpenSettings();
        } else {
          onSubmitPrompt(p);
        }
      });
      promptsBox.appendChild(btn);
    }
    wrap.appendChild(promptsBox);
    chatMessages.appendChild(wrap);
  }

  function renderMessages() {
    const proj = getActiveProject();
    const wasNearBottom =
      chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 80;

    chatMessages.innerHTML = '';

    if (!proj.messages || proj.messages.length === 0) {
      renderEmptyState();
      return;
    }

    for (const msg of proj.messages) {
      const item = document.createElement('div');
      item.className = 'msg-item';

      if (msg.role === 'user') {
        const bubble = document.createElement('div');
        bubble.className = 'msg-user';
        bubble.textContent = msg.text;
        item.appendChild(bubble);
      } else {
        const box = document.createElement('div');
        box.className = 'msg-assistant';

        const header = document.createElement('div');
        header.className = 'msg-assistant-header';
        header.innerHTML = `
          <span class="msg-assistant-badge">
            <span class="msg-assistant-dot${msg.streaming ? ' streaming' : ''}"></span>
            <span>Aether · ${escapeHtml(msg.model || 'Gemini')}</span>
          </span>
        `;
        box.appendChild(header);

        if (msg.thought) {
          const details = document.createElement('details');
          details.className = 'thought-block';
          if (msg.streaming && !msg.text) details.open = true;
          details.innerHTML = `
            <summary>Reasoning summary</summary>
            <div class="thought-content"></div>
          `;
          details.querySelector('.thought-content').textContent = msg.thought;
          box.appendChild(details);
        }

        if (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
          const toolsList = document.createElement('div');
          toolsList.className = 'tool-steps';

          for (const call of msg.toolCalls) {
            const card = document.createElement('div');
            card.className = 'tool-card';

            const left = document.createElement('div');
            left.className = 'tool-card-left';

            const icon = document.createElement('span');
            icon.className = `tool-status-icon ${call.status || 'done'}`;
            icon.textContent = call.status === 'running' ? '●' : call.status === 'error' ? '!' : '✓';

            const nameSpan = document.createElement('span');
            nameSpan.className = 'tool-name';
            nameSpan.textContent = call.name;

            left.appendChild(icon);
            left.appendChild(nameSpan);

            if (call.target) {
              const targetBtn = document.createElement('button');
              targetBtn.type = 'button';
              targetBtn.className = 'tool-target';
              targetBtn.textContent = call.target;
              targetBtn.addEventListener('click', () => {
                if (call.target in proj.files) {
                  setActiveFile(call.target);
                }
              });
              left.appendChild(targetBtn);
            }

            const summary = document.createElement('span');
            summary.className = 'tool-summary';
            summary.textContent = call.summary || '';

            card.appendChild(left);
            card.appendChild(summary);
            toolsList.appendChild(card);
          }

          box.appendChild(toolsList);
        }

        if (msg.text) {
          const md = document.createElement('div');
          md.className = 'msg-markdown';
          md.innerHTML = renderMarkdown(msg.text);
          box.appendChild(md);
        } else if (msg.streaming && !msg.thought && (!msg.toolCalls || msg.toolCalls.length === 0)) {
          const thinking = document.createElement('div');
          thinking.className = 'msg-markdown';
          thinking.innerHTML = '<p style="color:var(--text-muted)">Connecting to Gemini Interactions API...</p>';
          box.appendChild(thinking);
        }

        if (msg.error) {
          const errBox = document.createElement('div');
          errBox.className = 'msg-error-box';
          errBox.textContent = msg.error;
          box.appendChild(errBox);
        }

        if (msg.usage?.total_tokens) {
          const usage = document.createElement('div');
          usage.className = 'msg-usage';
          const thoughtPart = msg.usage.total_thought_tokens
            ? ` · ${msg.usage.total_thought_tokens} thought`
            : '';
          usage.textContent = `${msg.usage.total_tokens} tokens (${msg.usage.total_input_tokens || 0} in / ${msg.usage.total_output_tokens || 0} out${thoughtPart})`;
          box.appendChild(usage);
        }

        item.appendChild(box);
      }

      chatMessages.appendChild(item);
    }

    if (wasNearBottom) {
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  }

  function updateComposerState() {
    const busy = state.isGenerating;
    btnSendPrompt.disabled = busy;
    btnStopAgent.classList.toggle('hidden', !busy);
  }

  function autoResizeTextarea() {
    chatInput.style.height = 'auto';
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 150)}px`;
  }

  chatInput.addEventListener('input', autoResizeTextarea);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = chatInput.value.trim();
    if (!val || state.isGenerating) return;
    chatInput.value = '';
    autoResizeTextarea();
    onSubmitPrompt(val);
  });

  renderMessages();
  updateComposerState();

  return { renderMessages, updateComposerState };
}
