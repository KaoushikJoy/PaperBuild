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

interface DbProjectShareRow {
  project_id: string;
  permission: 'editor' | 'viewer';
  owner_email: string;
  owner_name: string;
}

export interface ProjectShareMember {
  email: string;
  permission: 'editor' | 'viewer';
  createdAt: number;
}

class SupabaseProjectIdConflictError extends Error {
  constructor(projectName: string) {
    super(
      `Supabase rejected saving "${projectName}": a project with this ID already exists under another account, so it cannot be claimed by this account.`
    );
    this.name = 'SupabaseProjectIdConflictError';
  }
}

/**
 * Map a projects-table write error to an actionable message. A 42501 here
 * means the signed-in account has no working INSERT/UPDATE RLS policy in the
 * live database — that is a database configuration problem (fix by re-running
 * supabase/schema.sql), NOT an ID ownership conflict, so it must not be
 * treated as one.
 */
function mapProjectWriteError(error: { code?: string; message: string }, projectName: string): Error {
  if (error.code === '42501') {
    return new Error(
      `Supabase rejected saving "${projectName}": your account cannot INSERT/UPDATE rows in the "projects" table (row-level security). Re-apply the latest supabase/schema.sql in the Supabase SQL Editor, then reload. (${error.message})`
    );
  }
  if (error.code === '23502' && error.message.includes('owner_id')) {
    return new Error('Apply the latest supabase/schema.sql so project ownership defaults to the signed-in Supabase user.');
  }
  return error instanceof Error ? error : new Error(error.message);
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

function rowToProjectMeta(
  row: DbProjectRow,
  currentUserId: string,
  share?: DbProjectShareRow
): ProjectMeta {
  const isOwner = row.owner_id === currentUserId;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    rootFile: row.root_file,
    engine: row.engine,
    ownerId: row.owner_id,
    ownerEmail: share?.owner_email,
    ownerName: share?.owner_name,
    shareRole: isOwner ? 'owner' : share?.permission ?? 'viewer',
    driveFolderId: isOwner ? row.drive_folder_id ?? undefined : undefined,
    lastSyncedAt:
      isOwner && row.last_synced_at ? new Date(row.last_synced_at).getTime() : undefined,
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
  const [projectsResult, sharesResult] = await Promise.all([
    client.from('projects').select('*').order('updated_at', { ascending: false }),
    client
      .from('project_shares')
      .select('project_id, permission, owner_email, owner_name')
      .eq('recipient_id', ownerId),
  ]);
  if (projectsResult.error) throw projectsResult.error;
  if (sharesResult.error) throw sharesResult.error;

  const sharesByProject = new Map(
    ((sharesResult.data as DbProjectShareRow[]) ?? []).map((share) => [share.project_id, share])
  );
  return ((projectsResult.data as DbProjectRow[]) ?? []).map((row) =>
    rowToProjectMeta(row, ownerId, sharesByProject.get(row.id))
  );
}

export async function upsertSupabaseProject(project: ProjectMeta, ownerId: string): Promise<void> {
  const client = requireSupabase();
  const row = {
    id: project.id,
    owner_id: ownerId,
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
  };

  // Insert first, update only on a primary-key clash. A plain INSERT either
  // succeeds, fails RLS (broken/missing INSERT policy in the live database —
  // surfaced as a configuration error, not an ownership conflict), or raises
  // 23505 because this ID already exists. Only then do we update, and only
  // if the row is actually ours; zero updated rows after a clash means the
  // ID belongs to another account.
  const { error: insertError } = await client.from('projects').insert(row);
  if (!insertError) return;
  if (insertError.code !== '23505') {
    throw mapProjectWriteError(insertError, project.name);
  }

  const { data, error: updateError } = await client
    .from('projects')
    .update(row)
    .eq('id', project.id)
    .eq('owner_id', ownerId)
    .select('id');
  if (updateError) {
    throw mapProjectWriteError(updateError, project.name);
  }
  if (!data || data.length === 0) {
    throw new SupabaseProjectIdConflictError(project.name);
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

export async function deleteSupabaseFile(projectId: string, path: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('project_files')
    .delete()
    .eq('project_id', projectId)
    .or(`path.eq.${path},path.like.${path}/%`);
  if (error) throw error;
}

async function hydrateProjectFromSupabase(projectId: string): Promise<void> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('project_files')
    .select('*')
    .eq('project_id', projectId);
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

async function pushProjectContentsToSupabase(project: ProjectMeta, ownerId: string): Promise<void> {
  if (project.shareRole === 'viewer') {
    throw new Error('This project is shared with you as view-only.');
  }
  if (!project.shareRole || project.shareRole === 'owner') {
    await upsertSupabaseProject(project, ownerId);
  }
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
  await pushProjectContentsToSupabase(project, ownerId);
}

export async function syncWorkspaceWithSupabase(ownerId: string): Promise<ProjectMeta[]> {
  await assertSupabaseOwner(ownerId);
  const remoteProjects = await fetchSupabaseProjects(ownerId);
  const localProjects = await vfs.listProjects();
  const localMap = new Map(localProjects.map((project) => [project.id, project]));
  const remoteMap = new Map(remoteProjects.map((p) => [p.id, p]));

  for (const rp of remoteProjects) {
    const lp = localMap.get(rp.id);
    const projectToSave =
      !lp || rp.updatedAt >= lp.updatedAt
        ? rp
        : {
            ...lp,
            ownerId: rp.ownerId,
            ownerEmail: rp.ownerEmail,
            ownerName: rp.ownerName,
            shareRole: rp.shareRole,
            cloudSyncIssue: undefined,
          };
    await vfs.saveProject(projectToSave);
    try {
      await hydrateProjectFromSupabase(rp.id);
    } catch (error) {
      console.error(`Failed to hydrate project files for "${rp.name}" from Supabase:`, error);
    }
  }

  for (const lp of localProjects) {
    // Skip projects already handled above, and local copies cached from a
    // different account on this shared browser. Those stay in IndexedDB for
    // their owner account but are never pushed (or shown) for this account.
    if (remoteMap.has(lp.id)) continue;
    if (lp.ownerId && lp.ownerId !== ownerId) continue;
    try {
      await pushProjectContentsToSupabase(lp, ownerId);
      await vfs.saveProject({ ...lp, ownerId, shareRole: 'owner', cloudSyncIssue: undefined });
    } catch (error) {
      if (!(error instanceof SupabaseProjectIdConflictError)) {
        // Genuine cloud-sync failure (e.g. broken live RLS policy). Keep the
        // project visible and local-only, and retry on the next sync instead
        // of aborting the whole sign-in and hiding every project.
        console.error(`Cloud sync failed for "${lp.name}":`, error);
        await vfs.saveProject({ ...lp, ownerId, shareRole: 'owner', cloudSyncIssue: 'cloud-sync-failed' });
        continue;
      }
      // This ID already exists in Supabase under another account, so it can
      // never be claimed as-is. Keep the local content, but re-save it under
      // a fresh ID owned by the signed-in account instead of leaving a
      // permanently-flagged local zombie that reappears on every refresh.
      const rekeyed: ProjectMeta = {
        ...lp,
        id: crypto.randomUUID(),
        ownerId,
        shareRole: 'owner',
        cloudSyncIssue: undefined,
        // Drive linkage (if any) belonged to the other account's row.
        driveFolderId: undefined,
        lastSyncedAt: undefined,
      };
      await vfs.rekeyProject(lp.id, rekeyed);
      try {
        await pushProjectContentsToSupabase(rekeyed, ownerId);
      } catch (rekeyError) {
        console.error(`Cloud sync failed for re-saved project "${rekeyed.name}":`, rekeyError);
        await vfs.saveProject({ ...rekeyed, cloudSyncIssue: 'cloud-sync-failed' });
      }
    }
  }

  // Only this account's projects (plus ones shared with it) are visible.
  // Unowned local projects were stamped/pushed above; another account's
  // cached copies must not leak into this account's project list.
  return (await vfs.listProjects()).filter(
    (project) => project.ownerId === ownerId || remoteMap.has(project.id)
  );
}

export async function fetchSharedProjectFromSupabase(shareToken: string): Promise<SharedProjectLookupResponse | null> {
  if (!supabase || !isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc('get_shared_project', { p_share_token: shareToken });
  if (error || !data) return null;
  return data as SharedProjectLookupResponse;
}

export async function listProjectShares(projectId: string): Promise<ProjectShareMember[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('project_shares')
    .select('recipient_email, permission, created_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return ((data as Array<{ recipient_email: string; permission: 'editor' | 'viewer'; created_at: string }>) ?? []).map(
    (row) => ({
      email: row.recipient_email,
      permission: row.permission,
      createdAt: new Date(row.created_at).getTime(),
    })
  );
}

export async function shareProjectWithEmail(
  projectId: string,
  email: string,
  permission: 'editor' | 'viewer'
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc('share_project_with_email', {
    p_project_id: projectId,
    p_email: email.trim(),
    p_permission: permission,
  });
  if (error) throw new Error(error.message);
}

export async function removeProjectShare(projectId: string, email: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc('remove_project_share', {
    p_project_id: projectId,
    p_email: email,
  });
  if (error) throw new Error(error.message);
}
