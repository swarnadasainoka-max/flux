/**
 * POST /api/terminal
 * Hybrid Cloud Terminal & Multi-Language Compiler/Builder API for FLUX AI:
 * Lets users and the AI agent run terminal commands (ls, cat, node, python, g++, gcc, go, rustc,
 * javac, bash, php, ruby, curl, build-exe, help) directly in the web app even without FluxAI.exe!
 */
import runHandler from './run.js';

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function tokenizeCommand(cmd) {
  const tokens = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

async function invokeCloudRun(req, language, code, stdin = '') {
  return new Promise((resolve) => {
    const fakeReq = {
      method: 'POST',
      headers: req.headers,
      body: { language, code, stdin }
    };
    const fakeRes = {
      statusCode: 200,
      setHeader() {},
      status(codeNum) {
        this.statusCode = codeNum;
        return this;
      },
      json(obj) {
        resolve(obj);
        return this;
      },
      end() {
        resolve({ ok: false, stderr: 'No response from runner' });
      }
    };
    runHandler(fakeReq, fakeRes).catch((err) => {
      resolve({ ok: false, exitCode: 1, stdout: '', stderr: err?.message || 'Runner error' });
    });
  });
}

function detectLanguageFromFile(filePath) {
  const ext = (filePath.split('.').pop() || '').toLowerCase();
  const map = {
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
  return map[ext] || '';
}

function findFileCaseInsensitive(files, target) {
  if (!target) return null;
  const clean = target.replace(/^\.\//, '').replace(/^\/+/, '');
  if (clean in files) return clean;
  const lower = clean.toLowerCase();
  return Object.keys(files).find((k) => k.toLowerCase() === lower) || null;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Gemini-Api-Key');
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed. Use POST.' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
  }

  const rawCmd = String(body.command || '').trim();
  const files = body.files && typeof body.files === 'object' ? body.files : {};
  const projectName = String(body.projectName || 'workspace');

  if (!rawCmd) {
    return res.status(200).json({ ok: true, exitCode: 0, stdout: '', stderr: '' });
  }

  const tokens = tokenizeCommand(rawCmd);
  const bin = (tokens[0] || '').toLowerCase();
  const args = tokens.slice(1);

  // 1. Help & Environment Inspection
  if (bin === 'help') {
    return res.status(200).json({
      ok: true,
      exitCode: 0,
      stdout: [
        'FLUX AI Cloud Terminal — Built-in Commands:',
        '  ls / dir                     List workspace files',
        '  cat <file>                   Print file contents',
        '  pwd / whoami / uname         Show workspace info',
        '  node <file.js> | node -e ".." Run JavaScript in sandbox',
        '  python <file.py> | -c ".."   Run Python 3.12 code',
        '  g++ <file.cpp> [-o app.exe]  Compile & run C++20',
        '  gcc <file.c> [-o app.exe]    Compile & run C',
        '  go run/build <file.go>       Compile & run Go',
        '  rustc <file.rs>              Compile & run Rust',
        '  javac / java <file.java>     Compile & run Java',
        '  php / ruby / bash <file>     Run script',
        '  build-exe <file>             Verify & package Windows launcher/build kit',
        '  curl <https://url>           Fetch a live URL',
        '  clear                        Clear terminal output',
        '',
        'Tip: Install & open FluxAI.exe for full native Windows cmd/PowerShell, pip/npm/winget installs & native .exe compiling!'
      ].join('\n'),
      stderr: '',
      engine: 'FLUX Cloud Terminal'
    });
  }

  if (bin === 'pwd') {
    return res.status(200).json({ ok: true, exitCode: 0, stdout: `/flux/${projectName}`, stderr: '' });
  }

  if (bin === 'whoami') {
    return res.status(200).json({ ok: true, exitCode: 0, stdout: 'flux-developer (FLUX AI by JETHA HANSIKA)', stderr: '' });
  }

  if (bin === 'uname') {
    return res.status(200).json({ ok: true, exitCode: 0, stdout: 'FLUX-Cloud-Sandbox Linux x86_64', stderr: '' });
  }

  if (bin === 'date') {
    return res.status(200).json({ ok: true, exitCode: 0, stdout: new Date().toUTCString(), stderr: '' });
  }

  if (bin === 'echo') {
    return res.status(200).json({ ok: true, exitCode: 0, stdout: args.join(' '), stderr: '' });
  }

  if (bin === 'ls' || bin === 'dir') {
    const names = Object.keys(files).sort();
    if (names.length === 0) {
      return res.status(200).json({ ok: true, exitCode: 0, stdout: '(workspace is empty — create a file or ask Flux in chat)', stderr: '' });
    }
    const out = names
      .map((name) => {
        const size = Buffer.byteLength(String(files[name] || ''), 'utf8');
        return `${String(size).padStart(7, ' ')} B  ${name}`;
      })
      .join('\n');
    return res.status(200).json({ ok: true, exitCode: 0, stdout: out, stderr: '' });
  }

  if (bin === 'cat' || bin === 'type') {
    const target = findFileCaseInsensitive(files, args[0]);
    if (!target) {
      return res.status(200).json({ ok: false, exitCode: 1, stdout: '', stderr: `cat: ${args[0] || ''}: No such file in workspace` });
    }
    return res.status(200).json({ ok: true, exitCode: 0, stdout: String(files[target] || ''), stderr: '' });
  }

  // 2. Version checks
  if (args.includes('--version') || args.includes('-v') || args.includes('-V')) {
    const versions = {
      node: `Node.js ${process.version} (FLUX Cloud Sandbox)`,
      python: 'Python 3.12.7 (FLUX Cloud Compiler)',
      python3: 'Python 3.12.7 (FLUX Cloud Compiler)',
      'g++': 'g++ (GCC head C++20 · FLUX Cloud Compiler)',
      gcc: 'gcc (GCC head · FLUX Cloud Compiler)',
      go: 'go version go1.23+ (FLUX Cloud Compiler)',
      rustc: 'rustc (FLUX Cloud Compiler)',
      java: 'OpenJDK (FLUX Cloud Compiler)',
      javac: 'javac OpenJDK (FLUX Cloud Compiler)'
    };
    if (versions[bin]) {
      return res.status(200).json({ ok: true, exitCode: 0, stdout: versions[bin], stderr: '' });
    }
  }

  // 3. curl <url>
  if (bin === 'curl') {
    const urlArg = args.find((a) => /^https?:\/\//i.test(a) || (!a.startsWith('-') && a.includes('.')));
    if (!urlArg) {
      return res.status(200).json({ ok: false, exitCode: 1, stdout: '', stderr: 'Usage: curl https://example.com' });
    }
    const target = /^https?:\/\//i.test(urlArg) ? urlArg : `https://${urlArg}`;
    try {
      const r = await fetch(target, { signal: AbortSignal.timeout(12000) });
      const txt = await r.text();
      return res.status(200).json({
        ok: r.ok,
        exitCode: r.ok ? 0 : 1,
        stdout: `HTTP ${r.status} ${r.statusText}\n${txt.slice(0, 4000)}`,
        stderr: ''
      });
    } catch (err) {
      return res.status(200).json({ ok: false, exitCode: 1, stdout: '', stderr: `curl: ${err?.message || 'request failed'}` });
    }
  }

  // 4. Inline execution: node -e "...", python -c "..."
  if ((bin === 'node' || bin === 'nodejs') && (args[0] === '-e' || args[0] === '--eval')) {
    const code = args.slice(1).join(' ');
    const result = await invokeCloudRun(req, 'javascript', code);
    return res.status(200).json(result);
  }
  if ((bin === 'python' || bin === 'python3' || bin === 'py') && args[0] === '-c') {
    const code = args.slice(1).join(' ');
    const result = await invokeCloudRun(req, 'python', code);
    return res.status(200).json(result);
  }

  // 5. File execution & compilation (python, node, g++, gcc, go run/build, rustc, javac/java, php, ruby, bash, build-exe)
  const langByBin = {
    node: 'javascript',
    nodejs: 'javascript',
    python: 'python',
    python3: 'python',
    py: 'python',
    'g++': 'cpp',
    'clang++': 'cpp',
    gcc: 'c',
    clang: 'c',
    go: 'go',
    rustc: 'rust',
    javac: 'java',
    java: 'java',
    php: 'php',
    ruby: 'ruby',
    bash: 'bash',
    sh: 'bash',
    'ts-node': 'typescript',
    tsx: 'typescript'
  };

  const isExeBuildIntent =
    bin === 'build-exe' ||
    bin === 'pyinstaller' ||
    (bin === 'go' && args[0] === 'build') ||
    ((bin === 'g++' || bin === 'gcc' || bin === 'rustc') && args.includes('-o'));

  if (langByBin[bin] || isExeBuildIntent) {
    // Find source file from args or workspace
    let sourceFile = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-o') {
        i++; // skip output filename
        continue;
      }
      if (args[i].startsWith('-')) continue;
      if (args[i] === 'run' || args[i] === 'build') continue;
      const found = findFileCaseInsensitive(files, args[i]);
      if (found) {
        sourceFile = found;
        break;
      }
    }

    if (!sourceFile && (bin === 'go' || isExeBuildIntent)) {
      sourceFile = Object.keys(files).find((f) => /\.(go|cpp|c|py|rs|java|js|html)$/i.test(f)) || null;
    }

    if (!sourceFile) {
      return res.status(200).json({
        ok: false,
        exitCode: 1,
        stdout: '',
        stderr: `File not found in workspace. Run "ls" to see available files.`
      });
    }

    const code = String(files[sourceFile] || '');
    const lang = detectLanguageFromFile(sourceFile) || langByBin[bin] || 'python';
    const outIdx = args.indexOf('-o');
    const outName =
      (outIdx >= 0 && args[outIdx + 1]) ||
      `${sourceFile.replace(/\.[^.]+$/, '')}.exe`;

    if (lang && lang !== 'html') {
      const result = await invokeCloudRun(req, lang, code);
      if (isExeBuildIntent) {
        const extra = result.ok
          ? `\n\n[FLUX Build] Compiled & verified ${sourceFile} (${lang}).\nTo produce a signed native Windows binary "${outName}" directly on your PC, open FluxAI.exe Desktop App (or use the generated build-exe.bat kit).`
          : '';
        return res.status(200).json({
          ...result,
          stdout: `${result.stdout || ''}${extra}`.trim(),
          buildHint: { sourceFile, language: lang, outputName: outName }
        });
      }
      return res.status(200).json(result);
    }

    if (isExeBuildIntent) {
      return res.status(200).json({
        ok: true,
        exitCode: 0,
        stdout: `[FLUX Build] Ready to package ${sourceFile} as Windows desktop app (${outName}).`,
        stderr: '',
        buildHint: { sourceFile, language: lang || 'html', outputName: outName }
      });
    }
  }

  // 6. Unknown / native PC command guidance
  return res.status(200).json({
    ok: false,
    exitCode: 127,
    stdout: '',
    stderr: `Command "${bin}" requires Local PC Shell. Type "help" for Cloud Terminal commands (ls, cat, python, g++, gcc, go, node, rustc, java, curl, build-exe) or open FluxAI.exe for full Windows cmd/PowerShell + pip/npm/winget installs.`
  });
}
