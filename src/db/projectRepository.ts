import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.ts';
import type { FileKind, ProjectMeta, ShareAccessLevel, SharedProjectLookupResponse } from '../shared/types.ts';
import { base64ToUint8, uint8ToBase64, vfs } from '../vfs/vfs.ts';

interface DbProjectRow {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  root_file: string;
  engine: 'pdflatex' | 'xelatex' | 'lualatex';
  drive_folder_id: string | null;
  last_synced_at: string | null;
  share_enabled?: boolean | null;
  share_token?: string | null;
  share_access?: ShareAccessLevel | null;
  share_allow_download?: boolean | null;
  created_at: string;
  updated_at: string;
}

interface DbProjectFileRow {
  id: string;
  project_id: string;
  owner_id: string;
  path: string;
  kind: FileKind;
  content: string;
  sha256: string;
  size: number;
  updated_at: string;
}

function requireSupabase() {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error('Supabase cloud storage is not configured.');
  }
  return supabase;
}

async function assertSupabaseOwner(ownerId: string): Promise<void> {
  const client = requireSupabase();
  const { data, error } = await client.auth.getUser();
  if (error) throw error;
  if (data.user?.id !== ownerId) {
    throw new Error('The active Supabase session does not match the project owner. Sign out and sign in again.');
  }
}

function rowToProjectMeta(row: DbProjectRow): ProjectMeta {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    rootFile: row.root_file,
    engine: row.engine,
    driveFolderId: row.drive_folder_id ?? undefined,
    lastSyncedAt: row.last_synced_at ? new Date(row.last_synced_at).getTime() : undefined,
    shareEnabled: Boolean(row.share_enabled),
    shareToken: row.share_token ?? undefined,
    shareAccess: row.share_access ?? 'public',
    shareAllowDownload: row.share_allow_download ?? true,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
  };
}

async function fetchSupabaseProjects(ownerId: string): Promise<ProjectMeta[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('projects')
    .select('*')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return ((data as DbProjectRow[]) ?? []).map(rowToProjectMeta);
}

export async function upsertSupabaseProject(project: ProjectMeta): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('projects').upsert({
    id: project.id,
    name: project.name,
    slug: project.slug,
    root_file: project.rootFile,
    engine: project.engine,
    drive_folder_id: project.driveFolderId ?? null,
    last_synced_at: project.lastSyncedAt ? new Date(project.lastSyncedAt).toISOString() : null,
    share_enabled: Boolean(project.shareEnabled),
    share_token: project.shareToken ?? null,
    share_access: project.shareAccess ?? 'public',
    share_allow_download: project.shareAllowDownload ?? true,
    created_at: new Date(project.createdAt).toISOString(),
    updated_at: new Date(project.updatedAt).toISOString(),
  });
  if (error) {
    if (error.code === '42501') {
      throw new Error(
        `Supabase denied access to project "${project.name}". Apply the latest supabase/schema.sql. If this local project was synced under another Supabase account, its ID may already belong to that account.`
      );
    }
    if (error.code === '23502' && error.message.includes('owner_id')) {
      throw new Error('Apply the latest supabase/schema.sql so project ownership defaults to the signed-in Supabase user.');
    }
    throw error;
  }
}

export async function deleteSupabaseProject(ownerId: string, projectId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('projects').delete().eq('id', projectId).eq('owner_id', ownerId);
  if (error) throw error;
}

export async function upsertSupabaseFile(
  projectId: string,
  path: string,
  kind: FileKind,
  content: string | Uint8Array,
  sha256: string,
  size: number
): Promise<void> {
  const client = requireSupabase();
  const serialized =
    kind === 'binary'
      ? uint8ToBase64(content instanceof Uint8Array ? content : new Uint8Array(0))
      : typeof content === 'string'
        ? content
        : new TextDecoder().decode(content);

  const { error } = await client.from('project_files').upsert(
    {
      id: `${projectId}::${path}`,
      project_id: projectId,
      path,
      kind,
      content: serialized,
      sha256,
      size,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'project_id,path' }
  );
  if (error) {
    if (error.code === '42501') {
      throw new Error('Supabase denied access to a project file. Apply the latest supabase/schema.sql and verify the project belongs to this account.');
    }
    if (error.code === '23502' && error.message.includes('owner_id')) {
      throw new Error('Apply the latest supabase/schema.sql so project ownership defaults to the signed-in Supabase user.');
    }
    throw error;
  }
}

export async function deleteSupabaseFile(ownerId: string, projectId: string, path: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('project_files')
    .delete()
    .eq('project_id', projectId)
    .eq('owner_id', ownerId)
    .or(`path.eq.${path},path.like.${path}/%`);
  if (error) throw error;
}

async function hydrateProjectFromSupabase(ownerId: string, projectId: string): Promise<void> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('project_files')
    .select('*')
    .eq('project_id', projectId)
    .eq('owner_id', ownerId);
  if (error) throw error;

  const rows = (data as DbProjectFileRow[]) ?? [];
  for (const row of rows) {
    const local = await vfs.getEntry(projectId, row.path);
    const remoteTs = new Date(row.updated_at).getTime();
    if (!local || (local.sha256 !== row.sha256 && remoteTs > local.updatedAt)) {
      if (row.kind === 'binary') {
        await vfs.writeFile(projectId, row.path, base64ToUint8(row.content), 'binary');
      } else {
        await vfs.writeFile(projectId, row.path, row.content, 'text');
      }
    }
  }
}

async function pushProjectContentsToSupabase(project: ProjectMeta): Promise<void> {
  await upsertSupabaseProject(project);
  const entries = await vfs.listFiles(project.id, false);
  for (const e of entries) {
    if (e.type !== 'file') continue;
    await upsertSupabaseFile(
      project.id,
      e.path,
      e.kind,
      e.kind === 'binary' ? (e.binaryContent ?? new Uint8Array(0)) : (e.textContent ?? ''),
      e.sha256,
      e.size
    );
  }
}

export async function pushProjectToSupabase(ownerId: string, project: ProjectMeta): Promise<void> {
  await assertSupabaseOwner(ownerId);
  await pushProjectContentsToSupabase(project);
}

export async function syncWorkspaceWithSupabase(ownerId: string): Promise<ProjectMeta[]> {
  await assertSupabaseOwner(ownerId);
  const remoteProjects = await fetchSupabaseProjects(ownerId);
  const localProjects = await vfs.listProjects();
  const localMap = new Map(localProjects.map((p) => [p.id, p]));
  const remoteMap = new Map(remoteProjects.map((p) => [p.id, p]));

  for (const rp of remoteProjects) {
    const lp = localMap.get(rp.id);
    if (!lp || rp.updatedAt >= lp.updatedAt) {
      await vfs.saveProject(rp);
    }
    await hydrateProjectFromSupabase(ownerId, rp.id);
  }

  for (const lp of localProjects) {
    if (!remoteMap.has(lp.id)) {
      await pushProjectContentsToSupabase(lp);
    }
  }

  return vfs.listProjects();
}

export async function fetchSharedProjectFromSupabase(shareToken: string): Promise<SharedProjectLookupResponse | null> {
  if (!supabase || !isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc('get_shared_project', { p_share_token: shareToken });
  if (error || !data) return null;
  return data as SharedProjectLookupResponse;
}
