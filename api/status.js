/**
 * GET /api/status
 * Reports configured Gemini server key, Google OAuth 2.0 status, and supported models.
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
  const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const hasGoogleOAuth = Boolean(googleClientId && process.env.GOOGLE_CLIENT_SECRET);

  res.status(200).json({
    ok: true,
    app: 'FLUX AI',
    creator: 'JETHA HANSIKA (Grade 8)',
    hasServerKey,
    hasGoogleOAuth,
    googleClientId: googleClientId || '',
    defaultModel: 'gemini-helium',
    supportedModels: [
      { id: 'gemini-helium', label: 'Gemini Helium', badge: 'Fast Default' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', badge: 'High Quota Fast' },
      { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', badge: 'Ultra Fast Lite' },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', badge: 'Balanced Fast' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', badge: 'Frontier Fast' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', badge: 'Deep Reasoning' }
    ]
  });
}
