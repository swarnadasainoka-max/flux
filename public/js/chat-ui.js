import {
  emit,
  getActiveConversation,
  getActiveProject,
  setActiveFile,
  state
} from './state.js';

const SLASH_COMMANDS = [
  { cmd: '/image', desc: 'Generate an AI image, poster, or illustration' },
  { cmd: '/logo', desc: 'Design a crisp brand logo (AI image + editable SVG)' },
  { cmd: '/video', desc: 'Generate an AI video clip with audio (Omni Flash)' },
  { cmd: '/voice', desc: 'Generate AI speech / voiceover (Gemini TTS)' },
  { cmd: '/music', desc: 'Compose an AI music track or jingle (Lyria)' },
  { cmd: '/pc', desc: 'Connect Local PC Bridge (FluxPCBridge.exe)' },
  { cmd: '/terminal', desc: 'Open Local PC Terminal tab' },
  { cmd: '/folder', desc: 'Select a real folder on your PC to build inside' },
  { cmd: '/preview', desc: 'Open Live Preview panel' },
  { cmd: '/code', desc: 'Open Code Editor panel' },
  { cmd: '/split', desc: 'Open Split Code + Preview panel' },
  { cmd: '/new', desc: 'Start a fresh conversation' },
  { cmd: '/demo', desc: 'Run interactive Focus Timer build demo' },
  { cmd: '/export', desc: 'Download project as .zip archive' },
  { cmd: '/settings', desc: 'Open Flux settings' }
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderMarkdown(md) {
  const escaped = escapeHtml(md);
  const codeBlocks = [];

  let text = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, body) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code class="lang-${lang}">${body.trimEnd()}</code></pre>`);
    return `\u0000CODE${idx}\u0000`;
  });

  text = text
    .replace(/^### (.+)$/gm, '<h4>$1</h4>')
    .replace(/^## (.+)$/gm, '<h3>$1</h3>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/_([^_]+)_/g, '<em>$1</em>');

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

export function initChatUI({
  onSubmitPrompt,
  onSlashCommand,
  onOpenWorkspaceTab,
  showToast
}) {
  const welcomeHero = document.getElementById('welcomeHero');
  const welcomeHeadline = document.getElementById('welcomeHeadline');
  const chatTimeline = document.getElementById('chatTimeline');
  const chatForm = document.getElementById('chatForm');
  const chatInput = document.getElementById('chatInput');
  const btnSendPrompt = document.getElementById('btnSendPrompt');
  const btnStopAgent = document.getElementById('btnStopAgent');
  const suggestionsBox = document.getElementById('composerSuggestions');
  const attachedRow = document.getElementById('attachedContextRow');
  const btnVoiceInput = document.getElementById('btnVoiceInput');

  let activeSuggestions = [];
  let selectedSuggestionIdx = 0;

  function updateWelcomeHeadline() {
    const name = (state.settings.displayName || '').trim();
    welcomeHeadline.textContent = name
      ? `Welcome back, ${name}. Where should we pick up?`
      : 'Welcome back. Where should we pick up?';
  }

  function readImageFileCompressed(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read image'));
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        const img = new Image();
        img.onerror = () => {
          const comma = rawUrl.indexOf(',');
          resolve({
            id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || 'pasted-image.png',
            mimeType: file.type || 'image/png',
            data: comma >= 0 ? rawUrl.slice(comma + 1) : '',
            dataUrl: rawUrl
          });
        };
        img.onload = () => {
          const maxDim = 1600;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          const outUrl = canvas.toDataURL(outMime, 0.88);
          const comma = outUrl.indexOf(',');
          resolve({
            id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || `image-${Date.now().toString().slice(-4)}.png`,
            mimeType: outMime,
            data: comma >= 0 ? outUrl.slice(comma + 1) : '',
            dataUrl: outUrl
          });
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  async function attachImageFiles(fileList) {
    const imgs = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith('image/'));
    if (imgs.length === 0) return 0;
    let added = 0;
    for (const file of imgs) {
      if (state.attachedImages.length >= 6) {
        showToast('Maximum 6 images per message.', 'error');
        break;
      }
      try {
        const processed = await readImageFileCompressed(file);
        if (processed.data) {
          state.attachedImages.push(processed);
          added += 1;
        }
      } catch {
        showToast(`Failed to attach image "${file.name || 'image'}"`, 'error');
      }
    }
    if (added > 0) {
      renderAttachedChips();
      updateComposerState();
      showToast(`Attached ${added} ${added === 1 ? 'image' : 'images'}`, 'success');
    }
    return added;
  }

  function renderAttachedChips() {
    attachedRow.innerHTML = '';
    const hasFiles = state.attachedFiles.length > 0;
    const hasImages = state.attachedImages.length > 0;
    if (!hasFiles && !hasImages) {
      attachedRow.classList.add('hidden');
      return;
    }
    attachedRow.classList.remove('hidden');

    for (const imgObj of state.attachedImages) {
      const chip = document.createElement('div');
      chip.className = 'attached-image-chip';
      chip.innerHTML = `<img class="attached-image-thumb" alt="Attached image" /><span class="attached-image-name"></span><button type="button" class="attached-image-remove" aria-label="Remove image">×</button>`;
      chip.querySelector('img').src = imgObj.dataUrl;
      chip.querySelector('.attached-image-name').textContent = imgObj.name || 'image';
      chip.querySelector('button').addEventListener('click', () => {
        state.attachedImages = state.attachedImages.filter((i) => i.id !== imgObj.id);
        renderAttachedChips();
        updateComposerState();
      });
      attachedRow.appendChild(chip);
    }

    for (const filename of state.attachedFiles) {
      const chip = document.createElement('span');
      chip.className = 'attached-chip';
      chip.innerHTML = `<span>@${escapeHtml(filename)}</span><button type="button" aria-label="Remove">×</button>`;
      chip.querySelector('button').addEventListener('click', () => {
        state.attachedFiles = state.attachedFiles.filter((f) => f !== filename);
        renderAttachedChips();
      });
      attachedRow.appendChild(chip);
    }
  }

  function hideSuggestions() {
    activeSuggestions = [];
    suggestionsBox.classList.add('hidden');
    suggestionsBox.innerHTML = '';
  }

  function applySuggestion(item) {
    if (item.type === 'slash') {
      chatInput.value = '';
      autoResize();
      hideSuggestions();
      onSlashCommand(item.value);
      return;
    }
    if (item.type === 'mention') {
      const val = chatInput.value;
      const cursor = chatInput.selectionStart || val.length;
      const before = val.slice(0, cursor).replace(/@[^\s]*$/, '');
      const after = val.slice(cursor);
      chatInput.value = `${before}${after}`;
      if (!state.attachedFiles.includes(item.value)) {
        state.attachedFiles.push(item.value);
        renderAttachedChips();
      }
      autoResize();
      hideSuggestions();
      chatInput.focus();
    }
  }

  function renderSuggestions() {
    if (activeSuggestions.length === 0) {
      suggestionsBox.classList.add('hidden');
      return;
    }
    suggestionsBox.classList.remove('hidden');
    suggestionsBox.innerHTML = '';
    activeSuggestions.forEach((item, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `suggestion-row${idx === selectedSuggestionIdx ? ' selected' : ''}`;
      row.innerHTML = `<span class="suggestion-label"></span><span class="suggestion-desc"></span>`;
      row.querySelector('.suggestion-label').textContent = item.label;
      row.querySelector('.suggestion-desc').textContent = item.desc;
      row.addEventListener('click', () => applySuggestion(item));
      suggestionsBox.appendChild(row);
    });
  }

  function updateAutocomplete() {
    const val = chatInput.value;
    const cursor = chatInput.selectionStart || val.length;
    const beforeCursor = val.slice(0, cursor);

    if (beforeCursor.startsWith('/') && !beforeCursor.includes(' ')) {
      const q = beforeCursor.toLowerCase();
      activeSuggestions = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(q)).map((c) => ({
        type: 'slash',
        value: c.cmd,
        label: c.cmd,
        desc: c.desc
      }));
      selectedSuggestionIdx = 0;
      renderSuggestions();
      return;
    }

    const mentionMatch = beforeCursor.match(/(?:^|\s)@([^\s]*)$/);
    if (mentionMatch) {
      const q = mentionMatch[1].toLowerCase();
      const proj = getActiveProject();
      activeSuggestions = Object.keys(proj?.files || {})
        .filter((f) => f.toLowerCase().includes(q))
        .map((f) => ({
          type: 'mention',
          value: f,
          label: `@${f}`,
          desc: 'Attach workspace file context'
        }));
      selectedSuggestionIdx = 0;
      renderSuggestions();
      return;
    }

    hideSuggestions();
  }

  function renderMessages() {
    updateWelcomeHeadline();
    const proj = getActiveProject();
    const conv = getActiveConversation();
    const messages = conv?.messages || [];

    if (messages.length === 0) {
      welcomeHero.classList.remove('hidden');
      chatTimeline.classList.add('hidden');
      chatTimeline.innerHTML = '';
      return;
    }

    welcomeHero.classList.add('hidden');
    chatTimeline.classList.remove('hidden');

    const wasNearBottom =
      chatTimeline.scrollHeight - chatTimeline.scrollTop - chatTimeline.clientHeight < 90;

    const inner = document.createElement('div');
    inner.className = 'chat-timeline-inner';

    for (const msg of messages) {
      const item = document.createElement('div');
      item.className = 'msg-item';

      if (msg.role === 'user') {
        const bubble = document.createElement('div');
        bubble.className = 'msg-user';
        if (Array.isArray(msg.images) && msg.images.length > 0) {
          const imgRow = document.createElement('div');
          imgRow.className = 'msg-user-images';
          for (const im of msg.images) {
            const imgEl = document.createElement('img');
            imgEl.className = 'msg-user-img';
            imgEl.src = im.dataUrl;
            imgEl.alt = im.name || 'Uploaded image';
            imgEl.title = 'Click to view full image';
            imgEl.addEventListener('click', () => window.open(im.dataUrl, '_blank', 'noopener,noreferrer'));
            imgRow.appendChild(imgEl);
          }
          bubble.appendChild(imgRow);
        }
        const prefix = Array.isArray(msg.attachments) && msg.attachments.length > 0
          ? `${msg.attachments.map((f) => `@${f}`).join(' ')}\n`
          : '';
        const txt = document.createElement('div');
        txt.textContent = `${prefix}${msg.text}`;
        bubble.appendChild(txt);
        item.appendChild(bubble);
      } else {
        const box = document.createElement('div');
        box.className = 'msg-assistant';

        const head = document.createElement('div');
        head.className = 'msg-assistant-head';
        head.innerHTML = `<span class="msg-flux-dot${msg.streaming ? ' streaming' : ''}"></span><span>Flux · ${escapeHtml(msg.model || 'Gemini')}</span>`;
        box.appendChild(head);

        if (Array.isArray(msg.planSteps) && msg.planSteps.length > 0) {
          const checklist = document.createElement('div');
          checklist.className = 'plan-checklist-card';
          for (const st of msg.planSteps) {
            const row = document.createElement('div');
            row.className = `plan-step-row status-${st.status || 'pending'}`;
            const iconHtml =
              st.status === 'done'
                ? '<span class="plan-icon done">✓</span>'
                : st.status === 'in_progress'
                  ? '<span class="plan-icon progress"><span></span><span></span><span></span><span></span></span>'
                  : st.status === 'failed'
                    ? '<span class="plan-icon failed">!</span>'
                    : '<span class="plan-icon pending"></span>';
            row.innerHTML = `${iconHtml}<span class="plan-step-title"></span>`;
            row.querySelector('.plan-step-title').textContent = st.title;
            checklist.appendChild(row);
          }
          box.appendChild(checklist);
        }

        if (msg.thought || msg.streaming) {
          const details = document.createElement('details');
          details.className = 'thought-block';
          const sec = msg.elapsedSec || 0;
          const label = msg.streaming
            ? `Thinking ${sec > 0 ? `${sec}s` : ''}`
            : `Thought for ${Math.max(1, sec)}s`;
          details.innerHTML = `<summary class="thinking-summary" data-timer-msg="${msg.id}"><span>${label}</span><span class="thinking-chev">›</span></summary><div class="thought-content"></div>`;
          details.querySelector('.thought-content').textContent = msg.thought || 'Reasoning...';
          box.appendChild(details);
        }

        if (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
          const steps = document.createElement('div');
          steps.className = 'tool-steps';

          for (const call of msg.toolCalls) {
            const wrap = document.createElement('div');
            wrap.className = 'tool-card-wrap';

            const card = document.createElement('div');
            card.className = 'tool-card';

            const left = document.createElement('div');
            left.className = 'tool-card-left';

            const icon = document.createElement('span');
            icon.className = `tool-status-icon ${call.status || 'done'}`;
            icon.textContent = call.status === 'running' ? '●' : call.status === 'error' ? '!' : '✓';

            const nameEl = document.createElement('span');
            nameEl.className = 'tool-name';
            nameEl.textContent = call.namespace || call.name;

            left.appendChild(icon);
            left.appendChild(nameEl);

            if (call.target) {
              const targetBtn = document.createElement('button');
              targetBtn.type = 'button';
              targetBtn.className = 'tool-target';
              targetBtn.textContent = call.target;
              targetBtn.addEventListener('click', () => {
                if (proj && call.target in proj.files) {
                  setActiveFile(call.target);
                  onOpenWorkspaceTab('code');
                }
              });
              left.appendChild(targetBtn);
            }

            const sum = document.createElement('span');
            sum.className = 'tool-summary';
            sum.textContent = call.summary || '';

            card.appendChild(left);
            card.appendChild(sum);
            wrap.appendChild(card);

            if (call.args && Object.keys(call.args).length > 0) {
              const details = document.createElement('details');
              details.className = 'tool-args-details';
              details.innerHTML = `<summary>Tool arguments</summary><pre class="tool-args-pre"></pre>`;
              details.querySelector('.tool-args-pre').textContent = JSON.stringify(call.args, null, 2);
              wrap.appendChild(details);
            }

            steps.appendChild(wrap);
          }

          box.appendChild(steps);
        }

        if (Array.isArray(msg.createdLinks) && msg.createdLinks.length > 0) {
          for (const lnk of msg.createdLinks) {
            const art = document.createElement('div');
            art.className = 'artifact-card';
            art.innerHTML = `
              <div class="artifact-card-info">
                <span class="artifact-card-title"></span>
                <span class="artifact-card-sub"></span>
              </div>
              <div class="artifact-card-actions">
                <a class="btn btn-primary btn-xs" target="_blank" rel="noopener noreferrer">Open Live ↗</a>
              </div>
            `;
            art.querySelector('.artifact-card-title').textContent =
              lnk.kind === 'github' ? `GitHub · ${lnk.title}` : `Vercel Live · ${lnk.title}`;
            art.querySelector('.artifact-card-sub').textContent = lnk.url;
            art.querySelector('a').href = lnk.url;
            box.appendChild(art);
          }
        }

        if (Array.isArray(msg.generatedMedia) && msg.generatedMedia.length > 0) {
          const gallery = document.createElement('div');
          gallery.className = 'media-gallery';

          for (const item of msg.generatedMedia) {
            const card = document.createElement('div');
            card.className = 'media-card';

            const stage = document.createElement('div');
            stage.className = 'media-preview-stage';

            if (item.kind === 'video') {
              const vid = document.createElement('video');
              vid.src = item.dataUrl;
              vid.controls = true;
              vid.playsInline = true;
              vid.loop = true;
              stage.appendChild(vid);
            } else if (item.kind === 'audio') {
              const aud = document.createElement('audio');
              aud.src = item.dataUrl;
              aud.controls = true;
              stage.appendChild(aud);
            } else {
              const img = document.createElement('img');
              img.src = item.dataUrl;
              img.alt = item.title || 'Generated visual';
              stage.appendChild(img);
            }

            const bar = document.createElement('div');
            bar.className = 'media-card-bar';

            const meta = document.createElement('div');
            meta.className = 'media-card-meta';
            meta.innerHTML = `<span class="media-card-title"></span><span class="media-card-sub"></span>`;
            meta.querySelector('.media-card-title').textContent = item.title || 'Generated Media';
            meta.querySelector('.media-card-sub').textContent = `${item.modelUsed || 'Gemini Media'} · ${item.mimeType || ''}`;

            const actions = document.createElement('div');
            actions.className = 'media-card-actions';

            const dlLink = document.createElement('a');
            dlLink.className = 'btn btn-primary btn-xs';
            dlLink.href = item.dataUrl;
            dlLink.download = item.filename || 'flux-media';
            dlLink.textContent = item.mimeType === 'image/svg+xml' ? 'Download SVG' : 'Download';
            actions.appendChild(dlLink);

            if (item.mimeType === 'image/svg+xml') {
              const pngBtn = document.createElement('button');
              pngBtn.type = 'button';
              pngBtn.className = 'btn btn-secondary btn-xs';
              pngBtn.textContent = 'Export PNG';
              pngBtn.addEventListener('click', () => {
                const img = new Image();
                img.onload = () => {
                  const canvas = document.createElement('canvas');
                  canvas.width = 1024;
                  canvas.height = 1024;
                  const ctx = canvas.getContext('2d');
                  ctx.drawImage(img, 0, 0, 1024, 1024);
                  const a = document.createElement('a');
                  a.href = canvas.toDataURL('image/png');
                  a.download = (item.filename || 'logo').replace(/\.svg$/i, '') + '.png';
                  a.click();
                };
                img.src = item.dataUrl;
              });
              actions.appendChild(pngBtn);
            }

            bar.appendChild(meta);
            bar.appendChild(actions);
            card.appendChild(stage);
            card.appendChild(bar);
            gallery.appendChild(card);
          }

          box.appendChild(gallery);
        }

        if (Array.isArray(msg.modifiedFiles) && msg.modifiedFiles.length > 0) {
          const art = document.createElement('div');
          art.className = 'artifact-card';
          art.innerHTML = `
            <div class="artifact-card-info">
              <span class="artifact-card-title">Workspace updated (${msg.modifiedFiles.length} ${msg.modifiedFiles.length === 1 ? 'file' : 'files'})</span>
              <span class="artifact-card-sub"></span>
            </div>
            <div class="artifact-card-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-open="code">Code</button>
              <button type="button" class="btn btn-primary btn-xs" data-open="preview">Live Preview</button>
            </div>
          `;
          art.querySelector('.artifact-card-sub').textContent = msg.modifiedFiles.join(' · ');
          art.querySelector('[data-open="code"]').addEventListener('click', () => onOpenWorkspaceTab('code'));
          art.querySelector('[data-open="preview"]').addEventListener('click', () => onOpenWorkspaceTab('preview'));
          box.appendChild(art);
        }

        if (msg.text) {
          const md = document.createElement('div');
          md.className = 'msg-markdown';
          md.innerHTML = renderMarkdown(msg.text);
          box.appendChild(md);
        } else if (msg.streaming && !msg.thought && (!msg.toolCalls || msg.toolCalls.length === 0)) {
          const status = document.createElement('div');
          status.className = 'msg-markdown';
          status.innerHTML = '<p style="color:var(--text-muted)">Thinking...</p>';
          box.appendChild(status);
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

      inner.appendChild(item);
    }

    chatTimeline.innerHTML = '';
    chatTimeline.appendChild(inner);

    if (wasNearBottom) {
      chatTimeline.scrollTop = chatTimeline.scrollHeight;
    }
  }

  function updateComposerState() {
    const busy = state.isGenerating;
    const hasContent = chatInput.value.trim().length > 0 || state.attachedImages.length > 0;
    btnSendPrompt.classList.toggle('hidden', busy);
    btnStopAgent.classList.toggle('hidden', !busy);
    btnSendPrompt.classList.toggle('ready', hasContent && !busy);
  }

  function autoResize() {
    chatInput.style.height = 'auto';
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 170)}px`;
    updateComposerState();
  }

  chatInput.addEventListener('input', () => {
    autoResize();
    updateAutocomplete();
  });

  // Copy-Paste (Ctrl+V) images directly into chat composer
  const handlePasteImages = async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length > 0) {
      e.preventDefault();
      await attachImageFiles(imgFiles);
      chatInput.focus();
    }
  };
  chatInput.addEventListener('paste', handlePasteImages);
  document.addEventListener('paste', (e) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (document.activeElement === chatInput) return;
    if (tag === 'input' || tag === 'textarea') return;
    handlePasteImages(e);
  });

  // Drag & Drop images directly onto the composer card
  chatForm.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      chatForm.classList.add('drag-over');
    }
  });
  chatForm.addEventListener('dragleave', () => {
    chatForm.classList.remove('drag-over');
  });
  chatForm.addEventListener('drop', async (e) => {
    chatForm.classList.remove('drag-over');
    const files = Array.from(e.dataTransfer?.files || []);
    const imgFiles = files.filter((f) => f.type && f.type.startsWith('image/'));
    if (imgFiles.length > 0) {
      e.preventDefault();
      await attachImageFiles(imgFiles);
      chatInput.focus();
    }
  });

  chatInput.addEventListener('keydown', (e) => {
    if (activeSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedSuggestionIdx = (selectedSuggestionIdx + 1) % activeSuggestions.length;
        renderSuggestions();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedSuggestionIdx = (selectedSuggestionIdx - 1 + activeSuggestions.length) % activeSuggestions.length;
        renderSuggestions();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applySuggestion(activeSuggestions[selectedSuggestionIdx]);
        return;
      }
      if (e.key === 'Escape') {
        hideSuggestions();
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = chatInput.value.trim();
    const hasImages = state.attachedImages.length > 0;
    if ((!val && !hasImages) || state.isGenerating) return;
    hideSuggestions();
    chatInput.value = '';
    autoResize();

    if (val && val.startsWith('/') && !val.includes(' ')) {
      if (onSlashCommand(val.toLowerCase())) return;
    }
    onSubmitPrompt(val || 'Analyze this image and help me with it.');
  });

  // Voice Input (Web Speech API)
  let recognition = null;
  btnVoiceInput.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice dictation is not supported in this browser.', 'error');
      return;
    }
    if (recognition) {
      recognition.stop();
      return;
    }
    recognition = new SpeechRec();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    btnVoiceInput.classList.add('recording');
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        chatInput.value = (chatInput.value ? `${chatInput.value} ` : '') + transcript;
        autoResize();
        chatInput.focus();
      }
    };
    recognition.onerror = () => showToast('Voice capture cancelled.', 'error');
    recognition.onend = () => {
      btnVoiceInput.classList.remove('recording');
      recognition = null;
    };
    recognition.start();
  });

  renderMessages();
  renderAttachedChips();
  updateComposerState();

  return {
    renderMessages,
    renderAttachedChips,
    attachImageFiles,
    updateComposerState,
    updateWelcomeHeadline,
    focusInput: () => chatInput.focus()
  };
}
