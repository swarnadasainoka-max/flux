/**
 * /api/auth
 * Production Google OAuth 2.0 + Google Identity Services (Gmail Sign-In) handler for FLUX AI:
 *  - GET  /api/auth?action=me        : Returns current signed-in Google user + OAuth config status
 *  - GET  /api/auth?action=login     : Redirects to official Google OAuth 2.0 consent screen
 *  - GET  /api/auth?action=callback  : Exchanges OAuth 2.0 code for Gmail profile & sets signed HttpOnly cookie
 *  - POST /api/auth?action=gis_token : Verifies Google Identity Services ID token (works with Client ID only!)
 *  - POST /api/auth?action=logout    : Clears session cookie
 */
import crypto from 'node:crypto';

const COOKIE_NAME = 'flux_oauth_session';
const STATE_COOKIE = 'flux_oauth_state';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

function getSessionSecret() {
  return (
    process.env.AUTH_SESSION_SECRET ||
    process.env.GOOGLE_CLIENT_SECRET ||
    process.env.GEMINI_API_KEY ||
    'flux-ai-jetha-hansika-grade8-session-key'
  );
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(payloadObj) {
  const payloadStr = base64UrlEncode(JSON.stringify(payloadObj));
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadStr)
    .digest('base64url');
  return `${payloadStr}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadStr, sig] = token.split('.');
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadStr)
    .digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function getOrigin(req) {
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'flux-ai-ide.vercel.app').toString().split(',')[0].trim();
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = (req.headers['x-forwarded-proto'] || (isLocal ? 'http' : 'https')).toString().split(',')[0].trim();
  return `${proto}://${host}`;
}

function buildCookie(name, value, maxAgeSec, isSecure) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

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

export default async function handler(req, res) {
  const url = new URL(req.url || '/api/auth', getOrigin(req));
  const action = (url.searchParams.get('action') || 'me').toLowerCase();
  const origin = getOrigin(req);
  const isSecure = origin.startsWith('https://');
  const redirectUri = `${origin}/api/auth/callback`;

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const hasServerOAuth = Boolean(clientId && clientSecret);

  res.setHeader('Cache-Control', 'no-store');

  // 1. Check current authenticated user + OAuth config
  if (action === 'me' || action === 'config') {
    const cookies = parseCookies(req);
    const session = verifyToken(cookies[COOKIE_NAME]);
    return res.status(200).json({
      ok: true,
      hasServerOAuth,
      clientId,
      redirectUri,
      origin,
      user: session
        ? {
            sub: session.sub,
            name: session.name,
            email: session.email,
            picture: session.picture || '',
            provider: session.provider || 'google'
          }
        : null
    });
  }

  // 2. Start Server-Side Google OAuth 2.0 Authorization Code flow
  if (action === 'login') {
    if (!hasServerOAuth) {
      res.statusCode = 302;
      res.setHeader('Location', '/?auth_error=oauth_not_configured');
      return res.end();
    }

    const stateNonce = crypto.randomBytes(16).toString('hex');
    const signedState = signToken({ nonce: stateNonce, exp: Date.now() + 10 * 60 * 1000 });

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('prompt', 'select_account');
    authUrl.searchParams.set('state', stateNonce);

    res.setHeader('Set-Cookie', buildCookie(STATE_COOKIE, signedState, 600, isSecure));
    res.statusCode = 302;
    res.setHeader('Location', authUrl.toString());
    return res.end();
  }

  // 3. Handle Google OAuth 2.0 Callback
  if (action === 'callback') {
    const code = url.searchParams.get('code') || '';
    const returnedState = url.searchParams.get('state') || '';
    const errParam = url.searchParams.get('error') || '';

    if (errParam || !code) {
      res.statusCode = 302;
      res.setHeader('Location', `/?auth_error=${encodeURIComponent(errParam || 'cancelled')}`);
      return res.end();
    }

    const cookies = parseCookies(req);
    const savedState = verifyToken(cookies[STATE_COOKIE]);
    if (!savedState || savedState.nonce !== returnedState) {
      res.statusCode = 302;
      res.setHeader('Location', '/?auth_error=invalid_state');
      return res.end();
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        })
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        res.statusCode = 302;
        res.setHeader('Location', '/?auth_error=token_exchange_failed');
        return res.end();
      }

      const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const profile = await userRes.json();
      if (!userRes.ok || !profile.email) {
        res.statusCode = 302;
        res.setHeader('Location', '/?auth_error=profile_fetch_failed');
        return res.end();
      }

      const sessionToken = signToken({
        sub: profile.sub,
        name: profile.name || profile.email.split('@')[0],
        email: profile.email,
        picture: profile.picture || '',
        provider: 'google-oauth2',
        exp: Date.now() + SESSION_TTL_SEC * 1000
      });

      res.setHeader('Set-Cookie', [
        buildCookie(COOKIE_NAME, sessionToken, SESSION_TTL_SEC, isSecure),
        buildCookie(STATE_COOKIE, '', 0, isSecure)
      ]);
      res.statusCode = 302;
      res.setHeader('Location', '/?auth=success');
      return res.end();
    } catch {
      res.statusCode = 302;
      res.setHeader('Location', '/?auth_error=network_error');
      return res.end();
    }
  }

  // 4. Verify Google Identity Services (OAuth 2.0 ID Token / Credential from browser popup)
  if (action === 'gis_token' && req.method === 'POST') {
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid JSON body' });
    }
    const credential = String(body.credential || '').trim();
    const expectedClientId = clientId || String(body.clientId || '').trim();
    if (!credential) {
      return res.status(400).json({ ok: false, error: 'Missing Google ID token credential' });
    }

    try {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
      );
      const info = await verifyRes.json();
      if (!verifyRes.ok || !info.email) {
        return res.status(401).json({ ok: false, error: info.error_description || 'Invalid Google token' });
      }
      if (expectedClientId && info.aud !== expectedClientId) {
        return res.status(401).json({ ok: false, error: 'Google token audience mismatch' });
      }

      const user = {
        sub: info.sub,
        name: info.name || info.email.split('@')[0],
        email: info.email,
        picture: info.picture || '',
        provider: 'google-oauth2'
      };

      const sessionToken = signToken({
        ...user,
        exp: Date.now() + SESSION_TTL_SEC * 1000
      });

      res.setHeader('Set-Cookie', buildCookie(COOKIE_NAME, sessionToken, SESSION_TTL_SEC, isSecure));
      return res.status(200).json({ ok: true, user });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err?.message || 'Google verification failed' });
    }
  }

  // 5. Sign Out
  if (action === 'logout') {
    res.setHeader('Set-Cookie', buildCookie(COOKIE_NAME, '', 0, isSecure));
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ ok: false, error: `Unknown auth action: ${action}` });
}
