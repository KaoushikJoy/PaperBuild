import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.ts';
import type { TexEngine } from '../shared/types.ts';

export type { SupabaseUser };

function requireSupabase() {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error(
      'Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.'
    );
  }
  return supabase;
}

export function subscribeSupabaseAuth(handlers: {
  onSignedIn: (user: SupabaseUser, session: Session) => void;
  onPasswordRecovery: (user: SupabaseUser | null) => void;
  onSignedOut: () => void;
}): () => void {
  if (!supabase) return () => undefined;

  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      handlers.onPasswordRecovery(session?.user ?? null);
      return;
    }
    if (session?.user) {
      handlers.onSignedIn(session.user, session);
    } else if (event === 'SIGNED_OUT') {
      handlers.onSignedOut();
    }
  });

  return () => data.subscription.unsubscribe();
}

export async function getCurrentSupabaseSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

export async function signInWithEmailPassword(email: string, password: string) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  fullName?: string
): Promise<{ user: SupabaseUser | null; session: Session | null }> {
  await requestAuthEmail('/api/auth/signup', {
    email: email.trim(),
    password,
    fullName: fullName?.trim() || undefined,
  });
  const user: SupabaseUser | null = null;
  const session: Session | null = null;
  return { user, session };
}

export async function sendEmailSignInLink(email: string) {
  await requestAuthEmail('/api/auth/sign-in-link', { email: email.trim() });
}

export async function sendPasswordReset(email: string) {
  await requestAuthEmail('/api/auth/password-reset', { email: email.trim() });
}

async function requestAuthEmail(path: string, payload: Record<string, string | undefined>): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  let result: { accepted?: unknown; error?: unknown };
  try {
    result = await response.json();
  } catch {
    throw new Error(
      response.ok
        ? 'The email service returned an invalid response.'
        : `Email request failed (HTTP ${response.status}).`
    );
  }

  if (!response.ok || result.accepted !== true) {
    throw new Error(
      typeof result.error === 'string' ? result.error : 'Could not send the email. Please try again.'
    );
  }
}

export async function completePasswordReset(newPassword: string) {
  const client = requireSupabase();
  const { data, error } = await client.auth.updateUser({
    password: newPassword,
  });
  if (error) throw error;
  return data;
}

export async function signInWithGoogleOAuth(): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.href },
  });
  if (error) throw error;
}

export async function signOutSupabase() {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function signOutSupabaseThisDevice() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function signOutSupabaseEverywhere() {
  const { error } = await requireSupabase().auth.signOut({ scope: 'global' });
  if (error) throw error;
}

export async function markSupabaseWorkspaceSeeded() {
  const { error } = await requireSupabase().auth.updateUser({
    data: { paperbuild_workspace_seeded: true },
  });
  if (error) throw error;
}

export async function updateSupabaseDefaultTexEngine(engine: TexEngine) {
  const { error } = await requireSupabase().auth.updateUser({
    data: { default_tex_engine: engine },
  });
  if (error) throw error;
}

export async function deleteSupabaseAccount(): Promise<{ projectIds: string[]; driveRevoked: boolean }> {
  const session = await getCurrentSupabaseSession();
  if (!session?.access_token) {
    throw new Error('Your session expired. Sign in again before deleting your account.');
  }

  const response = await fetch('/api/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  let result: { deleted?: unknown; projectIds?: unknown; driveRevoked?: unknown; error?: unknown };
  try {
    result = await response.json();
  } catch {
    throw new Error(
      response.ok
        ? 'The account deletion endpoint returned an invalid response.'
        : `Account deletion failed (HTTP ${response.status}).`
    );
  }
  if (!response.ok || result.deleted !== true) {
    throw new Error(
      typeof result.error === 'string' ? result.error : 'Account deletion failed. Please retry.'
    );
  }
  if (!isStringArray(result.projectIds)) {
    throw new Error(
      'The account was deleted, but the server did not return the project cleanup list. Refresh this browser to finish cleanup.'
    );
  }
  if (typeof result.driveRevoked !== 'boolean') {
    throw new Error(
      'The account was deleted, but the server could not confirm Google Drive revocation. Check your Google Account permissions.'
    );
  }
  return { projectIds: result.projectIds, driveRevoked: result.driveRevoked };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');
}
