/**
 * Universal Local Folder Bridge:
 * 1. Uses native File System Access API (showDirectoryPicker) when available (Chrome/Edge/Brave with flag).
 * 2. Falls back to Local PC Bridge (FluxPCBridge.exe) live disk read/write when connected!
 * 3. Falls back to standard browser <input webkitdirectory> folder picker so Brave, Firefox,
 *    and Safari NEVER hit a dead-end "unsupported browser" error!
 */

import { pcBridgeState, pcListDir, pcPickFolder, pcReadFile, pcWriteFile } from './pc-bridge.js';

const TEXT_EXTENSIONS = new Set([
  'html', 'htm', 'css', 'scss', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'json', 'md', 'txt', 'svg', 'xml', 'yml', 'yaml', 'env', 'gitignore',
  'py', 'php', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'cs', 'sh', 'bat', 'ps1', 'sql', 'toml'
]);

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.vercel', '.cache', '__pycache__', 'venv', '.venv', 'target'
]);

const MAX_READ_FILES = 120;
const MAX_FILE_BYTES = 512 * 1024; // 512 KB per text file

let activeDirHandle = null;
let activePcDirPath = '';
let activeDirName = '';
let activeSyncMode = 'none'; // 'native' | 'pc_bridge' | 'import' | 'none'

export function supportsNativeDirectoryPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function getConnectedFolderInfo() {
  return {
    connected: activeSyncMode === 'native' || activeSyncMode === 'pc_bridge',
    mode: activeSyncMode,
    name: activeDirName,
    pcPath: activePcDirPath
  };
}

export function disconnectLocalFolder() {
  activeDirHandle = null;
  activePcDirPath = '';
  activeDirName = '';
  activeSyncMode = 'none';
}

function isReadableTextFile(filename) {
  const lower = filename.toLowerCase();
  if (lower === 'dockerfile' || lower === 'makefile' || lower === 'readme') return true;
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return TEXT_EXTENSIONS.has(lower.slice(dot + 1));
}

async function readDirRecursive(dirHandle, prefix = '', filesMap = {}, counter = { n: 0 }) {
  for await (const [name, handle] of dirHandle.entries()) {
    if (counter.n >= MAX_READ_FILES) break;
    if (handle.kind === 'directory') {
      if (IGNORED_DIRS.has(name) || name.startsWith('.')) continue;
      await readDirRecursive(handle, prefix ? `${prefix}/${name}` : name, filesMap, counter);
    } else if (handle.kind === 'file') {
      if (!isReadableTextFile(name)) continue;
      try {
        const file = await handle.getFile();
        if (file.size > MAX_FILE_BYTES) continue;
        const relPath = prefix ? `${prefix}/${name}` : name;
        filesMap[relPath] = await file.text();
        counter.n += 1;
      } catch {
        // Skip unreadable file
      }
    }
  }
  return filesMap;
}

function pickFolderViaInputElement() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(val);
    };

    input.addEventListener('cancel', () => finish(null));
    input.addEventListener('change', async () => {
      const selected = Array.from(input.files || []);
      if (selected.length === 0) return finish(null);

      const filesMap = {};
      let rootName = 'Local Folder';
      let count = 0;

      for (const file of selected) {
        if (count >= MAX_READ_FILES) break;
        const relRaw = file.webkitRelativePath || file.name;
        const parts = relRaw.split('/').filter(Boolean);
        if (parts.length > 1) {
          rootName = parts[0];
        }
        const subParts = parts.length > 1 ? parts.slice(1) : parts;
        if (subParts.some((seg) => IGNORED_DIRS.has(seg) || seg.startsWith('.'))) continue;
        const fileName = subParts[subParts.length - 1];
        if (!isReadableTextFile(fileName) || file.size > MAX_FILE_BYTES) continue;

        try {
          filesMap[subParts.join('/')] = await file.text();
          count += 1;
        } catch {
          // Skip unreadable file
        }
      }

      activeDirHandle = null;
      activePcDirPath = '';
      activeDirName = rootName;
      activeSyncMode = 'import';
      finish({ name: rootName, files: filesMap, mode: 'import' });
    });

    input.click();
  });
}

async function pickFolderViaPcBridge() {
  let cleanDir = '';
  if (pcBridgeState.isDesktopApp) {
    const picked = await pcPickFolder();
    if (!picked?.ok || !picked.path) return null;
    cleanDir = String(picked.path).trim();
  } else {
    const suggested = pcBridgeState.config.defaultCwd || pcBridgeState.info?.cwd || '';
    const chosen = window.prompt(
      'Enter the full folder path on your PC (FluxPCBridge.exe will read & live-save directly there):',
      suggested
    );
    if (!chosen || !chosen.trim()) return null;
    cleanDir = chosen.trim();
  }

  const listed = await pcListDir(cleanDir);
  const filesMap = {};
  if (listed?.ok && Array.isArray(listed.entries)) {
    let count = 0;
    for (const entry of listed.entries) {
      if (count >= 40) break;
      if (entry.type === 'file' && isReadableTextFile(entry.name)) {
        const sep = cleanDir.includes('\\') ? '\\' : '/';
        const fullPath = `${cleanDir.replace(/[\\/]+$/, '')}${sep}${entry.name}`;
        const readRes = await pcReadFile(fullPath);
        if (readRes?.ok && typeof readRes.content === 'string') {
          filesMap[entry.name] = readRes.content;
          count += 1;
        }
      }
    }
  }

  const baseName = cleanDir.split(/[\\/]/).filter(Boolean).pop() || cleanDir;
  activeDirHandle = null;
  activePcDirPath = cleanDir;
  activeDirName = baseName;
  activeSyncMode = 'pc_bridge';
  return { name: baseName, files: filesMap, mode: 'pc_bridge', pcPath: cleanDir };
}

/**
 * Prompts the user to select a local folder using the best available method:
 * Desktop App Native Windows Dialog -> Browser Native FS -> PC Bridge -> Universal webkitdirectory.
 */
export async function pickLocalFolder() {
  // 0. Native Windows Explorer Folder Picker inside standalone FluxAI.exe Desktop App
  if (pcBridgeState.isDesktopApp) {
    return pickFolderViaPcBridge();
  }

  // 1. Native File System Access API (Chrome / Edge / Brave with flag)
  if (supportsNativeDirectoryPicker()) {
    let dirHandle;
    try {
      dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch (err) {
      if (err?.name === 'AbortError') return null;
      throw err;
    }

    if (typeof dirHandle.queryPermission === 'function') {
      const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && typeof dirHandle.requestPermission === 'function') {
        const req = await dirHandle.requestPermission({ mode: 'readwrite' });
        if (req !== 'granted') {
          throw new Error('Folder write permission was denied.');
        }
      }
    }

    activeDirHandle = dirHandle;
    activePcDirPath = '';
    activeDirName = dirHandle.name || 'Local Folder';
    activeSyncMode = 'native';
    const files = await readDirRecursive(dirHandle);
    return { name: activeDirName, files, mode: 'native' };
  }

  // 2. Live Local PC Bridge (works in Brave, Firefox, Safari — full real disk read/write!)
  if (pcBridgeState.connected) {
    return pickFolderViaPcBridge();
  }

  // 3. Universal browser folder picker (works in Brave, Firefox, Safari without any flags!)
  return pickFolderViaInputElement();
}

/**
 * Writes a file directly inside the connected local folder (Native FS or PC Bridge).
 */
export async function syncFileToDisk(relPath, content) {
  const clean = String(relPath || '').replace(/^\/+/, '').trim();
  if (!clean) return false;

  if (activeSyncMode === 'pc_bridge' && activePcDirPath && pcBridgeState.connected) {
    const sep = activePcDirPath.includes('\\') ? '\\' : '/';
    const relOs = sep === '\\' ? clean.replace(/\//g, '\\') : clean;
    const fullPath = `${activePcDirPath.replace(/[\\/]+$/, '')}${sep}${relOs}`;
    const res = await pcWriteFile(fullPath, content ?? '');
    return Boolean(res?.ok);
  }

  if (!activeDirHandle) return false;

  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) return false;

  let dir = activeDirHandle;
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await dir.getDirectoryHandle(segments[i], { create: true });
  }

  const fileName = segments[segments.length - 1];
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content ?? '');
  await writable.close();
  return true;
}

/**
 * Deletes a file inside the connected local folder.
 */
export async function deleteFileFromDisk(relPath) {
  if (!activeDirHandle) return false;
  const clean = String(relPath || '').replace(/^\/+/, '').trim();
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) return false;

  try {
    let dir = activeDirHandle;
    for (let i = 0; i < segments.length - 1; i++) {
      dir = await dir.getDirectoryHandle(segments[i], { create: false });
    }
    await dir.removeEntry(segments[segments.length - 1]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes all files in a workspace map into the connected local folder.
 */
export async function syncAllFilesToDisk(filesMap) {
  if (!activeDirHandle && !(activeSyncMode === 'pc_bridge' && activePcDirPath)) return 0;
  let count = 0;
  for (const [relPath, content] of Object.entries(filesMap || {})) {
    await syncFileToDisk(relPath, content);
    count += 1;
  }
  return count;
}
