/**
 * POST /api/run
 * Cloud Multi-Language Code Execution Engine for FLUX AI:
 * Runs Python, C++, C, Java, Go, Rust, JavaScript/Node.js, TypeScript, PHP, Ruby, C#, Bash
 * directly from the web browser even when FluxAI.exe is not open!
 */
import vm from 'node:vm';

const WANDBOX_COMPILERS = {
  python: 'cpython-3.12.7',
  py: 'cpython-3.12.7',
  cpp: 'gcc-head',
  'c++': 'gcc-head',
  cc: 'gcc-head',
  cxx: 'gcc-head',
  c: 'gcc-head-c',
  java: 'openjdk-head',
  go: 'go-head',
  rust: 'rust-head',
  rs: 'rust-head',
  php: 'php-head',
  ruby: 'ruby-head',
  rb: 'ruby-head',
  csharp: 'mono-head',
  cs: 'mono-head',
  bash: 'bash',
  sh: 'bash',
  typescript: 'typescript-5.6.2',
  ts: 'typescript-5.6.2'
};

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

function runSandboxedJavaScript(code) {
  const logs = [];
  const errs = [];
  const fmt = (a) => {
    if (typeof a === 'string') return a;
    try {
      return JSON.stringify(a, null, 2);
    } catch {
      return String(a);
    }
  };
  const sandbox = {
    console: {
      log: (...args) => logs.push(args.map(fmt).join(' ')),
      info: (...args) => logs.push(args.map(fmt).join(' ')),
      warn: (...args) => errs.push(args.map(fmt).join(' ')),
      error: (...args) => errs.push(args.map(fmt).join(' '))
    },
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    Promise
  };

  try {
    const context = vm.createContext(sandbox);
    const result = vm.runInContext(code, context, { timeout: 5000 });
    if (result !== undefined && logs.length === 0) {
      logs.push(fmt(result));
    }
    return {
      ok: true,
      exitCode: 0,
      stdout: logs.join('\n'),
      stderr: errs.join('\n'),
      engine: 'Node.js VM Sandbox'
    };
  } catch (err) {
    return {
      ok: false,
      exitCode: 1,
      stdout: logs.join('\n'),
      stderr: err?.stack || err?.message || String(err),
      engine: 'Node.js VM Sandbox'
    };
  }
}

async function runViaWandbox(language, code, stdin = '') {
  const compiler = WANDBOX_COMPILERS[language];
  if (!compiler) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch('https://wandbox.org/api/compile.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compiler,
        code,
        stdin: String(stdin || ''),
        'compiler-option-raw': language === 'cpp' || language === 'c++' ? '-std=c++20\n-O2' : ''
      }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const exitCode = Number(data.status ?? 0);
    const stdout = [data.program_output, data.compiler_output].filter(Boolean).join('\n').trim();
    const stderr = [data.compiler_error, data.program_error].filter(Boolean).join('\n').trim();
    return {
      ok: exitCode === 0 && !data.compiler_error,
      exitCode,
      stdout,
      stderr,
      engine: `Cloud Compiler (${compiler})`
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function runPythonViaGemini(code, apiKey) {
  if (!apiKey) return null;
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        model: 'gemini-3.5-flash-lite',
        tools: [{ type: 'code_execution' }],
        input: `Execute this Python code exactly as written using code_execution and return its stdout/stderr:\n\n\`\`\`python\n${code}\n\`\`\``,
        stream: false,
        store: false
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const outputs = [];
    for (const step of data?.steps || []) {
      if (step?.type === 'code_execution_result') {
        if (step.result) outputs.push(String(step.result));
        if (step.output) outputs.push(String(step.output));
      } else if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const c of step.content) {
          if (c?.type === 'text' && c.text) outputs.push(c.text);
        }
      }
    }
    return {
      ok: true,
      exitCode: 0,
      stdout: outputs.join('\n').trim(),
      stderr: '',
      engine: 'Gemini Python Sandbox'
    };
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Gemini-Api-Key');
    res.status(204).end();
    return;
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

  const language = String(body.language || '').toLowerCase().trim();
  const code = String(body.code || '');
  const stdin = String(body.stdin || '');

  if (!language || !code.trim()) {
    return res.status(400).json({ ok: false, error: 'Both language and code are required.' });
  }

  if (['js', 'javascript', 'node', 'nodejs', 'mjs'].includes(language)) {
    return res.status(200).json({ language, ...runSandboxedJavaScript(code) });
  }

  const wbResult = await runViaWandbox(language, code, stdin);
  if (wbResult) {
    return res.status(200).json({ language, ...wbResult });
  }

  if (language === 'python' || language === 'py') {
    const headerKey = (req.headers['x-gemini-api-key'] || '').toString().trim();
    const apiKey = headerKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
    const pyResult = await runPythonViaGemini(code, apiKey);
    if (pyResult) {
      return res.status(200).json({ language, ...pyResult });
    }
  }

  return res.status(200).json({
    ok: false,
    language,
    exitCode: 1,
    stdout: '',
    stderr: `Cloud sandbox could not run "${language}" right now. Open FluxAI.exe Desktop App to compile & run any language locally with full package support.`
  });
}
