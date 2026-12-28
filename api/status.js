/**
 * GET /api/status
 * Reports whether a server-side GEMINI_API_KEY is configured (never exposes the key).
 */
export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const hasServerKey = Boolean(
    process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  );

  res.status(200).json({
    ok: true,
    app: 'Flux',
    hasServerKey,
    defaultModel: 'gemini-helium',
    supportedModels: [
      { id: 'gemini-helium', label: 'Gemini Helium', badge: 'Default' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', badge: 'Frontier Fast' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', badge: 'Deep Reasoning' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', badge: 'Ultra Fast' }
    ]
  });
}
