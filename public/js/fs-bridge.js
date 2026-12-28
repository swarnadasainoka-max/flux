/**
 * Real Local Disk Folder Bridge using the browser File System Access API.
 * Allows users to pick a real folder on their computer so Flux reads existing
 * project files and writes/updates/deletes files directly on disk.
 */

const TEXT_EXTENSIONS = new Set([
  'html', 'htm', 'css', 'scss', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'json', 'md', 'txt', 'svg', 'xml', 'yml', 'yaml', 'env', 'gitignore',
  'py', 'php', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'sh', 'sql'
]);

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.vercel', '.cache', '__pycache__'
]);

const MAX_READ_FILES = 120;
const MAX_FILE_BYTES = 512 * 1024; // 512 KB per text file

let activeDirHandle = null;
let activeDirName = '';

export function supportsNativeDirectoryPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function getConnectedFolderInfo() {
  return {
    connected: Boolean(activeDirHandle),
    name: activeDirName
  };
}

export function disconnectLocalFolder() {
  activeDirHandle = null;
  activeDirName = '';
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

/**
 * Prompts the user to select a real local folder with read/write permission.
 * Returns { name, files } on success, or null if cancelled.
 */
export async function pickLocalFolder() {
  if (!supportsNativeDirectoryPicker()) {
    throw new Error('UNSUPPORTED_BROWSER');
  }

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
  activeDirName = dirHandle.name || 'Local Folder';
  const files = await readDirRecursive(dirHandle);
  return { name: activeDirName, files };
}

/**
 * Writes a file (creating any intermediate subfolders) directly inside the connected local folder.
 */
export async function syncFileToDisk(relPath, content) {
  if (!activeDirHandle) return false;
  const clean = String(relPath || '').replace(/^\/+/, '').trim();
  if (!clean) return false;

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
  if (!activeDirHandle) return 0;
  let count = 0;
  for (const [relPath, content] of Object.entries(filesMap || {})) {
    await syncFileToDisk(relPath, content);
    count += 1;
  }
  return count;
}
