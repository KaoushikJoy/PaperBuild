import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  ShareAccessLevel,
  SharedProjectFile,
  SharedProjectLookupResponse,
  TexEngine,
} from '../../src/shared/types.ts';

interface StoredShareRecord {
  projectId: string;
  shareToken: string;
  manageSecretHash: string;
  enabled: boolean;
  name: string;
  slug: string;
  rootFile: string;
  engine: TexEngine;
  shareAccess: ShareAccessLevel;
  allowDownload: boolean;
  ownerLabel?: string;
  updatedAt: number;
  files: SharedProjectFile[];
}

interface PublishShareInput {
  projectId: string;
  name: string;
  slug: string;
  rootFile: string;
  engine: TexEngine;
  enabled: boolean;
  shareAccess: ShareAccessLevel;
  allowDownload: boolean;
  ownerLabel?: string;
  shareToken?: string;
  manageSecret?: string;
  rotateToken?: boolean;
  files: SharedProjectFile[];
}

interface PublishShareResult {
  shareToken: string;
  manageSecret: string;
  enabled: boolean;
  shareAccess: ShareAccessLevel;
  allowDownload: boolean;
  updatedAt: number;
}

const SHARES_FILE = path.join(os.tmpdir(), 'paperbuild-shares-v1.json');

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function secretsMatch(provided: string, expectedHash: string): boolean {
  const providedHash = sha256Hex(provided);
  const a = Buffer.from(providedHash, 'utf8');
  const b = Buffer.from(expectedHash, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function sanitizeRelativePath(rawPath: string): string {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\') || rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    throw new Error(`Unsafe file path rejected: ${rawPath}`);
  }
  const parts = rawPath.split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) {
    throw new Error(`Path traversal rejected: ${rawPath}`);
  }
  return parts.join('/');
}

let loaded = false;
const byToken = new Map<string, StoredShareRecord>();
const tokenByProject = new Map<string, string>();
let writeChain: Promise<void> = Promise.resolve();

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  let raw: string;
  try {
    raw = await fs.readFile(SHARES_FILE, 'utf8');
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      loaded = true;
      return;
    }
    throw error;
  }

  const parsed = JSON.parse(raw) as StoredShareRecord[];
  if (!Array.isArray(parsed)) {
    throw new Error('Stored share data is invalid.');
  }
  for (const rec of parsed) {
    if (rec && typeof rec.shareToken === 'string' && typeof rec.projectId === 'string') {
      byToken.set(rec.shareToken, rec);
      tokenByProject.set(rec.projectId, rec.shareToken);
    }
  }
  loaded = true;
}

async function persistShares(): Promise<void> {
  const payload = JSON.stringify(Array.from(byToken.values()));
  const write = writeChain.then(() => fs.writeFile(SHARES_FILE, payload, 'utf8'));
  writeChain = write.catch(() => undefined);
  await write;
}

export async function deleteSharesForProjects(projectIds: string[]): Promise<void> {
  if (projectIds.length === 0) return;
  await ensureLoaded();

  const targets = new Set(projectIds);
  const removed = Array.from(byToken.entries()).filter(([, record]) => targets.has(record.projectId));
  if (removed.length === 0) return;

  for (const [token, record] of removed) {
    byToken.delete(token);
    tokenByProject.delete(record.projectId);
  }

  try {
    await persistShares();
  } catch (error) {
    for (const [token, record] of removed) {
      byToken.set(token, record);
      tokenByProject.set(record.projectId, token);
    }
    throw error;
  }
}

export async function publishOrUpdateShare(input: PublishShareInput): Promise<PublishShareResult> {
  await ensureLoaded();

  const cleanFiles: SharedProjectFile[] = input.files.map((f) => ({
    ...f,
    path: sanitizeRelativePath(f.path),
  }));
  const cleanRoot = sanitizeRelativePath(input.rootFile);

  const existingToken = tokenByProject.get(input.projectId);
  const existingRecord = existingToken ? byToken.get(existingToken) : undefined;

  if (existingRecord) {
    if (!input.manageSecret || !secretsMatch(input.manageSecret, existingRecord.manageSecretHash)) {
      throw new Error('Unauthorized to modify existing share settings for this project.');
    }
  }

  let nextToken = existingRecord?.shareToken || input.shareToken?.trim() || '';
  if (!nextToken || input.rotateToken || nextToken.length < 12) {
    nextToken = randomBytes(18).toString('base64url');
  }

  // Ensure token doesn't collide with a different project
  const ownerOfToken = byToken.get(nextToken);
  if (ownerOfToken && ownerOfToken.projectId !== input.projectId) {
    nextToken = randomBytes(18).toString('base64url');
  }

  const nextManageSecret = input.manageSecret?.trim() || randomBytes(24).toString('base64url');
  const nextManageSecretHash = existingRecord ? existingRecord.manageSecretHash : sha256Hex(nextManageSecret);
  const now = Date.now();

  if (existingRecord && existingRecord.shareToken !== nextToken) {
    byToken.delete(existingRecord.shareToken);
  }

  const nextRecord: StoredShareRecord = {
    projectId: input.projectId,
    shareToken: nextToken,
    manageSecretHash: nextManageSecretHash,
    enabled: input.enabled,
    name: input.name.trim() || 'Untitled Paper',
    slug: input.slug.trim() || 'paper',
    rootFile: cleanRoot,
    engine: input.engine,
    shareAccess: input.shareAccess,
    allowDownload: input.allowDownload,
    ownerLabel: input.ownerLabel?.trim() || undefined,
    updatedAt: now,
    files: cleanFiles,
  };

  byToken.set(nextToken, nextRecord);
  tokenByProject.set(input.projectId, nextToken);
  await persistShares();

  return {
    shareToken: nextToken,
    manageSecret: nextManageSecret,
    enabled: nextRecord.enabled,
    shareAccess: nextRecord.shareAccess,
    allowDownload: nextRecord.allowDownload,
    updatedAt: now,
  };
}

async function verifyBearerUserToken(bearerToken: string | undefined): Promise<boolean> {
  const token = bearerToken?.trim();
  if (!token) return false;

  // 1. Try Supabase Auth verification if configured
  const supaUrl = process.env.VITE_SUPABASE_URL?.trim();
  const supaAnon = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (supaUrl && supaAnon && supaUrl.startsWith('https://')) {
    try {
      const target = new URL('/auth/v1/user', supaUrl);
      const resp = await fetch(target.toString(), {
        method: 'GET',
        headers: {
          apikey: supaAnon,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) return true;
    } catch {
      // Fall through to Firebase check
    }
  }

  // 2. Try Firebase Identity Toolkit verification for Google Sign-In sessions
  const firebaseApiKey = process.env.VITE_FIREBASE_API_KEY?.trim();
  const toolkitBase = (
    process.env.FIREBASE_IDENTITY_TOOLKIT_URL || 'https://identitytoolkit.googleapis.com/v1'
  )
    .trim()
    .replace(/\/+$/, '');
  if (firebaseApiKey && toolkitBase.startsWith('https://')) {
    try {
      const lookupUrl = new URL(`${toolkitBase}/accounts:lookup`);
      lookupUrl.searchParams.set('key', firebaseApiKey);
      const resp = await fetch(lookupUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { users?: Array<{ localId?: string }> };
        if (Array.isArray(json.users) && json.users.length > 0 && json.users[0]?.localId) {
          return true;
        }
      }
    } catch {
      return false;
    }
  }

  return false;
}

export async function lookupShareByToken(
  token: string,
  bearerToken?: string
): Promise<SharedProjectLookupResponse> {
  await ensureLoaded();
  const clean = token.trim();
  if (!clean) return { status: 'not_found' };

  const record = byToken.get(clean);
  if (!record || !record.enabled) {
    return { status: 'not_found' };
  }

  const projectInfo = {
    id: record.projectId,
    name: record.name,
    slug: record.slug,
    rootFile: record.rootFile,
    engine: record.engine,
    shareAccess: record.shareAccess,
    allowDownload: record.allowDownload,
    updatedAt: record.updatedAt,
    ownerLabel: record.ownerLabel,
  };

  if (record.shareAccess === 'authenticated') {
    const verified = await verifyBearerUserToken(bearerToken);
    if (!verified) {
      return {
        status: 'auth_required',
        project: projectInfo,
        message: 'Sign in required to view this shared manuscript.',
      };
    }
  }

  return {
    status: 'ok',
    project: projectInfo,
    files: record.files,
  };
}
