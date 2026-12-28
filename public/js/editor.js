import {
  closeTab,
  deleteFile,
  getActiveProject,
  setActiveFile,
  upsertFile
} from './state.js';

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getFileMeta(filename = '') {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map = {
    html: { label: 'HTML', dot: 'ext-html' },
    htm: { label: 'HTML', dot: 'ext-html' },
    css: { label: 'CSS', dot: 'ext-css' },
    scss: { label: 'SCSS', dot: 'ext-css' },
    js: { label: 'JavaScript', dot: 'ext-js' },
    mjs: { label: 'JavaScript', dot: 'ext-js' },
    jsx: { label: 'React JSX', dot: 'ext-css' },
    ts: { label: 'TypeScript', dot: 'ext-css' },
    tsx: { label: 'React TSX', dot: 'ext-css' },
    py: { label: 'Python', dot: 'ext-json' },
    go: { label: 'Go', dot: 'ext-svg' },
    rs: { label: 'Rust', dot: 'ext-html' },
    java: { label: 'Java', dot: 'ext-html' },
    c: { label: 'C', dot: 'ext-css' },
    cpp: { label: 'C++', dot: 'ext-css' },
    h: { label: 'C/C++ Header', dot: 'ext-css' },
    cs: { label: 'C#', dot: 'ext-json' },
    php: { label: 'PHP', dot: 'ext-css' },
    rb: { label: 'Ruby', dot: 'ext-html' },
    sh: { label: 'Shell', dot: 'ext-json' },
    bat: { label: 'Batch', dot: 'ext-json' },
    sql: { label: 'SQL', dot: 'ext-js' },
    yml: { label: 'YAML', dot: 'ext-svg' },
    yaml: { label: 'YAML', dot: 'ext-svg' },
    json: { label: 'JSON', dot: 'ext-json' },
    svg: { label: 'SVG', dot: 'ext-svg' },
    md: { label: 'Markdown', dot: 'ext-md' }
  };
  return map[ext] || { label: ext.toUpperCase() || 'TEXT', dot: 'ext-md' };
}

/**
 * Lightweight, zero-dependency multi-language syntax highlighter.
 */
function highlightCode(code, filename = '') {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  let html = escapeHtml(code);

  if (ext === 'html' || ext === 'htm' || ext === 'svg') {
    html = html
      .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="tok-comment">$1</span>')
      .replace(/(&lt;\/?[a-zA-Z0-9-]+)([\s\S]*?)(\/?&gt;)/g, (_, open, attrs, close) => {
        const styledAttrs = attrs
          .replace(/([a-zA-Z0-9:-]+)(=)(&quot;|"|')([\s\S]*?)(\3)/g, '<span class="tok-attr">$1</span>$2<span class="tok-string">$3$4$5</span>');
        return `<span class="tok-tag">${open}</span>${styledAttrs}<span class="tok-tag">${close}</span>`;
      });
    return html + '\n';
  }

  if (ext === 'css' || ext === 'scss') {
    html = html
      .replace(/(\/\*[\s\S]*?\*\/)/g, '<span class="tok-comment">$1</span>')
      .replace(/(^|\n)([ \t]*)([a-zA-Z-]+)(?=\s*:)/g, '$1$2<span class="tok-prop">$3</span>')
      .replace(/(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|s|ms|deg)?\b)/g, '<span class="tok-number">$1</span>');
    return html + '\n';
  }

  if (ext === 'json') {
    html = html
      .replace(/("(?:\\.|[^"\\])*")(\s*:)/g, '<span class="tok-prop">$1</span>$2')
      .replace(/(:\s*)("(?:\\.|[^"\\])*")/g, '$1<span class="tok-string">$2</span>')
      .replace(/\b(true|false|null)\b/g, '<span class="tok-keyword">$1</span>')
      .replace(/\b(-?\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
    return html + '\n';
  }

  const CODE_EXTS = new Set([
    'js', 'mjs', 'jsx', 'ts', 'tsx', 'py', 'go', 'rs', 'java',
    'c', 'cpp', 'h', 'cs', 'php', 'rb', 'sh', 'sql'
  ]);

  if (CODE_EXTS.has(ext)) {
    const tokens = [];
    const stash = (cls, text) => {
      const idx = tokens.length;
      tokens.push(`<span class="${cls}">${text}</span>`);
      return `\u0000T${idx}\u0000`;
    };

    const commentRe = ['py', 'rb', 'sh'].includes(ext)
      ? /(#[^\n]*)/g
      : /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g;

    html = html
      .replace(commentRe, (m) => stash('tok-comment', m))
      .replace(/(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/g, (m) => stash('tok-string', m))
      .replace(
        /\b(const|let|var|function|def|fn|func|pub|struct|enum|impl|interface|type|return|if|elif|else|for|in|while|match|switch|case|break|continue|async|await|import|export|from|default|new|class|extends|implements|try|catch|except|finally|raise|throw|typeof|package|using|namespace|void|int|float|double|string|bool|boolean|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE|true|false|True|False|None|null|undefined|self|this)\b/g,
        '<span class="tok-keyword">$1</span>'
      )
      .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>')
      .replace(/\u0000T(\d+)\u0000/g, (_, idx) => tokens[Number(idx)]);

    return html + '\n';
  }

  return html + '\n';
}

export function initEditor({ onContentChanged, showToast }) {
  const fileExplorer = document.getElementById('fileExplorer');
  const fileTree = document.getElementById('fileTree');
  const editorTabs = document.getElementById('editorTabs');
  const codeSurface = document.getElementById('codeSurface');
  const codeEditor = document.getElementById('codeEditor');
  const codeHighlight = document.getElementById('codeHighlight');
  const codeHighlightInner = document.getElementById('codeHighlightInner');
  const lineNumbers = document.getElementById('lineNumbers');
  const statusFilePath = document.getElementById('statusFilePath');
  const statusFileLang = document.getElementById('statusFileLang');
  const statusCursor = document.getElementById('statusCursor');
  const statusSaved = document.getElementById('statusSaved');
  const contextFileName = document.getElementById('contextFileName');

  const btnNewFile = document.getElementById('btnNewFile');
  const fileUploadInput = document.getElementById('fileUploadInput');
  const btnToggleExplorer = document.getElementById('btnToggleExplorer');
  const btnCopyCode = document.getElementById('btnCopyCode');
  const btnWrapToggle = document.getElementById('btnWrapToggle');

  function updateLineNumbers(text) {
    const count = Math.max(1, text.split('\n').length);
    let out = '';
    for (let i = 1; i <= count; i++) {
      out += i === count ? String(i) : `${i}\n`;
    }
    lineNumbers.textContent = out;
  }

  function updateCursorStatus() {
    const pos = codeEditor.selectionStart || 0;
    const before = codeEditor.value.slice(0, pos);
    const lines = before.split('\n');
    const ln = lines.length;
    const col = lines[lines.length - 1].length + 1;
    statusCursor.textContent = `Ln ${ln}, Col ${col}`;
  }

  function syncScroll() {
    codeHighlight.scrollTop = codeEditor.scrollTop;
    codeHighlight.scrollLeft = codeEditor.scrollLeft;
    lineNumbers.scrollTop = codeEditor.scrollTop;
  }

  function renderHighlightAndLines(code, filename) {
    codeHighlightInner.innerHTML = highlightCode(code, filename);
    updateLineNumbers(code);
    syncScroll();
  }

  function renderFileTree() {
    const proj = getActiveProject();
    const files = proj?.files || {};
    const fileNames = Object.keys(files).sort((a, b) => {
      if (a === 'index.html') return -1;
      if (b === 'index.html') return 1;
      return a.localeCompare(b);
    });

    fileTree.innerHTML = '';
    if (fileNames.length === 0) {
      fileTree.innerHTML = '<div class="console-empty" style="font-size:11px;padding:8px 6px;">No files yet.<br/>Open a folder or ask Flux to build.</div>';
      return;
    }
    for (const filename of fileNames) {
      const meta = getFileMeta(filename);
      const item = document.createElement('div');
      item.className = `file-item${filename === proj.activeFile ? ' active' : ''}`;
      item.setAttribute('role', 'treeitem');
      item.setAttribute('aria-selected', String(filename === proj.activeFile));

      const left = document.createElement('div');
      left.className = 'file-item-left';
      left.innerHTML = `<span class="file-ext-dot ${meta.dot}"></span><span class="file-item-name"></span>`;
      left.querySelector('.file-item-name').textContent = filename;

      const actions = document.createElement('div');
      actions.className = 'file-item-actions';

      const delBtn = document.createElement('button');
      delBtn.className = 'file-action-btn';
      delBtn.title = `Delete ${filename}`;
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Delete "${filename}" from this workspace?`)) {
          deleteFile(filename);
          onContentChanged();
        }
      });
      actions.appendChild(delBtn);

      item.appendChild(left);
      item.appendChild(actions);
      item.addEventListener('click', () => setActiveFile(filename));
      fileTree.appendChild(item);
    }
  }

  function renderTabs() {
    const proj = getActiveProject();
    editorTabs.innerHTML = '';
    if (!proj) return;
    for (const filename of proj.openTabs) {
      if (!(filename in proj.files)) continue;
      const meta = getFileMeta(filename);
      const tab = document.createElement('div');
      tab.className = `editor-tab${filename === proj.activeFile ? ' active' : ''}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(filename === proj.activeFile));

      const dot = document.createElement('span');
      dot.className = `file-ext-dot ${meta.dot}`;
      const label = document.createElement('span');
      label.textContent = filename;

      tab.appendChild(dot);
      tab.appendChild(label);

      if (proj.openTabs.length > 1) {
        const closeBtn = document.createElement('button');
        closeBtn.className = 'editor-tab-close';
        closeBtn.setAttribute('aria-label', `Close ${filename}`);
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeTab(filename);
        });
        tab.appendChild(closeBtn);
      }

      tab.addEventListener('click', () => setActiveFile(filename));
      editorTabs.appendChild(tab);
    }
  }

  function loadActiveFileIntoEditor() {
    const proj = getActiveProject();
    const files = proj?.files || {};
    const filename = proj?.activeFile || Object.keys(files)[0] || '';
    const content = filename ? files[filename] ?? '' : '';
    const meta = getFileMeta(filename);

    if (codeEditor.value !== content) {
      codeEditor.value = content;
    }
    renderHighlightAndLines(content, filename);
    statusFilePath.textContent = filename || 'No file open';
    statusFileLang.textContent = meta.label;
    if (contextFileName) contextFileName.textContent = filename || 'workspace';
    statusSaved.textContent = 'Saved';
    updateCursorStatus();
  }

  function renderAll() {
    renderFileTree();
    renderTabs();
    loadActiveFileIntoEditor();
  }

  codeEditor.addEventListener('input', () => {
    const proj = getActiveProject();
    if (!proj || !proj.activeFile) return;
    const val = codeEditor.value;
    statusSaved.textContent = 'Editing...';
    renderHighlightAndLines(val, proj.activeFile);
    upsertFile(proj.activeFile, val, { source: 'editor' });
    statusSaved.textContent = 'Saved';
    onContentChanged();
  });

  codeEditor.addEventListener('scroll', syncScroll);
  codeEditor.addEventListener('click', updateCursorStatus);
  codeEditor.addEventListener('keyup', updateCursorStatus);

  // Support Tab indentation cleanly inside the code editor
  codeEditor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = codeEditor.selectionStart;
      const end = codeEditor.selectionEnd;
      const value = codeEditor.value;
      codeEditor.value = value.slice(0, start) + '  ' + value.slice(end);
      codeEditor.selectionStart = codeEditor.selectionEnd = start + 2;
      codeEditor.dispatchEvent(new Event('input'));
    }
  });

  btnNewFile.addEventListener('click', () => {
    const name = prompt('New file name (e.g. components.js, theme.css, data.json):');
    if (!name) return;
    const clean = name.trim().replace(/^\/+/, '');
    if (!clean) return;
    const proj = getActiveProject();
    if (proj && clean in proj.files) {
      setActiveFile(clean);
      return;
    }
    const starter = clean.endsWith('.html')
      ? '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>Page</title>\n</head>\n<body>\n  \n</body>\n</html>\n'
      : clean.endsWith('.css')
        ? '/* Styles */\n'
        : clean.endsWith('.json')
          ? '{\n  \n}\n'
          : '// New file\n';
    upsertFile(clean, starter, { select: true });
    onContentChanged();
    showToast(`Created ${clean}`, 'success');
  });

  fileUploadInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const text = await file.text();
      upsertFile(file.name, text, { select: true });
    }
    fileUploadInput.value = '';
    if (files.length > 0) {
      onContentChanged();
      showToast(`Imported ${files.length} file${files.length > 1 ? 's' : ''}`, 'success');
    }
  });

  btnToggleExplorer.addEventListener('click', () => {
    fileExplorer.classList.toggle('collapsed');
    btnToggleExplorer.classList.toggle('active', !fileExplorer.classList.contains('collapsed'));
  });

  btnCopyCode.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(codeEditor.value);
      showToast('Copied file contents', 'success');
    } catch {
      showToast('Clipboard access unavailable', 'error');
    }
  });

  btnWrapToggle.addEventListener('click', () => {
    codeSurface.classList.toggle('word-wrap');
    btnWrapToggle.classList.toggle('active', codeSurface.classList.contains('word-wrap'));
  });

  renderAll();
  return { renderAll, renderFileTree, renderTabs, loadActiveFileIntoEditor };
}
