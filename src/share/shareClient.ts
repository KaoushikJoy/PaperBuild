import { fetchSharedProjectFromSupabase } from '../db/projectRepository.ts';
import { getCurrentSupabaseSession } from '../db/supabaseAuth.ts';
import { getFirebaseIdToken } from '../drive/authClient.ts';
import type {
  ProjectMeta,
  ShareAccessLevel,
  SharedProjectFile,
  SharedProjectLookupResponse,
} from '../shared/types.ts';
import { uint8ToBase64, vfs } from '../vfs/vfs.ts';

const DEFAULT_SHARE_ACCESS_STORAGE_KEY = 'paperbuild_default_share_access';

export function getDefaultShareAccessSetting(): ShareAccessLevel {
  try {
    const val = localStorage.getItem(DEFAULT_SHARE_ACCESS_STORAGE_KEY);
    return val === 'authenticated' ? 'authenticated' : 'public';
  } catch {
    return 'public';
  }
}

export function setDefaultShareAccessSetting(access: ShareAccessLevel): void {
  try {
    localStorage.setItem(DEFAULT_SHARE_ACCESS_STORAGE_KEY, access);
  } catch {
    // Ignore storage errors
  }
}

export function buildShareUrl(shareToken: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('share', shareToken);
  return url.toString();
}

async function collectProjectShareFiles(projectId: string): Promise<SharedProjectFile[]> {
  const entries = await vfs.listFiles(projectId, false);
  const files: SharedProjectFile[] = [];
  for (const e of entries) {
    if (e.type !== 'file') continue;
    files.push({
      path: e.path,
      kind: e.kind,
      content:
        e.kind === 'binary'
          ? uint8ToBase64(e.binaryContent ?? new Uint8Array(0))
          : (e.textContent ?? ''),
      size: e.size,
      updatedAt: e.updatedAt,
    });
  }
  return files;
}

export async function publishProjectShareToServer(
  project: ProjectMeta,
  options: {
    enabled: boolean;
    shareAccess: ShareAccessLevel;
    allowDownload: boolean;
    ownerLabel?: string;
    rotateToken?: boolean;
  }
): Promise<{ shareToken: string; manageSecret: string }> {
  const files = options.enabled ? await collectProjectShareFiles(project.id) : [];
  const res = await fetch('/api/shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectId: project.id,
      name: project.name,
      slug: project.slug,
      rootFile: project.rootFile,
      engine: project.engine,
      enabled: options.enabled,
      shareAccess: options.shareAccess,
      allowDownload: options.allowDownload,
      ownerLabel: options.ownerLabel,
      shareToken: project.shareToken,
      manageSecret: project.shareManageSecret,
      rotateToken: options.rotateToken,
      files,
    }),
  });
  const data = (await res.json()) as { shareToken?: string; manageSecret?: string; error?: string };
  if (!res.ok || !data.shareToken || !data.manageSecret) {
    throw new Error(data.error || 'Failed to publish project share settings.');
  }
  return {
    shareToken: data.shareToken,
    manageSecret: data.manageSecret,
  };
}

async function resolveVisitorAuthToken(): Promise<string | null> {
  const supaSession = await getCurrentSupabaseSession().catch(() => null);
  if (supaSession?.access_token) return supaSession.access_token;
  const fbToken = await getFirebaseIdToken().catch(() => null);
  return fbToken;
}

export async function fetchSharedProject(shareToken: string): Promise<SharedProjectLookupResponse> {
  // 1. Check Supabase RPC first if configured
  const supaRes = await fetchSharedProjectFromSupabase(shareToken).catch(() => null);
  if (supaRes && supaRes.status !== 'not_found') {
    return supaRes;
  }

  // 2. Check Express share endpoint (passing verified Supabase or Firebase token if signed in)
  const bearer = await resolveVisitorAuthToken();
  const headers: Record<string, string> = {};
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }

  const res = await fetch(`/api/shares/${encodeURIComponent(shareToken)}`, { headers });
  if (!res.ok) {
    return { status: 'not_found', message: 'Shared manuscript could not be loaded.' };
  }
  return (await res.json()) as SharedProjectLookupResponse;
}
