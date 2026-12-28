/**
 * POST /api/gemini
 * Streaming proxy to the official Google Gemini Interactions API with automatic
 * v1 -> v1beta fallback if needed, and clean error reporting.
 */
const ALLOWED_API_VERSIONS = new Set(['v1', 'v1beta']);
const ALLOWED_MODELS = new Set([
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite'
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

async function callUpstream(version, apiKey, payload) {
  const headers = {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey
  };
  if (payload.stream) {
    headers.Accept = 'text/event-stream';
  }
  return fetch(`https://generativelanguage.googleapis.com/${version}/interactions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Gemini-Api-Key');
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  const headerKey = (req.headers['x-gemini-api-key'] || '').toString().trim();
  const apiKey = headerKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';

  if (!apiKey) {
    res.status(401).json({
      error: 'Missing Gemini API key. Add your key in Flux Settings or configure GEMINI_API_KEY in Vercel Environment Variables.'
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }

  const requestedVersion = ALLOWED_API_VERSIONS.has(body.apiVersion)
    ? body.apiVersion
    : 'v1';

  const model = typeof body.model === 'string' && body.model.trim()
    ? body.model.trim()
    : 'gemini-helium';

  const payload = {
    model: ALLOWED_MODELS.has(model) ? model : 'gemini-helium',
    input: body.input,
    stream: body.stream !== false
  };

  if (body.previous_interaction_id) payload.previous_interaction_id = body.previous_interaction_id;
  if (body.system_instruction) payload.system_instruction = body.system_instruction;
  if (Array.isArray(body.tools) && body.tools.length > 0) payload.tools = body.tools;
  if (body.generation_config && typeof body.generation_config === 'object') {
    payload.generation_config = { ...body.generation_config };
  }
  if (typeof body.store === 'boolean') payload.store = body.store;

  try {
    let upstream = await callUpstream(requestedVersion, apiKey, payload);

    // Fallback to v1beta if v1 returns 404 for a preview surface
    if (upstream.status === 404 && requestedVersion === 'v1') {
      upstream = await callUpstream('v1beta', apiKey, payload);
    }

    // Fallback if a model rejects thinking_level in generation_config
    if (upstream.status === 400 && payload.generation_config?.thinking_level) {
      const clonedError = await upstream.text();
      if (/thinking_level/i.test(clonedError)) {
        const retryPayload = {
          ...payload,
          generation_config: { ...payload.generation_config }
        };
        delete retryPayload.generation_config.thinking_level;
        if (Object.keys(retryPayload.generation_config).length === 0) {
          delete retryPayload.generation_config;
        }
        upstream = await callUpstream(requestedVersion, apiKey, retryPayload);
      } else {
        let parsedError;
        try {
          parsedError = JSON.parse(clonedError);
        } catch {
          parsedError = { error: { message: clonedError || 'Bad request (400)' } };
        }
        res.status(400).json(parsedError);
        return;
      }
    }

    if (!upstream.ok) {
      const errorText = await upstream.text();
      let parsedError;
      try {
        parsedError = JSON.parse(errorText);
      } catch {
        parsedError = { error: { message: errorText || `Upstream error (${upstream.status})` } };
      }
      res.status(upstream.status).json(parsedError);
      return;
    }

    if (!payload.stream) {
      const data = await upstream.text();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(200).send(data);
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    if (!upstream.body) {
      res.end();
      return;
    }

    const reader = upstream.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
      res.end();
    }
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({
        error: `Failed to reach Gemini API: ${err?.message || 'Network error'}`
      });
    } else {
      res.write(`event: error\ndata: ${JSON.stringify({ message: err?.message || 'Stream interrupted' })}\n\n`);
      res.end();
    }
  }
}
