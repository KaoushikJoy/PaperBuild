import { Buffer } from 'buffer';
import { vfs } from './vfs.ts';
import { normalizeVfsPath } from './pathGuard.ts';

function stripRootPrefix(filepath: string): string {
  const parts = filepath.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (parts.some((seg) => seg === '..')) {
    throw new Error(`Relative segment ".." is not allowed in path: ${filepath}`);
  }
  return parts.join('/');
}

function makeErrno(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function makeStat(type: 'file' | 'dir', size: number, mtimeMs: number) {
  return {
    type,
    mode: type === 'dir' ? 0o040755 : 0o100644,
    size,
    ino: 0,
    mtimeMs,
    ctimeMs: mtimeMs,
    uid: 1000,
    gid: 1000,
    dev: 1,
    isFile: () => type === 'file',
    isDirectory: () => type === 'dir',
    isSymbolicLink: () => false,
  };
}

export function createVfsGitFs(projectId: string) {
  const promises = {
    async readFile(filepath: string, options?: { encoding?: string } | string): Promise<Uint8Array | string> {
      const rel = stripRootPrefix(filepath);
      if (!rel) throw makeErrno('EISDIR', 'Cannot read root directory');
      const entry = await vfs.getEntry(projectId, rel);
      if (!entry) throw makeErrno('ENOENT', `ENOENT: ${filepath}`);
      if (entry.type === 'dir') throw makeErrno('EISDIR', `EISDIR: ${filepath}`);

      const encoding = typeof options === 'string' ? options : options?.encoding;
      if (entry.kind === 'binary') {
        const bytes = entry.binaryContent ?? new Uint8Array(0);
        if (encoding === 'utf8') {
          return Buffer.from(bytes).toString('utf8');
        }
        return Buffer.from(bytes);
      }
      const text = entry.textContent ?? '';
      if (encoding === 'utf8') return text;
      return Buffer.from(text, 'utf8');
    },

    async writeFile(filepath: string, data: Uint8Array | string, options?: { encoding?: string } | string): Promise<void> {
      const rel = stripRootPrefix(filepath);
      if (!rel) throw makeErrno('EISDIR', 'Cannot write root directory');
      const isGitInternal = rel.startsWith('.git/') || rel === '.git';
      if (typeof data === 'string') {
        await vfs.writeFile(projectId, rel, data, isGitInternal ? 'text' : undefined);
        return;
      }
      const encoding = typeof options === 'string' ? options : options?.encoding;
      if (encoding === 'utf8') {
        await vfs.writeFile(projectId, rel, Buffer.from(data).toString('utf8'), 'text');
        return;
      }
      // Store git objects/packs as binary; source text files as text when valid UTF-8 and non-binary ext
      if (isGitInternal) {
        await vfs.writeFile(projectId, rel, new Uint8Array(data), 'binary');
      } else {
        await vfs.writeFile(projectId, rel, new Uint8Array(data));
      }
    },

    async unlink(filepath: string): Promise<void> {
      const rel = stripRootPrefix(filepath);
      if (!rel) throw makeErrno('EISDIR', 'Cannot unlink root directory');
      const entry = await vfs.getEntry(projectId, rel);
      if (!entry) throw makeErrno('ENOENT', `ENOENT: ${filepath}`);
      await vfs.deleteFile(projectId, rel);
    },

    async readdir(filepath: string): Promise<string[]> {
      const rel = stripRootPrefix(filepath);
      const all = await vfs.listAllRawEntries(projectId);
      if (rel === '') {
        const top = new Set<string>();
        for (const e of all) {
          const first = e.path.split('/')[0];
          if (first) top.add(first);
        }
        return Array.from(top).sort();
      }
      const cleanRel = normalizeVfsPath(rel);
      const target = all.find((e) => e.path === cleanRel);
      if (!target) throw makeErrno('ENOENT', `ENOENT: ${filepath}`);
      if (target.type !== 'dir') throw makeErrno('ENOTDIR', `ENOTDIR: ${filepath}`);

      const prefix = `${cleanRel}/`;
      const children = new Set<string>();
      for (const e of all) {
        if (e.path.startsWith(prefix)) {
          const rest = e.path.slice(prefix.length);
          const child = rest.split('/')[0];
          if (child) children.add(child);
        }
      }
      return Array.from(children).sort();
    },

    async mkdir(filepath: string): Promise<void> {
      const rel = stripRootPrefix(filepath);
      if (!rel) return;
      await vfs.mkdir(projectId, rel);
    },

    async rmdir(filepath: string): Promise<void> {
      const rel = stripRootPrefix(filepath);
      if (!rel) return;
      await vfs.deleteFile(projectId, rel);
    },

    async stat(filepath: string) {
      const rel = stripRootPrefix(filepath);
      if (rel === '') {
        return makeStat('dir', 0, Date.now());
      }
      const entry = await vfs.getEntry(projectId, rel);
      if (!entry) throw makeErrno('ENOENT', `ENOENT: ${filepath}`);
      return makeStat(entry.type, entry.size, entry.updatedAt);
    },

    async lstat(filepath: string) {
      return promises.stat(filepath);
    },

    async readlink(): Promise<string> {
      throw makeErrno('ENOSYS', 'Symlinks not supported');
    },

    async symlink(): Promise<void> {
      throw makeErrno('ENOSYS', 'Symlinks not supported');
    },

    async chmod(): Promise<void> {
      // No-op in browser VFS
    },
  };

  return { promises };
}
