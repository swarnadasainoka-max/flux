/**
 * POST /api/gemini
 * Low-latency streaming proxy to the official Google Gemini Interactions API with:
 * - In-memory 429 cooldown cache (instantly skips recently rate-limited models)
 * - Fast per-attempt connect timeout (never hangs 45s+ on stalled fallbacks)
 * - Automatic v1 -> v1beta fallback on 404 & thinking_level fallback on 400
 * - Smart fast-model 429/503 failover chain
 */
const ALLOWED_API_VERSIONS = new Set(['v1', 'v1beta']);
const ALLOWED_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it'
]);

// Fast, high-quota failover order (excludes slow deep-reasoning carbon from auto-fallback)
const FAST_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemma-4-31b-it'
];

// Remember models that returned 429 for 5 minutes so subsequent turns respond instantly
const rateLimitedUntil = new Map();
const COOLDOWN_MS = 5 * 60 * 1000;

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

async function callUpstream(version, apiKey, payload, timeoutMs = 20000) {
  const headers = {
    'Content-Type': 'application/json',
    'x-goog-api-key': apiKey
  };
  if (payload.stream) {
    headers.Accept = 'text/event-stream';
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`https://generativelanguage.googleapis.com/${version}/interactions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

async function attemptModelCall(version, apiKey, payload, timeoutMs) {
  let upstream;
  try {
    upstream = await callUpstream(version, apiKey, payload, timeoutMs);
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      upstream: null,
      status: isTimeout ? 504 : 502,
      errorText: isTimeout ? 'Upstream response timed out' : (err?.message || 'Network error')
    };
  }

  if (upstream.status === 404 && version === 'v1') {
    try {
      upstream = await callUpstream('v1beta', apiKey, payload, timeoutMs);
    } catch {
      return { upstream: null, status: 504, errorText: 'v1beta fallback timed out' };
    }
  }

  if (upstream.status === 400 && payload.generation_config?.thinking_level) {
    const clonedError = await upstream.text();
    if (/thinking_level|thinking/i.test(clonedError)) {
      const retryPayload = {
        ...payload,
        generation_config: { ...payload.generation_config }
      };
      delete retryPayload.generation_config.thinking_level;
      if (Object.keys(retryPayload.generation_config).length === 0) {
        delete retryPayload.generation_config;
      }
      try {
        upstream = await callUpstream(version, apiKey, retryPayload, timeoutMs);
      } catch {
        return { upstream: null, status: 504, errorText: 'Retry without thinking_level timed out' };
      }
    } else {
      return { upstream: null, status: 400, errorText: clonedError };
    }
  }

  return { upstream, status: upstream.status, errorText: null };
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

  const requestedModel =
    typeof body.model === 'string' && ALLOWED_MODELS.has(body.model.trim())
      ? body.model.trim()
      : 'gemini-helium';

  const basePayload = {
    model: requestedModel,
    input: body.input,
    stream: body.stream !== false
  };

  if (body.previous_interaction_id) basePayload.previous_interaction_id = body.previous_interaction_id;
  if (body.system_instruction) basePayload.system_instruction = body.system_instruction;
  if (Array.isArray(body.tools) && body.tools.length > 0) basePayload.tools = body.tools;
  if (body.generation_config && typeof body.generation_config === 'object') {
    basePayload.generation_config = { ...body.generation_config };
  }
  if (typeof body.store === 'boolean') basePayload.store = body.store;

  const autoFallback = body.autoFallback !== false;
  const now = Date.now();
  const rawOrder = autoFallback
    ? [requestedModel, ...FAST_FALLBACK_CHAIN.filter((m) => m !== requestedModel)]
    : [requestedModel];

  // Put non-cooldown models first so we skip known 429'd models immediately (0ms wasted!)
  const freshModels = rawOrder.filter((m) => (rateLimitedUntil.get(m) || 0) <= now);
  const cooledModels = rawOrder.filter((m) => (rateLimitedUntil.get(m) || 0) > now);
  const candidates = freshModels.length > 0 ? freshModels : cooledModels;

  try {
    let activeModel = requestedModel;
    let upstream = null;
    let lastStatus = 500;
    let lastErrorText = '';

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const switched = candidate !== requestedModel;
      const attemptPayload = { ...basePayload, model: candidate };

      if (switched) {
        delete attemptPayload.previous_interaction_id;
        if (
          Array.isArray(attemptPayload.input) &&
          attemptPayload.input.some((item) => item?.type === 'function_result')
        ) {
          const summaryLines = attemptPayload.input
            .map((item) => {
              if (item?.type === 'function_result') {
                return `Tool ${item.name} returned: ${JSON.stringify(item.result).slice(0, 4000)}`;
              }
              return item?.text || JSON.stringify(item);
            })
            .join('\n\n');
          attemptPayload.input = `Continue completing the user's request based on the latest tool results:\n\n${summaryLines}`;
        }
        // Keep fallback responses snappy
        if (attemptPayload.generation_config) {
          attemptPayload.generation_config = { ...attemptPayload.generation_config };
          if (candidate.startsWith('gemma-')) {
            delete attemptPayload.generation_config.thinking_level;
            delete attemptPayload.generation_config.thinking_summaries;
          } else if (attemptPayload.generation_config.thinking_level === 'high') {
            attemptPayload.generation_config.thinking_level = 'low';
          }
        }
      }

      // Generous 30s header timeout on primary for rich multi-file website builds, 20s on fallbacks
      const attempt = await attemptModelCall(requestedVersion, apiKey, attemptPayload, i === 0 ? 30000 : 20000);
      if (attempt.upstream && attempt.upstream.ok) {
        upstream = attempt.upstream;
        activeModel = candidate;
        rateLimitedUntil.delete(candidate);
        break;
      }

      lastStatus = attempt.status || 500;
      lastErrorText = attempt.errorText !== null
        ? attempt.errorText
        : attempt.upstream
          ? await attempt.upstream.text()
          : 'Upstream request failed';

      if (lastStatus === 429) {
        rateLimitedUntil.set(candidate, Date.now() + COOLDOWN_MS);
      }

      const shouldRetryNext =
        lastStatus === 429 ||
        lastStatus === 503 ||
        lastStatus === 504 ||
        (switched && (lastStatus === 404 || lastStatus === 403));

      if (!shouldRetryNext) {
        break;
      }
    }

    if (!upstream) {
      let parsedError;
      try {
        parsedError = JSON.parse(lastErrorText);
      } catch {
        parsedError = { error: { message: lastErrorText || `Upstream error (${lastStatus})` } };
      }
      res.status(lastStatus).json(parsedError);
      return;
    }

    res.setHeader('X-Flux-Model-Used', activeModel);

    if (!basePayload.stream) {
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

    if (activeModel !== requestedModel) {
      res.write(
        `data: ${JSON.stringify({
          event_type: 'flux.model_fallback',
          from: requestedModel,
          to: activeModel
        })}\n\n`
      );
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
