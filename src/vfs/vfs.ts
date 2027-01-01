import JSZip from 'jszip';
import type { FileKind, ProjectMeta } from '../shared/types.ts';
import { dirnameVfs, isBinaryExtension, normalizeVfsPath } from './pathGuard.ts';

export interface VfsEntry {
  key: string; // `${projectId}::${path}`
  projectId: string;
  path: string;
  type: 'file' | 'dir';
  kind: FileKind;
  textContent?: string;
  binaryContent?: Uint8Array;
  size: number;
  sha256: string;
  updatedAt: number;
}

const DB_NAME = 'paperbuild_vfs_v1';
const DB_VERSION = 1;
const STORE_ENTRIES = 'entries';
const STORE_PROJECTS = 'projects';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const store = db.createObjectStore(STORE_ENTRIES, { keyPath: 'key' });
        store.createIndex('by_project', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function computeSha256(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

class VirtualFileSystem {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDb();
    }
    return this.dbPromise;
  }

  private entryKey(projectId: string, path: string): string {
    return `${projectId}::${path}`;
  }

  async listProjects(): Promise<ProjectMeta[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => {
        const list = (req.result as ProjectMeta[]) || [];
        list.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getProject(projectId: string): Promise<ProjectMeta | null> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(projectId);
      req.onsuccess = () => resolve((req.result as ProjectMeta) || null);
      req.onerror = () => reject(req.error);
    });
  }

  async saveProject(project: ProjectMeta): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(project);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteProject(projectId: string): Promise<void> {
    const entries = await this.listAllRawEntries(projectId);
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_ENTRIES, STORE_PROJECTS], 'readwrite');
      const entryStore = tx.objectStore(STORE_ENTRIES);
      for (const e of entries) {
        entryStore.delete(e.key);
      }
      tx.objectStore(STORE_PROJECTS).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Move a project (metadata + every file entry, including .git) to a new ID
   * in a single transaction. Used when a local copy's ID already belongs to a
   * different Supabase account: the content is kept, but under a fresh ID the
   * signed-in account actually owns, so it can sync and be deleted normally.
   */
  async rekeyProject(oldProjectId: string, newMeta: ProjectMeta): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_ENTRIES, STORE_PROJECTS], 'readwrite');
      const entryStore = tx.objectStore(STORE_ENTRIES);
      const projectStore = tx.objectStore(STORE_PROJECTS);
      const req = entryStore.index('by_project').getAll(oldProjectId);
      req.onsuccess = () => {
        for (const entry of req.result as VfsEntry[]) {
          entryStore.delete(entry.key);
          entryStore.put({
            ...entry,
            key: this.entryKey(newMeta.id, entry.path),
            projectId: newMeta.id,
          });
        }
        projectStore.delete(oldProjectId);
        projectStore.put(newMeta);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Project rekey was aborted.'));
    });
  }

  async listAllRawEntries(projectId: string): Promise<VfsEntry[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ENTRIES, 'readonly');
      const idx = tx.objectStore(STORE_ENTRIES).index('by_project');
      const req = idx.getAll(projectId);
      req.onsuccess = () => resolve((req.result as VfsEntry[]) || []);
      req.onerror = () => reject(req.error);
    });
  }

  async listFiles(projectId: string, includeGit = false): Promise<VfsEntry[]> {
    const all = await this.listAllRawEntries(projectId);
    return all
      .filter((e) => includeGit || (!e.path.startsWith('.git/') && e.path !== '.git'))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async getEntry(projectId: string, rawPath: string): Promise<VfsEntry | null> {
    const path = normalizeVfsPath(rawPath);
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ENTRIES, 'readonly');
      const req = tx.objectStore(STORE_ENTRIES).get(this.entryKey(projectId, path));
      req.onsuccess = () => resolve((req.result as VfsEntry) || null);
      req.onerror = () => reject(req.error);
    });
  }

  async readFile(projectId: string, rawPath: string): Promise<{ kind: FileKind; text?: string; binary?: Uint8Array }> {
    const entry = await this.getEntry(projectId, rawPath);
    if (!entry || entry.type !== 'file') {
      throw new Error(`File not found: ${rawPath}`);
    }
    if (entry.kind === 'binary') {
      return { kind: 'binary', binary: entry.binaryContent ?? new Uint8Array(0) };
    }
    return { kind: 'text', text: entry.textContent ?? '' };
  }

  async mkdir(projectId: string, rawPath: string): Promise<void> {
    const path = normalizeVfsPath(rawPath);
    const parts = path.split('/');
    const db = await this.getDb();
    const now = Date.now();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ENTRIES, 'readwrite');
      const store = tx.objectStore(STORE_ENTRIES);
      for (let i = 1; i <= parts.length; i++) {
        const sub = parts.slice(0, i).join('/');
        const entry: VfsEntry = {
          key: this.entryKey(projectId, sub),
          projectId,
          path: sub,
          type: 'dir',
          kind: 'text',
          size: 0,
          sha256: '',
          updatedAt: now,
        };
        store.put(entry);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async writeFile(
    projectId: string,
    rawPath: string,
    content: string | Uint8Array,
    explicitKind?: FileKind
  ): Promise<VfsEntry> {
    const path = normalizeVfsPath(rawPath);
    const parent = dirnameVfs(path);
    if (parent) {
      await this.mkdir(projectId, parent);
    }
    const kind: FileKind =
      explicitKind ?? (typeof content === 'string' && !isBinaryExtension(path) ? 'text' : 'binary');
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const sha256 = await computeSha256(bytes);
    const entry: VfsEntry = {
      key: this.entryKey(projectId, path),
      projectId,
      path,
      type: 'file',
      kind,
      textContent: kind === 'text' ? (typeof content === 'string' ? content : new TextDecoder().decode(content)) : undefined,
      binaryContent: kind === 'binary' ? bytes : undefined,
      size: bytes.byteLength,
      sha256,
      updatedAt: Date.now(),
    };
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ENTRIES, 'readwrite');
      tx.objectStore(STORE_ENTRIES).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return entry;
  }

  async deleteFile(projectId: string, rawPath: string): Promise<void> {
    const path = normalizeVfsPath(rawPath);
    const all = await this.listAllRawEntries(projectId);
    const toDelete = all.filter((e) => e.path === path || e.path.startsWith(`${path}/`));
    if (toDelete.length === 0) return;
    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ENTRIES, 'readwrite');
      const store = tx.objectStore(STORE_ENTRIES);
      for (const e of toDelete) {
        store.delete(e.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async rename(projectId: string, oldRawPath: string, newRawPath: string): Promise<void> {
    const oldPath = normalizeVfsPath(oldRawPath);
    const newPath = normalizeVfsPath(newRawPath);
    if (oldPath === newPath) return;

    const all = await this.listAllRawEntries(projectId);
    const matches = all.filter((e) => e.path === oldPath || e.path.startsWith(`${oldPath}/`));
    if (matches.length === 0) {
      throw new Error(`Path not found: ${oldPath}`);
    }
    const newParent = dirnameVfs(newPath);
    if (newParent) {
      await this.mkdir(projectId, newParent);
    }

    const db = await this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ENTRIES, 'readwrite');
      const store = tx.objectStore(STORE_ENTRIES);
      for (const entry of matches) {
        store.delete(entry.key);
        const suffix = entry.path.slice(oldPath.length);
        const targetPath = `${newPath}${suffix}`;
        const updated: VfsEntry = {
          ...entry,
          key: this.entryKey(projectId, targetPath),
          path: targetPath,
          updatedAt: Date.now(),
        };
        store.put(updated);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async exportZip(projectId: string): Promise<Blob> {
    const entries = await this.listFiles(projectId, false);
    const zip = new JSZip();
    for (const entry of entries) {
      if (entry.type === 'dir') continue;
      if (entry.kind === 'binary' && entry.binaryContent) {
        zip.file(entry.path, entry.binaryContent);
      } else {
        zip.file(entry.path, entry.textContent ?? '');
      }
    }
    return zip.generateAsync({ type: 'blob' });
  }

  async exportWorkspaceZip(): Promise<Blob> {
    const zip = new JSZip();
    const projects = await this.listProjects();
    for (const project of projects) {
      const folder = `${project.slug.replace(/[^a-zA-Z0-9._-]/g, '-') || 'project'}__${project.id}`;
      const entries = await this.listFiles(project.id, false);
      for (const entry of entries) {
        if (entry.type === 'dir') continue;
        const path = `${folder}/${entry.path}`;
        if (entry.kind === 'binary' && entry.binaryContent) {
          zip.file(path, entry.binaryContent);
        } else {
          zip.file(path, entry.textContent ?? '');
        }
      }
    }
    return zip.generateAsync({ type: 'blob' });
  }

  async importZip(projectId: string, file: File | ArrayBuffer): Promise<string[]> {
    const zip = await JSZip.loadAsync(file);
    const importedPaths: string[] = [];
    const entries = Object.values(zip.files);
    for (const zf of entries) {
      if (zf.dir) continue;
      let cleanPath: string;
      try {
        cleanPath = normalizeVfsPath(zf.name.replace(/^\/+/, ''));
      } catch {
        continue; // Skip unsafe paths inside archives
      }
      if (cleanPath.startsWith('.git/') || cleanPath.startsWith('__MACOSX/')) continue;
      if (isBinaryExtension(cleanPath)) {
        const bytes = await zf.async('uint8array');
        await this.writeFile(projectId, cleanPath, bytes, 'binary');
      } else {
        const text = await zf.async('string');
        await this.writeFile(projectId, cleanPath, text, 'text');
      }
      importedPaths.push(cleanPath);
    }
    return importedPaths;
  }
}

export const vfs = new VirtualFileSystem();
