import type { DriveFileMeta, ProjectMeta } from '../shared/types.ts';
import { isBinaryExtension } from '../vfs/pathGuard.ts';
import { computeSha256, vfs } from '../vfs/vfs.ts';
import {
  createFolder,
  downloadDriveFile,
  ensureProjectFolder,
  ensureRootFolder,
  findFolder,
  listDriveTree,
  uploadDriveFile,
} from './driveClient.ts';

interface LocalDriveSyncIndex {
  driveRootFolderId?: string;
  driveProjectFolderId?: string;
  driveFolderUrl?: string;
  folderIds: Record<string, string>;
  files: Record<string, DriveFileMeta>;
}

function getIndexKey(projectId: string): string {
  return `paperbuild_drive_sync_${projectId}`;
}

export function loadSyncIndex(projectId: string): LocalDriveSyncIndex {
  try {
    const raw = localStorage.getItem(getIndexKey(projectId));
    if (!raw) return { folderIds: {}, files: {} };
    return JSON.parse(raw) as LocalDriveSyncIndex;
  } catch {
    return { folderIds: {}, files: {} };
  }
}

function saveSyncIndex(projectId: string, index: LocalDriveSyncIndex): void {
  localStorage.setItem(getIndexKey(projectId), JSON.stringify(index));
}

async function ensureNestedFolderPath(
  token: string,
  projectFolderId: string,
  dirPath: string,
  folderCache: Record<string, string>
): Promise<string> {
  if (!dirPath) return projectFolderId;
  if (folderCache[dirPath]) return folderCache[dirPath];

  const parts = dirPath.split('/').filter(Boolean);
  let parentId = projectFolderId;
  let runningPath = '';
  for (const seg of parts) {
    runningPath = runningPath ? `${runningPath}/${seg}` : seg;
    if (folderCache[runningPath]) {
      parentId = folderCache[runningPath];
      continue;
    }
    const found = await findFolder(token, seg, parentId);
    const created = found ?? (await createFolder(token, seg, parentId));
    folderCache[runningPath] = created.id;
    parentId = created.id;
  }
  return parentId;
}

interface SyncProjectResult {
  uploaded: number;
  downloaded: number;
  conflicts: string[];
  driveFolderId: string;
  driveFolderUrl?: string;
}

// Queue Drive sync runs per project so edits during an upload are picked up by the next run.
const activeProjectSyncs = new Map<string, Promise<SyncProjectResult>>();

export async function syncProjectWithDrive(token: string, project: ProjectMeta): Promise<SyncProjectResult> {
  const previous = activeProjectSyncs.get(project.id);
  const runSync = () => runSyncProjectWithDrive(token, project);
  const run = (previous ? previous.then(runSync, runSync) : runSync()).finally(() => {
    if (activeProjectSyncs.get(project.id) === run) {
      activeProjectSyncs.delete(project.id);
    }
  });
  activeProjectSyncs.set(project.id, run);
  return run;
}

async function runSyncProjectWithDrive(token: string, project: ProjectMeta): Promise<SyncProjectResult> {
  const index = loadSyncIndex(project.id);

  // 1. Ensure PaperBuild/ root folder & PaperBuild/<slug>__<id>/ folder
  const rootFolder = await ensureRootFolder(token);
  index.driveRootFolderId = rootFolder.id;

  const projectFolder = await ensureProjectFolder(token, rootFolder.id, project.id, project.slug);
  index.driveProjectFolderId = projectFolder.id;
  index.driveFolderUrl = projectFolder.webViewLink;

  // 2. Fetch remote file tree & local VFS entries
  const remoteTree = await listDriveTree(token, projectFolder.id);
  Object.assign(index.folderIds, remoteTree.folderIds);

  const remoteByPath = new Map(remoteTree.files.map((f) => [f.path, f]));
  const localEntries = await vfs.listFiles(project.id, false);
  const localFiles = localEntries.filter((e) => e.type === 'file' && !e.path.includes('.conflict.'));
  const localByPath = new Map(localFiles.map((f) => [f.path, f]));

  let uploaded = 0;
  let downloaded = 0;
  const conflicts: string[] = [];

  // 3. Compare local vs remote for each local file
  for (const local of localFiles) {
    const prevMeta = index.files[local.path];
    const remote = remoteByPath.get(local.path);
    const localChanged = !prevMeta || prevMeta.sha256 !== local.sha256;
    const remoteTimeChanged = Boolean(
      remote && prevMeta?.driveModifiedTime && remote.modifiedTime !== prevMeta.driveModifiedTime
    );

    if (remote && localChanged && remoteTimeChanged) {
      // Verify actual remote content SHA-256 before declaring a conflict
      const binary = isBinaryExtension(local.path);
      const remoteData = await downloadDriveFile(token, remote.id, binary);
      const remoteSha256 = await computeSha256(remoteData);

      if (remoteSha256 === local.sha256) {
        // Content is identical; sync metadata only
        index.files[local.path] = {
          path: local.path,
          driveFileId: remote.id,
          driveModifiedTime: remote.modifiedTime,
          sha256: local.sha256,
          kind: local.kind,
        };
        continue;
      }

      if (prevMeta && remoteSha256 !== prevMeta.sha256) {
        // Genuine 3-way divergence: preserve remote as a conflict copy without overwriting local
        const dotIdx = local.path.lastIndexOf('.');
        const conflictPath =
          dotIdx > -1
            ? `${local.path.slice(0, dotIdx)}.conflict.${Date.now()}${local.path.slice(dotIdx)}`
            : `${local.path}.conflict.${Date.now()}`;
        await vfs.writeFile(project.id, conflictPath, remoteData, binary ? 'binary' : 'text');
        conflicts.push(local.path);
        continue;
      }
      // Otherwise remote content matches prevMeta.sha256 (only timestamp shifted), so upload local cleanly
    }

    if (!remote || localChanged) {
      const slashIdx = local.path.lastIndexOf('/');
      const dirPath = slashIdx === -1 ? '' : local.path.slice(0, slashIdx);
      const fileName = slashIdx === -1 ? local.path : local.path.slice(slashIdx + 1);
      const parentId = await ensureNestedFolderPath(token, projectFolder.id, dirPath, index.folderIds);

      const content =
        local.kind === 'binary' ? (local.binaryContent ?? new Uint8Array(0)) : (local.textContent ?? '');
      const mimeType = local.kind === 'binary' ? 'application/octet-stream' : 'text/plain';
      const item = await uploadDriveFile(token, parentId, fileName, content, mimeType, remote?.id);
      index.files[local.path] = {
        path: local.path,
        driveFileId: item.id,
        driveModifiedTime: item.modifiedTime,
        sha256: local.sha256,
        kind: local.kind,
      };
      uploaded++;
    }
  }

  // 4. Pull new or updated remote files that don't have local changes
  for (const remote of remoteTree.files) {
    if (remote.path.startsWith('.paperbuild/') || remote.path.includes('.conflict.')) continue;
    const local = localByPath.get(remote.path);
    const prevMeta = index.files[remote.path];
    const remoteNewOrChanged =
      !local || (prevMeta?.driveModifiedTime && remote.modifiedTime !== prevMeta.driveModifiedTime);
    const localUnmodified = !local || (prevMeta && prevMeta.sha256 === local.sha256);

    if (remoteNewOrChanged && localUnmodified) {
      const binary = isBinaryExtension(remote.path);
      const data = await downloadDriveFile(token, remote.id, binary);
      await vfs.writeFile(project.id, remote.path, data, binary ? 'binary' : 'text');
      const sha256 = await computeSha256(data);
      index.files[remote.path] = {
        path: remote.path,
        driveFileId: remote.id,
        driveModifiedTime: remote.modifiedTime,
        sha256,
        kind: binary ? 'binary' : 'text',
      };
      downloaded++;
    }
  }

  saveSyncIndex(project.id, index);

  return {
    uploaded,
    downloaded,
    conflicts,
    driveFolderId: projectFolder.id,
    driveFolderUrl: projectFolder.webViewLink,
  };
}
