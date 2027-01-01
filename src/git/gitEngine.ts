import { Buffer } from 'buffer';
import git from 'isomorphic-git';
import { createTwoFilesPatch } from 'diff';
import type { GitCommitInfo, GitFileStatus } from '../shared/types.ts';
import { createVfsGitFs } from '../vfs/vfsFsAdapter.ts';
import { vfs } from '../vfs/vfs.ts';

if (typeof globalThis !== 'undefined' && !(globalThis as unknown as { Buffer?: typeof Buffer }).Buffer) {
  (globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
}

const DEFAULT_AUTHOR = {
  name: 'PaperBuild Author',
  email: 'author@paperbuild.local',
};

export async function ensureGitRepo(projectId: string): Promise<void> {
  const fs = createVfsGitFs(projectId);
  const head = await vfs.getEntry(projectId, '.git/HEAD');
  if (!head) {
    await git.init({ fs, dir: '/', defaultBranch: 'main' });
    const files = await vfs.listFiles(projectId, false);
    const hasFiles = files.some((f) => f.type === 'file');
    if (hasFiles) {
      for (const f of files) {
        if (f.type === 'file') {
          await git.add({ fs, dir: '/', filepath: f.path });
        }
      }
      await git.commit({
        fs,
        dir: '/',
        message: 'Initial project snapshot',
        author: DEFAULT_AUTHOR,
      });
    }
  }
}

export async function getGitStatus(projectId: string): Promise<GitFileStatus[]> {
  await ensureGitRepo(projectId);
  const fs = createVfsGitFs(projectId);
  const matrix = await git.statusMatrix({ fs, dir: '/' });
  const results: GitFileStatus[] = [];

  for (const [filepath, headStatus, workdirStatus] of matrix) {
    if (filepath.startsWith('.git')) continue;
    // headStatus: 0 absent, 1 present; workdirStatus: 0 absent, 1 same as HEAD, 2 modified/new
    if (headStatus === 0 && workdirStatus > 0) {
      results.push({ path: filepath, status: 'added' });
    } else if (headStatus === 1 && workdirStatus === 0) {
      results.push({ path: filepath, status: 'deleted' });
    } else if (headStatus === 1 && workdirStatus === 2) {
      results.push({ path: filepath, status: 'modified' });
    }
  }

  return results.sort((a, b) => a.path.localeCompare(b.path));
}

export async function getGitHistory(projectId: string, depth = 30): Promise<GitCommitInfo[]> {
  await ensureGitRepo(projectId);
  const fs = createVfsGitFs(projectId);
  try {
    const commits = await git.log({ fs, dir: '/', depth });
    return commits.map((c) => ({
      oid: c.oid,
      message: c.commit.message.trim(),
      author: c.commit.author.name,
      timestamp: c.commit.author.timestamp * 1000,
    }));
  } catch {
    return [];
  }
}

export async function readFileAtCommit(projectId: string, oid: string, filepath: string): Promise<string> {
  const fs = createVfsGitFs(projectId);
  try {
    const { blob } = await git.readBlob({ fs, dir: '/', oid, filepath });
    return new TextDecoder().decode(blob);
  } catch {
    return '';
  }
}

export async function getUnifiedDiffAgainstHead(projectId: string, filepath?: string): Promise<string> {
  await ensureGitRepo(projectId);
  const fs = createVfsGitFs(projectId);
  const statuses = await getGitStatus(projectId);
  const targets = filepath ? statuses.filter((s) => s.path === filepath) : statuses;
  if (targets.length === 0) return '';

  let headOid: string | null = null;
  try {
    headOid = await git.resolveRef({ fs, dir: '/', ref: 'HEAD' });
  } catch {
    headOid = null;
  }

  const patches: string[] = [];
  for (const item of targets) {
    const before = headOid ? await readFileAtCommit(projectId, headOid, item.path) : '';
    let after = '';
    if (item.status !== 'deleted') {
      const entry = await vfs.getEntry(projectId, item.path);
      after = entry?.kind === 'text' ? entry.textContent ?? '' : '[binary file]';
    }
    patches.push(createTwoFilesPatch(`a/${item.path}`, `b/${item.path}`, before, after, 'HEAD', 'Working Tree'));
  }
  return patches.join('\n');
}

export async function commitAllChanges(
  projectId: string,
  message: string,
  authorName?: string,
  authorEmail?: string
): Promise<string> {
  await ensureGitRepo(projectId);
  const fs = createVfsGitFs(projectId);
  const matrix = await git.statusMatrix({ fs, dir: '/' });

  for (const [filepath, , workdirStatus] of matrix) {
    if (filepath.startsWith('.git')) continue;
    if (workdirStatus === 0) {
      await git.remove({ fs, dir: '/', filepath });
    } else {
      await git.add({ fs, dir: '/', filepath });
    }
  }

  const oid = await git.commit({
    fs,
    dir: '/',
    message: message.trim() || 'Checkpoint commit',
    author: {
      name: authorName || DEFAULT_AUTHOR.name,
      email: authorEmail || DEFAULT_AUTHOR.email,
    },
  });
  return oid;
}

export async function createPreAgentCheckpoint(projectId: string, runId: string): Promise<string> {
  const status = await getGitStatus(projectId);
  if (status.length > 0) {
    return commitAllChanges(projectId, `pre-agent/${runId}: auto-checkpoint`);
  }
  const fs = createVfsGitFs(projectId);
  try {
    return await git.resolveRef({ fs, dir: '/', ref: 'HEAD' });
  } catch {
    return commitAllChanges(projectId, `pre-agent/${runId}: baseline`);
  }
}

export async function rollbackToCommit(projectId: string, targetOid: string): Promise<void> {
  await ensureGitRepo(projectId);
  const fs = createVfsGitFs(projectId);

  // List files at target commit and current working tree
  const currentFiles = await vfs.listFiles(projectId, false);
  const targetFiles: string[] = [];

  async function walkTree(oid: string, prefix = '') {
    const { tree } = await git.readTree({ fs, dir: '/', oid });
    for (const entry of tree) {
      const fullPath = prefix ? `${prefix}/${entry.path}` : entry.path;
      if (entry.type === 'tree') {
        await walkTree(entry.oid, fullPath);
      } else if (entry.type === 'blob') {
        targetFiles.push(fullPath);
        const { blob } = await git.readBlob({ fs, dir: '/', oid: entry.oid });
        await vfs.writeFile(projectId, fullPath, blob);
      }
    }
  }

  const { commit } = await git.readCommit({ fs, dir: '/', oid: targetOid });
  await walkTree(commit.tree);

  const targetSet = new Set(targetFiles);
  for (const current of currentFiles) {
    if (current.type === 'file' && !targetSet.has(current.path)) {
      await vfs.deleteFile(projectId, current.path);
    }
  }

  await commitAllChanges(projectId, `Revert workspace to ${targetOid.slice(0, 7)}`);
}
