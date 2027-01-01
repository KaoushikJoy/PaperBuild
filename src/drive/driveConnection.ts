import { getCurrentSupabaseSession } from '../db/supabaseAuth.ts';

interface DriveTokenResponse {
  connected?: unknown;
  accessToken?: unknown;
  expiresIn?: unknown;
  error?: unknown;
}

interface DriveOAuthStartResponse {
  authorizationUrl?: unknown;
  error?: unknown;
}

interface DriveDisconnectResponse {
  disconnected?: unknown;
  googleRevoked?: unknown;
  error?: unknown;
}

interface DriveStatusResponse {
  connected?: unknown;
  error?: unknown;
}

let cachedAccessToken: string | null = null;
let cachedAccessTokenExpiresAt = 0;
let cachedAccessTokenUserId: string | null = null;

try {
  sessionStorage.removeItem('paperbuild_drive_credential');
} catch {
  // Ignore unavailable browser storage; refresh tokens are never stored client-side.
}

function clearAccessToken(): void {
  cachedAccessToken = null;
  cachedAccessTokenExpiresAt = 0;
  cachedAccessTokenUserId = null;
}

async function getSupabaseBearer(): Promise<string> {
  const session = await getCurrentSupabaseSession();
  if (!session?.access_token) {
    throw new Error('Sign in to PaperBuild before connecting Google Drive.');
  }
  return session.access_token;
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(response.ok ? 'The Drive connection service returned an invalid response.' : fallbackMessage);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The Drive connection service returned an invalid response.');
  }
  const result = payload as T;
  if (!response.ok) {
    const error = (result as { error?: unknown }).error;
    throw new Error(typeof error === 'string' ? error : fallbackMessage);
  }
  return result;
}

export async function startDriveOAuth(): Promise<string> {
  const bearer = await getSupabaseBearer();
  const response = await fetch('/api/drive/oauth/start', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}` },
  });
  const result = await readJson<DriveOAuthStartResponse>(
    response,
    `Could not start Google Drive authorization (HTTP ${response.status}).`
  );
  if (typeof result.authorizationUrl !== 'string') {
    throw new Error('The Drive connection service did not return an authorization URL.');
  }

  const authorizationUrl = new URL(result.authorizationUrl);
  if (authorizationUrl.origin !== 'https://accounts.google.com') {
    throw new Error('The Drive connection service returned an invalid authorization URL.');
  }
  clearAccessToken();
  return authorizationUrl.toString();
}

export async function getAccessToken(forceRefresh = false): Promise<string | null> {
  const session = await getCurrentSupabaseSession();
  if (!session?.access_token) {
    clearAccessToken();
    return null;
  }
  if (
    !forceRefresh &&
    cachedAccessToken &&
    cachedAccessTokenUserId === session.user.id &&
    cachedAccessTokenExpiresAt - Date.now() > 30_000
  ) {
    return cachedAccessToken;
  }
  clearAccessToken();

  const response = await fetch('/api/drive/access-token', {
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: 'no-store',
  });
  const result = await readJson<DriveTokenResponse>(
    response,
    `Could not refresh Google Drive access (HTTP ${response.status}).`
  );

  if (result.connected !== true) {
    clearAccessToken();
    return null;
  }
  if (typeof result.accessToken !== 'string' || typeof result.expiresIn !== 'number' || result.expiresIn <= 0) {
    throw new Error('The Drive connection service returned an invalid access token response.');
  }

  cachedAccessToken = result.accessToken;
  cachedAccessTokenUserId = session.user.id;
  cachedAccessTokenExpiresAt = Date.now() + result.expiresIn * 1000;
  return cachedAccessToken;
}

export async function disconnectDriveConnection(): Promise<{ googleRevoked: boolean }> {
  const bearer = await getSupabaseBearer();
  const response = await fetch('/api/drive/connection', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${bearer}` },
  });
  const result = await readJson<DriveDisconnectResponse>(
    response,
    `Could not disconnect Google Drive (HTTP ${response.status}).`
  );
  if (result.disconnected !== true) {
    throw new Error('The Drive connection service did not confirm disconnection.');
  }
  clearAccessToken();
  return { googleRevoked: result.googleRevoked === true };
}

export async function getDriveConnectionStatus(): Promise<boolean> {
  const bearer = await getSupabaseBearer();
  const response = await fetch('/api/drive/connection', {
    headers: { Authorization: `Bearer ${bearer}` },
    cache: 'no-store',
  });
  const result = await readJson<DriveStatusResponse>(
    response,
    `Could not read the Google Drive connection status (HTTP ${response.status}).`
  );
  if (typeof result.connected !== 'boolean') {
    throw new Error('The Drive connection service returned an invalid status.');
  }
  return result.connected;
}

export { clearAccessToken };
