import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.ts';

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

export async function signInWithGoogleIdToken(idToken: string): Promise<Session> {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error) throw error;
  if (!data.session) {
    throw new Error('Google authentication did not create a Supabase session.');
  }
  return data.session;
}

export async function signOutSupabase() {
  if (!supabase) return;
  await supabase.auth.signOut();
}
