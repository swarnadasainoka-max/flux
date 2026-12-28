/**
 * POST /api/health
 * Runs a live round-trip diagnostic check against Google Gemini Interactions API
 * using the server-side GEMINI_API_KEY (or optional X-Gemini-Api-Key header).
 */
const ALLOWED_MODELS = new Set([
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemma-4-31b-it'
]);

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

function extractOutputText(data) {
  if (typeof data?.output_text === 'string' && data.output_text) return data.output_text;
  if (Array.isArray(data?.steps)) {
    const parts = [];
    for (const step of data.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const c of step.content) {
          if (c?.type === 'text' && c.text) parts.push(c.text);
        }
      }
    }
    if (parts.length > 0) return parts.join('');
  }
  if (Array.isArray(data?.outputs)) {
    const parts = data.outputs.filter((o) => o?.type === 'text' && o.text).map((o) => o.text);
    if (parts.length > 0) return parts.join('');
  }
  return '';
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  let body = {};
  if (req.method === 'POST') {
    try {
      body = await readJsonBody(req);
    } catch {
      body = {};
    }
  }

  const headerKey = (req.headers['x-gemini-api-key'] || '').toString().trim();
  const serverKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  const apiKey = headerKey || serverKey;
  const keySource = headerKey ? 'browser_override' : serverKey ? 'server_env' : 'missing';

  const model = ALLOWED_MODELS.has(body.model) ? body.model : 'gemini-helium';
  const requestedVersion = body.apiVersion === 'v1beta' ? 'v1beta' : 'v1';

  if (!apiKey) {
    res.status(200).json({
      ok: false,
      keySource,
      hasServerKey: Boolean(serverKey),
      model,
      apiVersion: requestedVersion,
      error: 'No Gemini API key configured on server or browser.'
    });
    return;
  }

  const versionsToTry = requestedVersion === 'v1' ? ['v1', 'v1beta'] : ['v1beta', 'v1'];
  const startedAt = Date.now();
  let lastError = 'Unknown upstream error';
  let lastStatus = 500;

  for (const version of versionsToTry) {
    const endpoint = `https://generativelanguage.googleapis.com/${version}/interactions`;
    try {
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          model,
          input: 'Reply with exactly: FLUX_ONLINE',
          stream: false,
          store: false
        })
      });

      const latencyMs = Date.now() - startedAt;
      const text = await upstream.text();
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }

      if (upstream.ok) {
        res.status(200).json({
          ok: true,
          keySource,
          hasServerKey: Boolean(serverKey),
          model,
          apiVersion: version,
          httpStatus: upstream.status,
          latencyMs,
          reply: extractOutputText(parsed).trim() || 'OK',
          usage: parsed?.usage || null,
          checkedAt: new Date().toISOString()
        });
        return;
      }

      lastStatus = upstream.status;
      lastError = parsed?.error?.message || parsed?.message || text || `HTTP ${upstream.status}`;
      if (upstream.status !== 404) {
        break;
      }
    } catch (err) {
      lastStatus = 502;
      lastError = err?.message || 'Network error reaching Gemini API';
      break;
    }
  }

  res.status(200).json({
    ok: false,
    keySource,
    hasServerKey: Boolean(serverKey),
    model,
    apiVersion: requestedVersion,
    httpStatus: lastStatus,
    latencyMs: Date.now() - startedAt,
    error: lastError,
    checkedAt: new Date().toISOString()
  });
}
