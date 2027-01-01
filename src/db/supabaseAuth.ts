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

export async function signUpWithEmailPassword(email: string, password: string, fullName?: string) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: window.location.origin,
      data: fullName?.trim() ? { full_name: fullName.trim() } : undefined,
    },
  });
  if (error) throw error;
  return data;
}

export async function verifySupabaseEmailOtp(
  email: string,
  token: string,
  type: 'signup' | 'recovery'
) {
  const client = requireSupabase();
  const { data, error } = await client.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type,
  });
  if (error) throw error;
  return data;
}

export async function resendSignupVerification(email: string) {
  const client = requireSupabase();
  const { error } = await client.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: {
      emailRedirectTo: window.location.origin,
    },
  });
  if (error) throw error;
}

export async function sendPasswordReset(email: string) {
  const client = requireSupabase();
  const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: window.location.origin,
  });
  if (error) throw error;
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

export async function signOutSupabaseEverywhere() {
  const { error } = await requireSupabase().auth.signOut({ scope: 'global' });
  if (error) throw error;
}

export async function updateSupabaseDefaultTexEngine(engine: TexEngine) {
  const { error } = await requireSupabase().auth.updateUser({
    data: { default_tex_engine: engine },
  });
  if (error) throw error;
}

export async function deleteSupabaseAccount(): Promise<string[]> {
  const session = await getCurrentSupabaseSession();
  if (!session?.access_token) {
    throw new Error('Your session expired. Sign in again before deleting your account.');
  }

  const response = await fetch('/api/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  let result: { deleted?: unknown; projectIds?: unknown; error?: unknown };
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
  return result.projectIds;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');
}
