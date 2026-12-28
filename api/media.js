/**
 * POST /api/media
 * Unified Gemini Creative Media Studio API for FLUX AI:
 *  - generate_image : Gemini Nano Banana 2.1 / 3.1 Flash Lite Image / Nano Banana 3
 *  - generate_logo  : Brand Logo (AI Image + optional crisp editable Vector SVG fallback)
 *  - generate_video : Gemini Omni 1.2 Flash (supports background job + async poll)
 *  - generate_audio : Gemini 3.8 Flash-Lite TTS / Flash TTS voiceover
 *  - generate_music : Lyria 3 Clip / Lyria 3.5 / Lyria 4 music generation
 *  - poll           : Poll a background video/music interaction until completed
 */

const IMAGE_MODELS = [
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
  'gemini-3-pro-image',
  'gemini-nano-banana-3'
];

const VIDEO_MODELS = [
  'gemini-omni-1.2-flash'
];

const TTS_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts'
];

const MUSIC_MODELS = [
  'lyria-3-clip-preview',
  'lyria-3.5',
  'lyria-4'
];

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

function extractMediaFromInteraction(data) {
  const media = [];
  const texts = [];

  const pushPart = (part) => {
    if (!part || typeof part !== 'object') return;
    if (part.type === 'text' && part.text) {
      texts.push(part.text);
    } else if (
      (part.type === 'image' || part.type === 'video' || part.type === 'audio') &&
      (part.data || part.uri)
    ) {
      media.push({
        kind: part.type,
        mimeType:
          part.mime_type ||
          (part.type === 'image'
            ? 'image/png'
            : part.type === 'video'
              ? 'video/mp4'
              : 'audio/mpeg'),
        data: part.data || '',
        uri: part.uri || ''
      });
    }
  };

  // Modern Interactions steps[] format
  if (Array.isArray(data?.steps)) {
    for (const step of data.steps) {
      if (Array.isArray(step?.content)) {
        for (const item of step.content) pushPart(item);
      }
    }
  }

  // Legacy / convenience fields
  if (Array.isArray(data?.outputs)) {
    for (const item of data.outputs) pushPart(item);
  }
  if (data?.output_image?.data) {
    pushPart({ type: 'image', ...data.output_image });
  }
  if (data?.output_video?.data) {
    pushPart({ type: 'video', ...data.output_video });
  }
  if (data?.output_audio?.data) {
    pushPart({ type: 'audio', ...data.output_audio });
  }

  return { media, text: texts.join('\n').trim() };
}

async function callGeminiInteraction(version, apiKey, payload) {
  return fetch(`https://generativelanguage.googleapis.com/${version}/interactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(payload)
  });
}

async function tryModels(models, apiKey, buildPayload, version = 'v1beta') {
  let lastError = 'Media generation failed.';
  let lastStatus = 500;

  for (const model of models) {
    const payload = buildPayload(model);
    let res = await callGeminiInteraction(version, apiKey, payload);
    if (res.status === 404 && version === 'v1') {
      res = await callGeminiInteraction('v1beta', apiKey, payload);
    }

    if (res.ok) {
      const json = await res.json();
      return { ok: true, modelUsed: model, data: json };
    }

    lastStatus = res.status;
    const errText = await res.text();
    try {
      const parsed = JSON.parse(errText);
      lastError = parsed?.error?.message || parsed?.message || errText;
    } catch {
      lastError = errText || `HTTP ${res.status}`;
    }

    // Retry next model on 403 (tier), 404 (not available), 429 (quota), 503 (overloaded), or 400 (unsupported format)
    if (![400, 403, 404, 429, 500, 503].includes(res.status)) {
      break;
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Gemini-Api-Key');
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed. Use POST.' });
    return;
  }

  const headerKey = (req.headers['x-gemini-api-key'] || '').toString().trim();
  const apiKey = headerKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  if (!apiKey) {
    res.status(401).json({ ok: false, error: 'Missing Gemini API key.' });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
    return;
  }

  const action = String(body.action || '').trim();
  const prompt = String(body.prompt || '').trim();

  try {
    // Poll async background job (video / music)
    if (action === 'poll') {
      const id = String(body.interactionId || '').trim();
      if (!id) return res.status(400).json({ ok: false, error: 'Missing interactionId' });

      const pollRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(id)}`,
        { headers: { 'x-goog-api-key': apiKey } }
      );
      const data = await pollRes.json().catch(() => ({}));
      if (!pollRes.ok) {
        return res.status(pollRes.status).json({
          ok: false,
          error: data?.error?.message || `Poll failed (${pollRes.status})`
        });
      }

      const status = data.status || 'in_progress';
      if (status === 'completed') {
        const extracted = extractMediaFromInteraction(data);
        return res.status(200).json({
          ok: true,
          status: 'completed',
          interactionId: id,
          media: extracted.media,
          text: extracted.text
        });
      }
      if (status === 'failed' || status === 'cancelled') {
        return res.status(200).json({
          ok: false,
          status,
          error: data?.error?.message || `Generation ${status}`
        });
      }
      return res.status(200).json({ ok: true, status, pending: true, interactionId: id });
    }

    // Proxy authenticated Gemini file URI when video/audio returns uri instead of inline base64
    if (action === 'fetch_uri') {
      const uri = String(body.uri || '').trim();
      if (!uri.startsWith('https://generativelanguage.googleapis.com/')) {
        return res.status(400).json({ ok: false, error: 'Invalid Gemini media URI' });
      }
      const dl = await fetch(uri, { headers: { 'x-goog-api-key': apiKey } });
      if (!dl.ok) {
        return res.status(dl.status).json({ ok: false, error: `Failed to fetch media URI (${dl.status})` });
      }
      const buf = Buffer.from(await dl.arrayBuffer());
      const mimeType = dl.headers.get('content-type') || 'application/octet-stream';
      return res.status(200).json({
        ok: true,
        mimeType,
        data: buf.toString('base64')
      });
    }

    if (!prompt) {
      return res.status(400).json({ ok: false, error: 'Missing creative prompt.' });
    }

    // 1. IMAGE / LOGO GENERATION
    if (action === 'generate_image' || action === 'generate_logo') {
      const aspectRatio = String(body.aspectRatio || (action === 'generate_logo' ? '1:1' : '16:9'));
      const imageSize = String(body.imageSize || '1K');
      const finalPrompt =
        action === 'generate_logo'
          ? `Design a clean, iconic, ultra-crisp professional brand logo: ${prompt}. Centered composition, high contrast, modern geometric vector aesthetic, studio-grade presentation.`
          : prompt;

      const result = await tryModels(
        IMAGE_MODELS,
        apiKey,
        (model) => ({
          model,
          input: finalPrompt,
          response_modalities: ['image'],
          response_format: {
            type: 'image',
            aspect_ratio: aspectRatio,
            image_size: imageSize
          }
        }),
        'v1beta'
      );

      if (!result.ok) {
        return res.status(result.status || 500).json({ ok: false, error: result.error });
      }

      const extracted = extractMediaFromInteraction(result.data);
      return res.status(200).json({
        ok: true,
        kind: 'image',
        modelUsed: result.modelUsed,
        media: extracted.media,
        text: extracted.text
      });
    }

    // 2. VIDEO GENERATION (Gemini Omni 1.2 Flash)
    if (action === 'generate_video') {
      const result = await tryModels(
        VIDEO_MODELS,
        apiKey,
        (model) => ({
          model,
          input: prompt,
          background: true,
          store: true
        }),
        'v1beta'
      );

      if (!result.ok) {
        return res.status(result.status || 500).json({ ok: false, error: result.error });
      }

      const status = result.data?.status || 'in_progress';
      if (status === 'completed') {
        const extracted = extractMediaFromInteraction(result.data);
        return res.status(200).json({
          ok: true,
          kind: 'video',
          status: 'completed',
          modelUsed: result.modelUsed,
          media: extracted.media,
          text: extracted.text
        });
      }

      return res.status(200).json({
        ok: true,
        kind: 'video',
        pending: true,
        status,
        interactionId: result.data?.id,
        modelUsed: result.modelUsed
      });
    }

    // 3. SPEECH / VOICEOVER GENERATION (Gemini 3.8 TTS)
    if (action === 'generate_audio') {
      const result = await tryModels(
        TTS_MODELS,
        apiKey,
        (model) => ({
          model,
          input: prompt,
          response_modalities: ['audio']
        }),
        'v1beta'
      );

      if (!result.ok) {
        return res.status(result.status || 500).json({ ok: false, error: result.error });
      }

      const extracted = extractMediaFromInteraction(result.data);
      return res.status(200).json({
        ok: true,
        kind: 'audio',
        modelUsed: result.modelUsed,
        media: extracted.media,
        text: extracted.text
      });
    }

    // 4. MUSIC GENERATION (Lyria)
    if (action === 'generate_music') {
      const result = await tryModels(
        MUSIC_MODELS,
        apiKey,
        (model) => ({
          model,
          input: prompt,
          background: true,
          store: true
        }),
        'v1beta'
      );

      if (!result.ok) {
        return res.status(result.status || 500).json({ ok: false, error: result.error });
      }

      const status = result.data?.status || 'in_progress';
      if (status === 'completed') {
        const extracted = extractMediaFromInteraction(result.data);
        return res.status(200).json({
          ok: true,
          kind: 'audio',
          status: 'completed',
          modelUsed: result.modelUsed,
          media: extracted.media,
          text: extracted.text
        });
      }

      return res.status(200).json({
        ok: true,
        kind: 'audio',
        pending: true,
        status,
        interactionId: result.data?.id,
        modelUsed: result.modelUsed
      });
    }

    return res.status(400).json({ ok: false, error: `Unsupported media action: ${action}` });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: `Media API error: ${err?.message || 'Network error'}`
    });
  }
}
