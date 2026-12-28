import { WORKSPACE_TEMPLATES } from './templates.js';

const STORAGE_PROJECTS_KEY = 'aether_ide_projects_v1';
const STORAGE_SETTINGS_KEY = 'aether_ide_settings_v1';
const STORAGE_ACTIVE_ID_KEY = 'aether_ide_active_project_v1';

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

function createProjectFromTemplate(templateId, customName) {
  const tpl = WORKSPACE_TEMPLATES.find((t) => t.id === templateId) || WORKSPACE_TEMPLATES[0];
  const files = { ...tpl.files };
  const firstFile = Object.keys(files)[0] || 'index.html';
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: customName?.trim() || tpl.name,
    files,
    openTabs: [firstFile],
    activeFile: firstFile,
    messages: [],
    previousInteractionId: null,
    updatedAt: Date.now()
  };
}

function loadSettings() {
  const defaults = {
    apiKey: '',
    model: 'gemini-helium',
    apiVersion: 'v1',
    thinkingSummaries: true,
    theme: 'dark',
    searchGrounding: false
  };
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function loadProjects() {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to initial workspace
  }
  return [createProjectFromTemplate('launchpad', 'Aether Launchpad')];
}

export const state = {
  projects: loadProjects(),
  activeProjectId: null,
  settings: loadSettings(),
  hasServerKey: false,
  isGenerating: false,
  consoleLogs: []
};

const savedActiveId = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
state.activeProjectId = state.projects.some((p) => p.id === savedActiveId)
  ? savedActiveId
  : state.projects[0].id;

export function saveProjects() {
  try {
    localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(state.projects));
    localStorage.setItem(STORAGE_ACTIVE_ID_KEY, state.activeProjectId);
  } catch (err) {
    console.warn('Could not persist projects to localStorage:', err);
  }
}

export function saveSettings(patch = {}) {
  state.settings = { ...state.settings, ...patch };
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(state.settings));
  } catch (err) {
    console.warn('Could not persist settings to localStorage:', err);
  }
  emit('settings:change', state.settings);
}

export function getActiveProject() {
  return state.projects.find((p) => p.id === state.activeProjectId) || state.projects[0];
}

export function setActiveProject(projectId) {
  if (!state.projects.some((p) => p.id === projectId)) return;
  state.activeProjectId = projectId;
  saveProjects();
  emit('project:change', getActiveProject());
}

export function createNewProject(templateId, name) {
  const proj = createProjectFromTemplate(templateId, name);
  state.projects.unshift(proj);
  state.activeProjectId = proj.id;
  saveProjects();
  emit('projects:list', state.projects);
  emit('project:change', proj);
  return proj;
}

export function renameActiveProject(newName) {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const proj = getActiveProject();
  proj.name = trimmed;
  proj.updatedAt = Date.now();
  saveProjects();
  emit('projects:list', state.projects);
}

export function setActiveFile(path) {
  const proj = getActiveProject();
  if (!(path in proj.files)) return;
  proj.activeFile = path;
  if (!proj.openTabs.includes(path)) {
    proj.openTabs.push(path);
  }
  saveProjects();
  emit('file:select', path);
}

export function closeTab(path) {
  const proj = getActiveProject();
  proj.openTabs = proj.openTabs.filter((t) => t !== path);
  if (proj.activeFile === path) {
    proj.activeFile = proj.openTabs[proj.openTabs.length - 1] || Object.keys(proj.files)[0] || '';
  }
  saveProjects();
  emit('files:change', { path, action: 'tab-close' });
}

export function upsertFile(path, content, { select = false, source = 'user' } = {}) {
  const cleanPath = path.replace(/^\/+/, '').trim();
  if (!cleanPath) return false;
  const proj = getActiveProject();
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
  emit('files:change', { path: cleanPath, existed, source });
  return true;
}

export function deleteFile(path) {
  const proj = getActiveProject();
  if (!(path in proj.files)) return false;
  delete proj.files[path];
  proj.openTabs = proj.openTabs.filter((t) => t !== path);
  if (proj.activeFile === path) {
    proj.activeFile = proj.openTabs[0] || Object.keys(proj.files)[0] || '';
  }
  proj.updatedAt = Date.now();
  saveProjects();
  emit('files:change', { path, action: 'delete' });
  return true;
}

export function resetChat() {
  const proj = getActiveProject();
  proj.messages = [];
  proj.previousInteractionId = null;
  saveProjects();
  emit('chat:change', proj.messages);
}

export function hasConfiguredGeminiKey() {
  return Boolean(state.settings.apiKey?.trim() || state.hasServerKey);
}
