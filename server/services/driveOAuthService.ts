import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const STATE_TTL_MS = 10 * 60 * 1000;

interface GoogleTokenResponse {
  access_token?: unknown;
  expires_in?: unknown;
  refresh_token?: unknown;
  error?: unknown;
}

interface OAuthStateRow {
  supabase_user_id: string;
  code_verifier: string;
}

interface EncryptedRefreshToken {
  ciphertext: string;
  iv: string;
  tag: string;
}

interface DriveConnectionRow extends EncryptedRefreshToken {
  supabase_user_id: string;
}

export class DriveOAuthServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode = 500
  ) {
    super(message);
    this.name = 'DriveOAuthServiceError';
  }
}

export class DriveOAuthStateError extends DriveOAuthServiceError {
  constructor() {
    super('This Google Drive authorization request expired or was already used. Try connecting again.', 400);
    this.name = 'DriveOAuthStateError';
  }
}

export class DriveOAuthGrantExpiredError extends DriveOAuthServiceError {
  constructor() {
    super('The Google Drive connection was revoked. Connect Google Drive again.', 401);
    this.name = 'DriveOAuthGrantExpiredError';
  }
}

function getSupabaseUrl(): string {
  const url = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim();
  if (!url || !url.startsWith('https://')) {
    throw new DriveOAuthServiceError('Supabase server configuration is missing.', 503);
  }
  return url;
}

function getSupabaseAnonKey(): string {
  const key = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!key) throw new DriveOAuthServiceError('Supabase server configuration is missing.', 503);
  return key;
}

function createSupabaseAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceRoleKey) {
    throw new DriveOAuthServiceError('Drive connection storage is not configured on the server.', 503);
  }
  return createClient(getSupabaseUrl(), serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function getAppOrigin(): string {
  const configured = process.env.APP_URL?.trim();
  const value = configured && configured.toLowerCase() !== 'my_app_url'
    ? configured
    : process.env.NODE_ENV !== 'production'
      ? 'http://localhost:3000'
      : '';
  if (!value) {
    throw new DriveOAuthServiceError('Set APP_URL to the deployed PaperBuild origin.', 503);
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DriveOAuthServiceError('APP_URL must be an absolute site URL.', 503);
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new DriveOAuthServiceError('APP_URL must use HTTPS outside local development.', 503);
  }
  return url.origin;
}

function getRedirectUri(): string {
  const configured = process.env.GOOGLE_DRIVE_OAUTH_REDIRECT_URI?.trim();
  if (configured) {
    let url: URL;
    try {
      url = new URL(configured);
    } catch {
      throw new DriveOAuthServiceError('GOOGLE_DRIVE_OAUTH_REDIRECT_URI must be an absolute URL.', 503);
    }
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      throw new DriveOAuthServiceError('The Google Drive callback URL must use HTTPS outside local development.', 503);
    }
    return url.toString();
  }
  return `${getAppOrigin()}/api/drive/oauth/callback`;
}

function getGoogleOAuthConfig() {
  const clientId = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new DriveOAuthServiceError(
      'Google Drive OAuth is not configured. Set the server-side Google Drive OAuth client ID and secret.',
      503
    );
  }
  const appOrigin = getAppOrigin();
  const redirectUri = getRedirectUri();
  getEncryptionKey();
  return { clientId, clientSecret, appOrigin, redirectUri };
}

function getEncryptionKey(): Buffer {
  const encoded = process.env.DRIVE_TOKEN_ENCRYPTION_KEY?.trim();
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new DriveOAuthServiceError('Drive token encryption is not configured on the server.', 503);
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new DriveOAuthServiceError('DRIVE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.', 503);
  }
  return key;
}

export async function verifySupabaseBearer(bearer: string): Promise<string> {
  const client = createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.getUser(bearer);
  if (error || !data.user) {
    throw new DriveOAuthServiceError('Your PaperBuild session expired. Sign in again.', 401);
  }
  return data.user.id;
}

export function getDriveOAuthReturnUrl(status: 'connected' | 'cancelled' | 'error'): string {
  const url = new URL(getAppOrigin());
  url.searchParams.set('drive', status);
  return url.toString();
}

export async function startDriveOAuth(userId: string): Promise<string> {
  const config = getGoogleOAuthConfig();
  const admin = createSupabaseAdminClient();
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  const expiresAt = new Date(Date.now() + STATE_TTL_MS).toISOString();

  const { error: cleanupError } = await admin
    .from('drive_oauth_states')
    .delete()
    .lt('expires_at', new Date().toISOString());
  if (cleanupError) {
    throw new DriveOAuthServiceError('Could not prepare the secure Google Drive authorization request.', 503);
  }

  const { error } = await admin.from('drive_oauth_states').insert({
    state_hash: createHash('sha256').update(state).digest('hex'),
    supabase_user_id: userId,
    code_verifier: codeVerifier,
    expires_at: expiresAt,
  });
  if (error) {
    throw new DriveOAuthServiceError('Could not save the secure Google Drive authorization state.', 503);
  }

  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

export async function consumeDriveOAuthState(state: string): Promise<OAuthStateRow> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(state)) throw new DriveOAuthStateError();
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const stateHash = createHash('sha256').update(state).digest('hex');
  const { data, error } = await admin
    .from('drive_oauth_states')
    .delete()
    .eq('state_hash', stateHash)
    .gt('expires_at', now)
    .select('supabase_user_id, code_verifier')
    .maybeSingle();
  if (error) {
    throw new DriveOAuthServiceError('Could not validate the Google Drive authorization request.', 503);
  }
  if (!data) throw new DriveOAuthStateError();
  return data as OAuthStateRow;
}

function encryptRefreshToken(userId: string, refreshToken: string): EncryptedRefreshToken {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  cipher.setAAD(Buffer.from(userId, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

function decryptRefreshToken(userId: string, encrypted: EncryptedRefreshToken): string {
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(encrypted.iv, 'base64')
    );
    decipher.setAAD(Buffer.from(userId, 'utf8'));
    decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new DriveOAuthServiceError('The stored Google Drive connection could not be decrypted.', 503);
  }
}

async function exchangeAuthorizationCode(
  code: string,
  codeVerifier: string
): Promise<GoogleTokenResponse> {
  const config = getGoogleOAuthConfig();
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code,
    code_verifier: codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: config.redirectUri,
  });
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    throw new DriveOAuthServiceError('Could not reach Google to finish Drive authorization.', 502);
  }

  const result = (await response.json().catch(() => null)) as GoogleTokenResponse | null;
  if (!response.ok || !result || typeof result.access_token !== 'string') {
    throw new DriveOAuthServiceError('Google could not complete Drive authorization. Try connecting again.', 502);
  }
  return result;
}

export async function completeDriveOAuth(
  userId: string,
  code: string,
  codeVerifier: string
): Promise<void> {
  const tokens = await exchangeAuthorizationCode(code, codeVerifier);
  if (typeof tokens.refresh_token !== 'string' || !tokens.refresh_token) {
    throw new DriveOAuthServiceError(
      'Google did not return a refresh token. Reconnect Drive and approve the requested access.',
      502
    );
  }

  const admin = createSupabaseAdminClient();
  const encrypted = encryptRefreshToken(userId, tokens.refresh_token);
  const { error } = await admin.from('drive_oauth_connections').upsert({
    supabase_user_id: userId,
    refresh_token_ciphertext: encrypted.ciphertext,
    refresh_token_iv: encrypted.iv,
    refresh_token_tag: encrypted.tag,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    throw new DriveOAuthServiceError('Could not securely save the Google Drive connection.', 503);
  }
}

async function getConnection(userId: string): Promise<DriveConnectionRow | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('drive_oauth_connections')
    .select('supabase_user_id, refresh_token_ciphertext, refresh_token_iv, refresh_token_tag')
    .eq('supabase_user_id', userId)
    .maybeSingle();
  if (error) {
    throw new DriveOAuthServiceError('Could not read the Google Drive connection.', 503);
  }
  if (!data) return null;
  return {
    supabase_user_id: data.supabase_user_id,
    ciphertext: data.refresh_token_ciphertext,
    iv: data.refresh_token_iv,
    tag: data.refresh_token_tag,
  };
}

async function deleteConnection(userId: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('drive_oauth_connections')
    .delete()
    .eq('supabase_user_id', userId);
  if (error) {
    throw new DriveOAuthServiceError('Could not remove the Google Drive connection.', 503);
  }
}

async function requestGoogleAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
  const config = getGoogleOAuthConfig();
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
  } catch {
    throw new DriveOAuthServiceError('Could not reach Google to refresh Drive access.', 502);
  }
  const result = (await response.json().catch(() => null)) as GoogleTokenResponse | null;
  if (!response.ok) {
    if (result?.error === 'invalid_grant') {
      throw new DriveOAuthGrantExpiredError();
    }
    throw new DriveOAuthServiceError('Google could not refresh Drive access. Try again shortly.', 502);
  }
  if (!result || typeof result.access_token !== 'string' || typeof result.expires_in !== 'number') {
    throw new DriveOAuthServiceError('Google returned an invalid Drive access response.', 502);
  }
  return result;
}

export async function getDriveAccessToken(
  userId: string
): Promise<{ connected: false } | { connected: true; accessToken: string; expiresIn: number }> {
  const connection = await getConnection(userId);
  if (!connection) return { connected: false };

  const refreshToken = decryptRefreshToken(userId, connection);
  let tokens: GoogleTokenResponse;
  try {
    tokens = await requestGoogleAccessToken(refreshToken);
  } catch (error) {
    if (error instanceof DriveOAuthGrantExpiredError) {
      await deleteConnection(userId);
    }
    throw error;
  }

  if (typeof tokens.refresh_token === 'string' && tokens.refresh_token) {
    const encrypted = encryptRefreshToken(userId, tokens.refresh_token);
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from('drive_oauth_connections').upsert({
      supabase_user_id: userId,
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_tag: encrypted.tag,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      throw new DriveOAuthServiceError('Could not update the Google Drive connection securely.', 503);
    }
  }

  return {
    connected: true,
    accessToken: tokens.access_token as string,
    expiresIn: tokens.expires_in as number,
  };
}

export async function hasDriveConnection(userId: string): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('drive_oauth_connections')
    .select('supabase_user_id')
    .eq('supabase_user_id', userId)
    .maybeSingle();
  if (error) {
    throw new DriveOAuthServiceError('Could not read the Google Drive connection status.', 503);
  }
  return Boolean(data);
}

export async function disconnectDrive(userId: string): Promise<{ revoked: boolean }> {
  const connection = await getConnection(userId);
  if (!connection) return { revoked: true };

  const refreshToken = decryptRefreshToken(userId, connection);
  let response: Response;
  try {
    response = await fetch(GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }),
    });
  } catch {
    throw new DriveOAuthServiceError(
      'Could not reach Google to revoke Drive access. The connection is still saved.',
      502
    );
  }
  if (!response.ok) {
    throw new DriveOAuthServiceError(
      'Google did not confirm Drive authorization revocation. The connection is still saved.',
      502
    );
  }
  await deleteConnection(userId);
  return { revoked: true };
}

export async function revokeDriveGrantForAccountDeletion(userId: string): Promise<void> {
  const connection = await getConnection(userId);
  if (!connection) return;

  const refreshToken = decryptRefreshToken(userId, connection);
  let response: Response;
  try {
    response = await fetch(GOOGLE_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }),
    });
  } catch {
    throw new DriveOAuthServiceError(
      'Could not reach Google to revoke Drive access. Account deletion was cancelled; retry when online.',
      503
    );
  }
  if (!response.ok) {
    throw new DriveOAuthServiceError(
      'Google did not confirm Drive authorization revocation. Account deletion was cancelled.',
      503
    );
  }
  await deleteConnection(userId);
}
