import { deleteFileFromDisk, syncFileToDisk } from './fs-bridge.js';
import { WORKSPACE_TEMPLATES } from './templates.js';

const STORAGE_PROJECTS_KEY = 'flux_projects_v2';
const STORAGE_SETTINGS_KEY = 'flux_settings_v2';
const STORAGE_ACTIVE_KEY = 'flux_active_v2';
const STORAGE_AUTOMATIONS_KEY = 'flux_automations_v2';
const STORAGE_LOGS_KEY = 'flux_request_logs_v2';
const STORAGE_INTEGRATIONS_KEY = 'flux_integrations_v2';
const STORAGE_LINKS_KEY = 'flux_links_v2';

const listeners = new Map();

export function on(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => listeners.get(event)?.delete(handler);
}

export function emit(event, payload) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(payload);
    } catch (err) {
      console.error(`State listener error (${event}):`, err);
    }
  }
}

export function createConversationObject(title = 'New Conversation') {
  return {
    id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    messages: [],
    previousInteractionId: null,
    updatedAt: Date.now()
  };
}

function createProjectFromTemplate(templateId = 'empty', customName = 'FLUX AI', icon = 'cloud', initialFiles = null) {
  const tpl = WORKSPACE_TEMPLATES.find((t) => t.id === templateId) || WORKSPACE_TEMPLATES[0];
  const files = initialFiles ? { ...initialFiles } : { ...tpl.files };
  const fileNames = Object.keys(files);
  const firstFile = fileNames[0] || '';
  const initialConv = createConversationObject('New Conversation');
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: customName?.trim() || tpl.name,
    icon,
    branch: 'main',
    localFolderName: '',
    files,
    openTabs: firstFile ? [firstFile] : [],
    activeFile: firstFile,
    conversations: [initialConv],
    activeConversationId: initialConv.id,
    updatedAt: Date.now()
  };
}

const DEFAULT_AUTOMATIONS = [
  {
    id: 'auto_polish',
    title: 'Polish UI & Responsive Design',
    description: 'Audit spacing, typography, dark contrast, and mobile breakpoints across all workspace files.',
    prompt: 'Inspect all files in this workspace, refine the typography, spacing, micro-interactions, and responsive mobile layout, and update the files cleanly.'
  },
  {
    id: 'auto_dark_light',
    title: 'Add Dark & Light Theme Switcher',
    description: 'Add a persistent theme toggle button with smooth CSS variable transitions.',
    prompt: 'Add a clean dark/light theme switcher button to the active app with localStorage persistence and accessible contrast in both themes.'
  },
  {
    id: 'auto_debug',
    title: 'Code Audit & Bug Fix Sweep',
    description: 'Review JavaScript and HTML for edge cases, accessibility issues, and runtime errors.',
    prompt: 'Read all files in this project, check for bugs, broken event listeners, accessibility issues, or edge cases, and patch any problems you find.'
  },
  {
    id: 'auto_landing',
    title: 'Generate Modern Product Landing Page',
    description: 'Turn the current workspace into a crisp, responsive SaaS landing page with interactive features.',
    prompt: 'Redesign this workspace into a modern, interactive product landing page with a hero, interactive pricing toggle, feature highlights, and smooth animations.'
  }
];

function loadSettings() {
  const defaults = {
    displayName: 'JETHA',
    apiKey: '',
    model: 'gemini-helium',
    thinkingEffort: 'low',
    apiVersion: 'v1',
    thinkingSummaries: true,
    envMode: 'Remote',
    execMode: 'Turbo',
    searchGrounding: false,
    theme: 'dark',
    customSystemPrompt: '',
    maxAgentSteps: 10,
    adminPinHash: '',
    googleClientId: ''
  };
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function loadRequestLogs() {
  try {
    const raw = localStorage.getItem(STORAGE_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isUntouchedLegacyStarter(files) {
  if (!files || typeof files !== 'object') return false;
  const keys = Object.keys(files);
  if (keys.length !== 3) return false;
  return (
    typeof files['index.html'] === 'string' &&
    files['index.html'].includes('<title>Aether Workspace Starter</title>') &&
    files['index.html'].includes('Aether IDE Sandbox')
  );
}

function isUntouchedDefaultProject(proj) {
  if (!proj || typeof proj !== 'object') return false;
  const isDefaultName = proj.name === 'FLUX AI' || proj.name === 'Flux' || proj.name === 'Aether Launchpad';
  const fileCount = Object.keys(proj.files || {}).length;
  const hasRealMessages = (proj.conversations || []).some((c) => (c.messages || []).length > 0);
  return isDefaultName && fileCount === 0 && !hasRealMessages;
}

function loadProjects() {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = [];
        for (const p of parsed) {
          if (!Array.isArray(p.conversations) || p.conversations.length === 0) {
            const c = createConversationObject('New Conversation');
            p.conversations = [c];
            p.activeConversationId = c.id;
          }
          if (isUntouchedLegacyStarter(p.files)) {
            p.files = {};
            p.openTabs = [];
            p.activeFile = '';
          }
          if (!isUntouchedDefaultProject(p)) {
            cleaned.push(p);
          }
        }
        return cleaned;
      }
    }
  } catch {
    // Fallback
  }
  return [];
}

function loadAutomations() {
  try {
    const raw = localStorage.getItem(STORAGE_AUTOMATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback
  }
  return DEFAULT_AUTOMATIONS;
}

function loadIntegrations() {
  const defaults = {
    vercel: { connected: false, token: '', teamId: '', username: '' },
    github: { connected: false, token: '', username: '' },
    customConnectors: [],
    alwaysAllowedTools: []
  };
  try {
    const raw = localStorage.getItem(STORAGE_INTEGRATIONS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      vercel: { ...defaults.vercel, ...(parsed.vercel || {}) },
      github: { ...defaults.github, ...(parsed.github || {}) },
      customConnectors: Array.isArray(parsed.customConnectors) ? parsed.customConnectors : [],
      alwaysAllowedTools: Array.isArray(parsed.alwaysAllowedTools) ? parsed.alwaysAllowedTools : []
    };
  } catch {
    return defaults;
  }
}

function loadLinks() {
  try {
    const raw = localStorage.getItem(STORAGE_LINKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const state = {
  projects: loadProjects(),
  activeProjectId: null,
  activeConversationId: null,
  settings: loadSettings(),
  automations: loadAutomations(),
  requestLogs: loadRequestLogs(),
  integrations: loadIntegrations(),
  links: loadLinks(),
  sessionAllowedTools: new Set(),
  pendingApproval: null,
  hasServerKey: false,
  isGenerating: false,
  drawerOpen: false,
  drawerTab: 'preview',
  attachedFiles: [],
  attachedImages: [],
  consoleLogs: [],
  navHistory: [],
  navIndex: -1
};

export function saveIntegrations() {
  try {
    localStorage.setItem(STORAGE_INTEGRATIONS_KEY, JSON.stringify(state.integrations));
  } catch {
    // Ignore
  }
  emit('integrations:change', state.integrations);
}

export function addProjectLink({ title, url, kind = 'web' }) {
  if (!url) return;
  const cleanUrl = String(url).trim();
  const exists = state.links.find((l) => l.url === cleanUrl);
  if (exists) {
    exists.title = title || exists.title;
    exists.updatedAt = Date.now();
  } else {
    state.links.unshift({
      id: `lnk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: title || cleanUrl.replace(/^https?:\/\//, ''),
      url: cleanUrl,
      kind,
      updatedAt: Date.now()
    });
  }
  if (state.links.length > 30) state.links = state.links.slice(0, 30);
  try {
    localStorage.setItem(STORAGE_LINKS_KEY, JSON.stringify(state.links));
  } catch {
    // Ignore
  }
  emit('links:change', state.links);
}

export function allowToolForever(toolKey) {
  if (!state.integrations.alwaysAllowedTools.includes(toolKey)) {
    state.integrations.alwaysAllowedTools.push(toolKey);
    saveIntegrations();
  }
}

export function addRequestLog(entry) {
  state.requestLogs.unshift({
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    time: new Date().toISOString(),
    ...entry
  });
  if (state.requestLogs.length > 200) {
    state.requestLogs = state.requestLogs.slice(0, 200);
  }
  try {
    localStorage.setItem(STORAGE_LOGS_KEY, JSON.stringify(state.requestLogs));
  } catch {
    // Ignore storage quota errors
  }
  emit('logs:change', state.requestLogs);
}

export function clearRequestLogs() {
  state.requestLogs = [];
  try {
    localStorage.removeItem(STORAGE_LOGS_KEY);
  } catch {
    // Ignore
  }
  emit('logs:change', state.requestLogs);
}

// Restore active project only if user actually has saved projects
const savedActive = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_ACTIVE_KEY) || '{}');
  } catch {
    return {};
  }
})();

const initialProject =
  state.projects.find((p) => p.id === savedActive.projectId) || state.projects[0] || null;

if (initialProject) {
  state.activeProjectId = initialProject.id;
  let emptyConv = initialProject.conversations.find((c) => c.messages.length === 0);
  if (!emptyConv) {
    emptyConv = createConversationObject('New Conversation');
    initialProject.conversations.unshift(emptyConv);
  }
  initialProject.activeConversationId = emptyConv.id;
  state.activeConversationId = emptyConv.id;
  state.navHistory = [{ projectId: initialProject.id, conversationId: emptyConv.id }];
  state.navIndex = 0;
} else {
  state.activeProjectId = null;
  state.activeConversationId = null;
  state.navHistory = [];
  state.navIndex = -1;
}

export function saveProjects() {
  try {
    localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(state.projects));
    localStorage.setItem(
      STORAGE_ACTIVE_KEY,
      JSON.stringify({
        projectId: state.activeProjectId,
        conversationId: state.activeConversationId
      })
    );
  } catch (err) {
    console.warn('Failed to persist Flux projects:', err);
  }
}

export function saveSettings(patch = {}) {
  state.settings = { ...state.settings, ...patch };
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(state.settings));
  } catch (err) {
    console.warn('Failed to persist Flux settings:', err);
  }
  emit('settings:change', state.settings);
}

export function saveAutomations() {
  try {
    localStorage.setItem(STORAGE_AUTOMATIONS_KEY, JSON.stringify(state.automations));
  } catch {
    // Ignore
  }
  emit('automations:change', state.automations);
}

export function addCustomAutomation(title, prompt) {
  const item = {
    id: `auto_${Date.now()}`,
    title: title.trim(),
    description: prompt.trim().slice(0, 110),
    prompt: prompt.trim()
  };
  state.automations.unshift(item);
  saveAutomations();
  return item;
}

export function getActiveProject() {
  if (!state.projects.length) return null;
  return state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
}

export function getActiveConversation() {
  const proj = getActiveProject();
  if (!proj) return null;
  return (
    proj.conversations.find((c) => c.id === state.activeConversationId) ||
    proj.conversations[0] ||
    null
  );
}

export function ensureActiveProject(suggestedName = 'Workspace') {
  const existing = getActiveProject();
  if (existing) return existing;
  return createNewProject('empty', suggestedName);
}

function pushHistory(projectId, conversationId) {
  const curr = state.navHistory[state.navIndex];
  if (curr && curr.projectId === projectId && curr.conversationId === conversationId) return;
  state.navHistory = state.navHistory.slice(0, state.navIndex + 1);
  state.navHistory.push({ projectId, conversationId });
  state.navIndex = state.navHistory.length - 1;
  emit('nav:change');
}

export function navigateBack() {
  if (state.navIndex <= 0) return;
  state.navIndex -= 1;
  const entry = state.navHistory[state.navIndex];
  selectConversation(entry.projectId, entry.conversationId, { recordHistory: false });
  emit('nav:change');
}

export function navigateForward() {
  if (state.navIndex >= state.navHistory.length - 1) return;
  state.navIndex += 1;
  const entry = state.navHistory[state.navIndex];
  selectConversation(entry.projectId, entry.conversationId, { recordHistory: false });
  emit('nav:change');
}

export function selectConversation(projectId, conversationId, { recordHistory = true } = {}) {
  const proj = state.projects.find((p) => p.id === projectId);
  if (!proj) return;
  const conv = proj.conversations.find((c) => c.id === conversationId) || proj.conversations[0];
  if (!conv) return;

  const projectChanged = state.activeProjectId !== proj.id;
  state.activeProjectId = proj.id;
  state.activeConversationId = conv.id;
  proj.activeConversationId = conv.id;
  if (recordHistory) pushHistory(proj.id, conv.id);

  saveProjects();
  if (projectChanged) {
    emit('project:change', proj);
  }
  emit('conversation:change', conv);
  emit('projects:list', state.projects);
}

export function startNewConversation(projectId = state.activeProjectId) {
  const proj = state.projects.find((p) => p.id === projectId) || getActiveProject();
  if (!proj) {
    emit('conversation:change', null);
    return null;
  }
  const existingEmpty = proj.conversations.find((c) => c.messages.length === 0);
  let targetConv = existingEmpty;
  if (!targetConv) {
    targetConv = createConversationObject('New Conversation');
    proj.conversations.unshift(targetConv);
  }
  selectConversation(proj.id, targetConv.id);
  return targetConv;
}

export function deleteConversation(projectId, conversationId) {
  const proj = state.projects.find((p) => p.id === projectId);
  if (!proj) return;
  proj.conversations = proj.conversations.filter((c) => c.id !== conversationId);
  if (proj.conversations.length === 0) {
    const fresh = createConversationObject('New Conversation');
    proj.conversations.push(fresh);
  }
  if (state.activeConversationId === conversationId) {
    selectConversation(proj.id, proj.conversations[0].id);
  } else {
    saveProjects();
    emit('projects:list', state.projects);
  }
}

export function deleteProject(projectId) {
  state.projects = state.projects.filter((p) => p.id !== projectId);
  if (state.projects.length === 0) {
    state.activeProjectId = null;
    state.activeConversationId = null;
    state.navHistory = [];
    state.navIndex = -1;
    saveProjects();
    emit('projects:list', state.projects);
    emit('project:change', null);
    emit('conversation:change', null);
    emit('nav:change');
    return;
  }
  if (state.activeProjectId === projectId) {
    const next = state.projects[0];
    selectConversation(next.id, next.activeConversationId || next.conversations[0]?.id);
  } else {
    saveProjects();
    emit('projects:list', state.projects);
  }
}

export function setActiveProject(projectId) {
  const proj = state.projects.find((p) => p.id === projectId);
  if (!proj) return;
  const targetConvId = proj.activeConversationId || proj.conversations[0]?.id;
  selectConversation(proj.id, targetConvId);
}

export function createNewProject(templateId = 'empty', name = '') {
  const cleanName = String(name || '').trim() || `Project ${state.projects.length + 1}`;
  const proj = createProjectFromTemplate(templateId, cleanName, 'folder');
  state.projects.unshift(proj);
  selectConversation(proj.id, proj.activeConversationId);
  emit('projects:list', state.projects);
  return proj;
}

export function renameActiveProject(newName) {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const proj = getActiveProject();
  if (!proj) return;
  proj.name = trimmed;
  proj.updatedAt = Date.now();
  saveProjects();
  emit('projects:list', state.projects);
}

export function setActiveFile(path) {
  const proj = getActiveProject();
  if (!proj || !(path in proj.files)) return;
  proj.activeFile = path;
  if (!proj.openTabs.includes(path)) {
    proj.openTabs.push(path);
  }
  saveProjects();
  emit('file:select', path);
}

export function closeTab(path) {
  const proj = getActiveProject();
  if (!proj) return;
  proj.openTabs = proj.openTabs.filter((t) => t !== path);
  if (proj.activeFile === path) {
    proj.activeFile = proj.openTabs[proj.openTabs.length - 1] || Object.keys(proj.files)[0] || '';
  }
  saveProjects();
  emit('files:change', { path, action: 'tab-close' });
}

export function upsertFile(path, content, { select = false, source = 'user', skipDisk = false } = {}) {
  const cleanPath = path.replace(/^\/+/, '').trim();
  if (!cleanPath) return false;
  const proj = ensureActiveProject('Workspace');
  const existed = cleanPath in proj.files;
  proj.files[cleanPath] = content;
  proj.updatedAt = Date.now();
  if (select || !proj.activeFile) {
    proj.activeFile = cleanPath;
    if (!proj.openTabs.includes(cleanPath)) {
      proj.openTabs.push(cleanPath);
    }
  }
  saveProjects();
  if (!skipDisk) {
    syncFileToDisk(cleanPath, content).catch((err) => {
      console.warn('Local folder sync failed:', err);
    });
  }
  emit('files:change', { path: cleanPath, existed, source });
  return true;
}

export function deleteFile(path, { skipDisk = false } = {}) {
  const proj = getActiveProject();
  if (!proj || !(path in proj.files)) return false;
  delete proj.files[path];
  proj.openTabs = proj.openTabs.filter((t) => t !== path);
  if (proj.activeFile === path) {
    proj.activeFile = proj.openTabs[0] || Object.keys(proj.files)[0] || '';
  }
  proj.updatedAt = Date.now();
  saveProjects();
  if (!skipDisk) {
    deleteFileFromDisk(path).catch((err) => {
      console.warn('Local folder delete failed:', err);
    });
  }
  emit('files:change', { path, action: 'delete' });
  return true;
}

export function bindLocalFolderToActiveProject(folderName, filesMap) {
  let proj = getActiveProject();
  if (!proj) {
    proj = createNewProject('empty', folderName || 'Local Folder');
  }
  proj.name = folderName || proj.name;
  proj.icon = 'folder';
  proj.localFolderName = folderName || '';
  proj.files = { ...(filesMap || {}) };
  const keys = Object.keys(proj.files);
  const preferred = keys.includes('index.html') ? 'index.html' : keys[0] || '';
  proj.activeFile = preferred;
  proj.openTabs = preferred ? [preferred] : [];
  proj.updatedAt = Date.now();
  saveProjects();
  emit('projects:list', state.projects);
  emit('project:change', proj);
  emit('folder:change', { name: folderName });
}

export function clearActiveWorkspaceFiles() {
  const proj = getActiveProject();
  if (!proj) return;
  proj.files = {};
  proj.openTabs = [];
  proj.activeFile = '';
  proj.updatedAt = Date.now();
  saveProjects();
  emit('files:change', { action: 'clear' });
}

export function hasConfiguredGeminiKey() {
  return Boolean(state.settings.apiKey?.trim() || state.hasServerKey);
}

export function formatRelativeTime(timestamp) {
  const diff = Math.max(0, Date.now() - Number(timestamp || Date.now()));
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}
