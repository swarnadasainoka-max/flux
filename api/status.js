/**
 * GET /api/status
 * Reports whether a server-side GEMINI_API_KEY is configured (never returns the key itself).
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
    app: 'Aether IDE',
    hasServerKey,
    defaultModel: 'gemini-helium',
    supportedModels: [
      {
        id: 'gemini-helium',
        label: 'Gemini Helium',
        badge: 'Default',
        description: 'Fast, token-efficient model for everyday coding and agentic workflows'
      },
      {
        id: 'gemini-4-neon',
        label: 'Gemini 4 Neon',
        badge: 'Frontier Fast',
        description: 'Frontier intelligence with fast end-to-end task completion'
      },
      {
        id: 'gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        badge: 'Deep Reasoning',
        description: 'Strongest reasoning model for complex multi-file architectures'
      },
      {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash-Lite',
        badge: 'Ultra Fast',
        description: 'Lowest-latency model for rapid iterations and small edits'
      }
    ]
  });
}
