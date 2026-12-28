/**
 * Google OAuth 2.0 & Gmail Sign-In controller for FLUX AI.
 * Supports:
 *  1. Full Server-Side Google OAuth 2.0 Authorization Code flow (/api/auth/google -> /api/auth/callback)
 *  2. Google Identity Services OAuth 2.0 popup (using Google OAuth Client ID — zero client secret needed!)
 *  3. Quick Gmail profile sign-in fallback when Google Cloud Client ID is not configured yet.
 */

import { saveSettings, state } from './state.js';

const STORAGE_AUTH_KEY = 'flux_auth_profile_v1';

function loadLocalProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveLocalProfile(profile) {
  try {
    if (profile) localStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(profile));
    else localStorage.removeItem(STORAGE_AUTH_KEY);
  } catch {
    // Ignore storage errors
  }
}

function loadGoogleGsiScript() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve(window.google);
    const existing = document.querySelector('script[data-flux-gsi]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google));
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In SDK')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-flux-gsi', '1');
    script.onload = () => resolve(window.google);
    script.onerror = () => reject(new Error('Failed to load Google Sign-In SDK'));
    document.head.appendChild(script);
  });
}

export function initGoogleAuth({ showToast, openModal, closeModal }) {
  const btnHeaderAuth = document.getElementById('btnHeaderAuth');
  const headerAuthAvatar = document.getElementById('headerAuthAvatar');
  const headerAuthLabel = document.getElementById('headerAuthLabel');

  const authSignedOutView = document.getElementById('authSignedOutView');
  const authSignedInView = document.getElementById('authSignedInView');
  const authProfileAvatar = document.getElementById('authProfileAvatar');
  const authProfileName = document.getElementById('authProfileName');
  const authProfileEmail = document.getElementById('authProfileEmail');
  const authProfileBadge = document.getElementById('authProfileBadge');

  const btnContinueGoogle = document.getElementById('btnContinueGoogle');
  const gsiButtonMount = document.getElementById('gsiButtonMount');
  const authClientIdInput = document.getElementById('authGoogleClientIdInput');
  const btnSaveGoogleClientId = document.getElementById('btnSaveGoogleClientId');
  const authOriginDisplay = document.getElementById('authOriginDisplay');
  const authRedirectDisplay = document.getElementById('authRedirectDisplay');
  const authOAuthConfigDetails = document.getElementById('authOAuthConfigDetails');

  const gmailQuickForm = document.getElementById('gmailQuickForm');
  const gmailNameInput = document.getElementById('gmailNameInput');
  const gmailEmailInput = document.getElementById('gmailEmailInput');
  const btnAuthSignOut = document.getElementById('btnAuthSignOut');

  let serverAuthConfig = {
    hasServerOAuth: false,
    clientId: '',
    redirectUri: `${window.location.origin}/api/auth/callback`,
    origin: window.location.origin
  };
  let currentUser = loadLocalProfile();

  function getActiveClientId() {
    return (serverAuthConfig.clientId || state.settings.googleClientId || '').trim();
  }

  function applyUser(user, { persistLocal = true } = {}) {
    currentUser = user;
    if (persistLocal) saveLocalProfile(user);

    if (user) {
      headerAuthLabel.textContent = user.name || user.email?.split('@')[0] || 'Account';
      if (user.picture) {
        headerAuthAvatar.src = user.picture;
        headerAuthAvatar.classList.remove('hidden');
        authProfileAvatar.src = user.picture;
        authProfileAvatar.classList.remove('hidden');
      } else {
        headerAuthAvatar.classList.add('hidden');
        authProfileAvatar.classList.add('hidden');
      }

      authProfileName.textContent = user.name || 'Google User';
      authProfileEmail.textContent = user.email || '';
      authProfileBadge.textContent =
        user.provider === 'google-oauth2' ? 'Verified · Google OAuth 2.0' : 'Gmail Profile';

      authSignedOutView.classList.add('hidden');
      authSignedInView.classList.remove('hidden');

      if (user.name && (!state.settings.displayName || state.settings.displayName === 'JETHA')) {
        saveSettings({ displayName: user.name.split(' ')[0] });
      }
    } else {
      headerAuthLabel.textContent = 'Sign in';
      headerAuthAvatar.classList.add('hidden');
      authSignedOutView.classList.remove('hidden');
      authSignedInView.classList.add('hidden');
    }
  }

  async function mountGsiButtonIfReady() {
    const cid = getActiveClientId();
    if (!gsiButtonMount) return;
    gsiButtonMount.innerHTML = '';

    if (serverAuthConfig.hasServerOAuth) {
      btnContinueGoogle.classList.remove('hidden');
      return;
    }

    if (!cid) {
      btnContinueGoogle.classList.remove('hidden');
      return;
    }

    try {
      const google = await loadGoogleGsiScript();
      google.accounts.id.initialize({
        client_id: cid,
        callback: async (response) => {
          if (!response?.credential) return;
          try {
            const res = await fetch('/api/auth?action=gis_token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential: response.credential, clientId: cid })
            });
            const data = await res.json();
            if (!res.ok || !data?.ok) {
              throw new Error(data?.error || 'Google sign-in verification failed');
            }
            applyUser(data.user);
            closeModal('authModal');
            showToast(`Signed in with Google as ${data.user.email}`, 'success');
          } catch (err) {
            showToast(`Google Sign-In failed: ${err.message}`, 'error');
          }
        }
      });
      google.accounts.id.renderButton(gsiButtonMount, {
        theme: 'filled_black',
        size: 'large',
        text: 'continue_with',
        shape: 'pill',
        width: 340
      });
      btnContinueGoogle.classList.add('hidden');
    } catch {
      btnContinueGoogle.classList.remove('hidden');
    }
  }

  function openAuthModal() {
    if (authOriginDisplay) authOriginDisplay.textContent = serverAuthConfig.origin || window.location.origin;
    if (authRedirectDisplay) authRedirectDisplay.textContent = serverAuthConfig.redirectUri || `${window.location.origin}/api/auth/callback`;
    if (authClientIdInput) authClientIdInput.value = getActiveClientId();
    applyUser(currentUser, { persistLocal: false });
    openModal('authModal');
    if (!currentUser) {
      mountGsiButtonIfReady();
    }
  }

  btnHeaderAuth?.addEventListener('click', openAuthModal);

  btnContinueGoogle?.addEventListener('click', async () => {
    if (serverAuthConfig.hasServerOAuth) {
      window.location.href = '/api/auth/google';
      return;
    }
    const cid = getActiveClientId();
    if (cid) {
      await mountGsiButtonIfReady();
      try {
        window.google?.accounts?.id?.prompt();
      } catch {
        // Rendered button is visible
      }
      return;
    }
    if (authOAuthConfigDetails) {
      authOAuthConfigDetails.open = true;
    }
    showToast('Paste your Google OAuth 2.0 Client ID below (or sign in with Gmail right now).', 'info');
    authClientIdInput?.focus();
  });

  btnSaveGoogleClientId?.addEventListener('click', async () => {
    const cid = (authClientIdInput?.value || '').trim();
    if (!cid || !cid.includes('.apps.googleusercontent.com')) {
      showToast('Enter a valid Google OAuth 2.0 Client ID (ends with .apps.googleusercontent.com).', 'error');
      return;
    }
    saveSettings({ googleClientId: cid });
    showToast('Saved Google OAuth 2.0 Client ID! Loading Google Sign-In...', 'success');
    await mountGsiButtonIfReady();
  });

  gmailQuickForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = (gmailEmailInput?.value || '').trim();
    const name = (gmailNameInput?.value || '').trim();
    if (!email || !email.includes('@')) {
      showToast('Enter a valid Gmail address (e.g. name@gmail.com).', 'error');
      return;
    }
    const displayName = name || email.split('@')[0];
    applyUser({
      sub: `gmail_${Date.now()}`,
      name: displayName,
      email,
      picture: '',
      provider: 'gmail-local'
    });
    gmailEmailInput.value = '';
    gmailNameInput.value = '';
    closeModal('authModal');
    showToast(`Signed in as ${email}`, 'success');
  });

  btnAuthSignOut?.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore offline logout
    }
    applyUser(null);
    closeModal('authModal');
    showToast('Signed out of FLUX AI', 'info');
  });

  // Sync session with backend /api/auth/me on startup and handle ?auth=success callback
  async function syncAuthSession() {
    try {
      const url = new URL(window.location.href);
      const authStatus = url.searchParams.get('auth');
      const authError = url.searchParams.get('auth_error');
      if (authStatus || authError) {
        url.searchParams.delete('auth');
        url.searchParams.delete('auth_error');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        if (authStatus === 'success') {
          showToast('Signed in with Google OAuth 2.0!', 'success');
        } else if (authError) {
          showToast(`Google Sign-In: ${authError}`, 'error');
        }
      }

      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        serverAuthConfig = {
          hasServerOAuth: Boolean(data.hasServerOAuth),
          clientId: data.clientId || '',
          redirectUri: data.redirectUri || `${window.location.origin}/api/auth/callback`,
          origin: data.origin || window.location.origin
        };
        if (data.user) {
          applyUser(data.user);
          return;
        }
      }
    } catch {
      // Offline / static preview
    }
    applyUser(currentUser, { persistLocal: false });
  }

  syncAuthSession();

  return {
    openAuthModal,
    getUser: () => currentUser
  };
}
