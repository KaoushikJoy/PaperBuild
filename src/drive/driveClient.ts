interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
}

const DRIVE_API = (
  (import.meta.env.VITE_GOOGLE_DRIVE_API_URL as string | undefined)?.trim() ||
  'https://www.googleapis.com/drive/v3'
).replace(/\/+$/, '');
const DRIVE_UPLOAD_API = (
  (import.meta.env.VITE_GOOGLE_DRIVE_UPLOAD_API_URL as string | undefined)?.trim() ||
  'https://www.googleapis.com/upload/drive/v3'
).replace(/\/+$/, '');
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function driveFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  return res;
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findFolder(token: string, name: string, parentId?: string): Promise<DriveItem | null> {
  const parentClause = parentId ? `'${escapeDriveQuery(parentId)}' in parents and ` : '';
  const q = `${parentClause}name = '${escapeDriveQuery(name)}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    pageSize: '5',
  });
  const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, token);
  if (!res.ok) {
    throw new Error(`Drive search failed (${res.status})`);
  }
  const data = (await res.json()) as { files?: DriveItem[] };
  return data.files?.[0] ?? null;
}

export async function createFolder(token: string, name: string, parentId?: string): Promise<DriveItem> {
  const res = await driveFetch(`${DRIVE_API}/files?fields=id,name,mimeType,modifiedTime,webViewLink`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to create Drive folder "${name}" (${res.status})`);
  }
  return (await res.json()) as DriveItem;
}

export async function ensureRootFolder(token: string): Promise<DriveItem> {
  const existing = await findFolder(token, 'PaperBuild');
  if (existing) return existing;
  return createFolder(token, 'PaperBuild');
}

export async function ensureProjectFolder(
  token: string,
  rootFolderId: string,
  projectId: string,
  slug: string
): Promise<DriveItem> {
  // First search by immutable __<projectId> suffix so renames don't duplicate
  const q = `'${escapeDriveQuery(rootFolderId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false and name contains '__${escapeDriveQuery(projectId)}'`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    pageSize: '5',
  });
  const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, token);
  if (res.ok) {
    const data = (await res.json()) as { files?: DriveItem[] };
    const matched = data.files?.find((f) => f.name.endsWith(`__${projectId}`));
    if (matched) return matched;
  }
  return createFolder(token, `${slug}__${projectId}`, rootFolderId);
}

async function listChildItems(token: string, folderId: string): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false`,
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)',
      pageSize: '200',
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, token);
    if (!res.ok) throw new Error(`Failed to list Drive folder (${res.status})`);
    const data = (await res.json()) as { files?: DriveItem[]; nextPageToken?: string };
    if (data.files) items.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return items;
}

interface DriveTreeFile {
  path: string;
  id: string;
  modifiedTime?: string;
  mimeType: string;
}

export async function listDriveTree(token: string, folderId: string, prefix = ''): Promise<{
  files: DriveTreeFile[];
  folderIds: Record<string, string>;
}> {
  const files: DriveTreeFile[] = [];
  const folderIds: Record<string, string> = {};
  const children = await listChildItems(token, folderId);
  for (const child of children) {
    const relPath = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.mimeType === FOLDER_MIME) {
      folderIds[relPath] = child.id;
      const sub = await listDriveTree(token, child.id, relPath);
      files.push(...sub.files);
      Object.assign(folderIds, sub.folderIds);
    } else {
      files.push({
        path: relPath,
        id: child.id,
        modifiedTime: child.modifiedTime,
        mimeType: child.mimeType,
      });
    }
  }
  return { files, folderIds };
}

export async function uploadDriveFile(
  token: string,
  parentId: string,
  name: string,
  data: string | Uint8Array,
  mimeType: string,
  existingFileId?: string
): Promise<DriveItem> {
  const boundary = `paperbuild_${Math.random().toString(36).slice(2)}`;
  const metadata = existingFileId ? { name } : { name, parents: [parentId] };

  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
  const closePart = `\r\n--${boundary}--`;

  const encoder = new TextEncoder();
  const bodyBytes = typeof data === 'string' ? encoder.encode(data) : data;
  const metaBytes = encoder.encode(metaPart);
  const closeBytes = encoder.encode(closePart);

  const payload = new Uint8Array(metaBytes.length + bodyBytes.length + closeBytes.length);
  payload.set(metaBytes, 0);
  payload.set(bodyBytes, metaBytes.length);
  payload.set(closeBytes, metaBytes.length + bodyBytes.length);

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`;

  const res = await driveFetch(url, token, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: payload,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Drive upload failed for ${name} (${res.status}): ${errText}`);
  }
  return (await res.json()) as DriveItem;
}

export async function downloadDriveFile(token: string, fileId: string, binary: boolean): Promise<string | Uint8Array> {
  const res = await driveFetch(`${DRIVE_API}/files/${fileId}?alt=media`, token);
  if (!res.ok) {
    throw new Error(`Failed to download Drive file (${res.status})`);
  }
  if (binary) {
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }
  return res.text();
}
