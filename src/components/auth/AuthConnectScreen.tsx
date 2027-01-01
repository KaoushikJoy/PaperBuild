import { ArrowLeft, BookOpen, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { useState } from 'react';
import {
  completePasswordReset,
  sendEmailSignInLink,
  sendPasswordReset,
  signInWithEmailPassword,
  signUpWithEmailPassword,
  type SupabaseUser,
} from '../../db/supabaseAuth.ts';
import { isSupabaseConfigured } from '../../lib/supabaseClient.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

interface AuthConnectScreenProps {
  onGoogleSignIn: () => void;
  onSupabaseAuthenticated: (user: SupabaseUser) => Promise<void>;
  onContinueOffline: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

type EmailSuccess = {
  kind: 'signup' | 'recovery' | 'sign-in-link';
  email: string;
};

export function AuthConnectScreen({
  onGoogleSignIn,
  onSupabaseAuthenticated,
  onContinueOffline,
  isSigningIn,
  notice,
}: AuthConnectScreenProps) {
  const authView = useIdeStore((s) => s.authView);
  const setAuthView = useIdeStore((s) => s.setAuthView);
  const setAuthNotice = useIdeStore((s) => s.setAuthNotice);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [needsResend, setNeedsResend] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState<EmailSuccess | null>(null);

  const clearFeedback = () => {
    setLocalError(null);
    setInfoMsg(null);
    setAuthNotice(null);
    setNeedsResend(false);
    setEmailSuccess(null);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await signInWithEmailPassword(email, password);
      if (res.user) {
        await onSupabaseAuthenticated(res.user);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setLocalError(msg);
      if (msg.toLowerCase().includes('confirm') || msg.toLowerCase().includes('verif')) {
        setNeedsResend(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await signUpWithEmailPassword(email, password, fullName);
      if (res.session?.user) {
        await onSupabaseAuthenticated(res.session.user);
      } else {
        setAuthView('signin');
        setEmailSuccess({ kind: 'signup', email: email.trim() });
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendEmailSignInLink = async () => {
    setLocalError(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await sendEmailSignInLink(email);
      setEmailSuccess({ kind: 'sign-in-link', email: email.trim() });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not send an email sign-in link.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendReset = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      await sendPasswordReset(email);
      setAuthView('signin');
      setEmailSuccess({ kind: 'recovery', email: email.trim() });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (password.length < 6) {
      setLocalError('New password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await completePasswordReset(password);
      if (res.user) {
        await onSupabaseAuthenticated(res.user);
      } else {
        setAuthView('signin');
        setInfoMsg('Password updated. Sign in with your new password.');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  const bannerError = localError || notice;

  if (emailSuccess) {
    const isSignup = emailSuccess.kind === 'signup';
    const isRecovery = emailSuccess.kind === 'recovery';
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#09090B] p-6 text-[#FAFAFA]">
        <div className="w-full max-w-md rounded-lg border border-[#27272A] bg-[#111113] p-7">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded border border-[#27272A] bg-[#18181B]">
              <BookOpen className="h-4 w-4 text-[#FAFAFA]" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-[#FAFAFA]">PaperBuild</span>
          </div>

          <div className="mt-8 flex h-11 w-11 items-center justify-center rounded-full border border-[#22C55E]/30 bg-[#16A34A]/10">
            <CheckCircle2 className="h-5 w-5 text-[#86EFAC]" />
          </div>
          <h1 className="mt-4 text-lg font-semibold">
            {isRecovery ? 'Check your email for a reset link' : 'Check your email'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
            {isSignup
              ? 'If registration can proceed for this address, a confirmation link will be sent to:'
              : isRecovery
                ? 'If an account exists for this address, password reset instructions will be sent to:'
                : 'If an account needs email verification, a secure sign-in link will be sent to:'}
          </p>
          <p className="mt-2 break-all rounded border border-[#27272A] bg-[#09090B] px-3 py-2 text-sm text-[#FAFAFA]">
            {emailSuccess.email}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-[#71717A]">
            {isSignup
              ? 'Use the confirmation link in your email to verify the account before signing in. Check your spam folder if needed.'
              : isRecovery
                ? 'Open the link in that email to choose a new password. If it is not in your inbox, check your spam folder.'
                : 'Open the secure link in your email to sign in. If it is not in your inbox, check your spam folder.'}
          </p>

          {bannerError && (
            <div className="mt-4 rounded border border-[#EF4444]/40 bg-[#DC2626]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              {bannerError}
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2">
            {isSignup && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendEmailSignInLink()}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-md border border-[#3F3F46] bg-[#18181B] text-xs font-medium text-[#FAFAFA] hover:bg-[#27272A] disabled:opacity-40"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Send an email sign-in link instead</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setAuthView('signin');
              }}
              className="h-9 w-full rounded-md bg-[#FAFAFA] text-xs font-semibold text-[#09090B] hover:bg-[#E4E4E7]"
            >
              Back to sign in
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center overflow-y-auto bg-[#09090B] p-6 text-[#FAFAFA]">
      <div className="w-full max-w-md rounded-lg border border-[#27272A] bg-[#111113] p-7">
        {/* Brand header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded border border-[#27272A] bg-[#18181B]">
              <BookOpen className="h-4 w-4 text-[#FAFAFA]" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-[#FAFAFA]">PaperBuild</span>
          </div>
          <span className="text-xs text-[#71717A]">LaTeX IDE</span>
        </div>

        {/* Mode switch tabs for Sign In / Sign Up */}
        {(authView === 'signin' || authView === 'signup') && (
          <div className="mt-6 grid grid-cols-2 gap-1 rounded-md bg-[#09090B] p-1">
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setAuthView('signin');
              }}
              className={`rounded py-1.5 text-xs font-medium transition-colors ${
                authView === 'signin' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setAuthView('signup');
              }}
              className={`rounded py-1.5 text-xs font-medium transition-colors ${
                authView === 'signup' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {!isSupabaseConfigured && (authView === 'signin' || authView === 'signup' || authView === 'forgot') && (
          <div className="mt-4 rounded border border-[#27272A] bg-[#09090B] px-3 py-2 text-[11px] leading-relaxed text-[#A1A1AA]">
            Add <span className="font-mono text-[#FAFAFA]">VITE_SUPABASE_URL</span> and{' '}
            <span className="font-mono text-[#FAFAFA]">VITE_SUPABASE_ANON_KEY</span> in your environment to enable Supabase email sign-in, verification, and database sync. Google login works immediately.
          </div>
        )}

        {bannerError && (
          <div className="mt-4 rounded border border-[#EF4444]/40 bg-[#DC2626]/10 px-3 py-2 text-xs text-[#FCA5A5]">
            <div>{bannerError}</div>
            {needsResend && (
              <button
                type="button"
                onClick={() => void handleSendEmailSignInLink()}
                className="mt-1.5 font-medium text-[#FAFAFA] underline"
              >
                Send an email sign-in link
              </button>
            )}
          </div>
        )}

        {infoMsg && (
          <div className="mt-4 flex items-start gap-2 rounded border border-[#22C55E]/30 bg-[#16A34A]/10 px-3 py-2 text-xs text-[#BBF7D0]">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* Sign In View */}
        {authView === 'signin' && (
          <form onSubmit={handleSignIn} className="mt-5 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@university.edu"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-[#A1A1AA]">Password</label>
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setAuthView('forgot');
                  }}
                  className="text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !isSupabaseConfigured}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#FAFAFA] text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Sign in with Email</span>
            </button>
          </form>
        )}

        {/* Create Account View */}
        {authView === 'signup' && (
          <form onSubmit={handleSignUp} className="mt-5 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Elena Vance"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@university.edu"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 chars"
                  className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Confirm</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat"
                  className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || !isSupabaseConfigured}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#FAFAFA] text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Create Account & Send Confirmation Link</span>
            </button>
          </form>
        )}

        {/* Forgot Password Step 1: Enter Email */}
        {authView === 'forgot' && (
          <form onSubmit={handleSendReset} className="mt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
              <KeyRound className="h-4 w-4" />
              <span>Reset your password</span>
            </div>
            <p className="text-xs leading-relaxed text-[#A1A1AA]">
              Enter your account email. We will send a password reset link.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@university.edu"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !isSupabaseConfigured}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#FAFAFA] text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Send Password Reset Link</span>
            </button>

            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setAuthView('signin');
              }}
              className="flex items-center gap-1 pt-1 text-xs text-[#A1A1AA] hover:text-[#FAFAFA]"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Back to sign in</span>
            </button>
          </form>
        )}

        {/* Set New Password */}
        {authView === 'reset-password' && (
          <form onSubmit={handleCompleteReset} className="mt-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
              <KeyRound className="h-4 w-4" />
              <span>Set new password</span>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">New Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#A1A1AA]">Confirm New Password</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#FAFAFA] text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Update Password & Open Workspace</span>
            </button>
          </form>
        )}

        {/* Divider + Google Sign-In & Local Workspace */}
        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#27272A]" />
          <span className="text-[11px] text-[#71717A]">or continue with</span>
          <div className="h-px flex-1 bg-[#27272A]" />
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={isSigningIn || busy}
            className="gsi-material-button w-full"
          >
            <div className="gsi-material-button-state" />
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={onContinueOffline}
            disabled={isSigningIn || busy}
            className="h-9 w-full rounded-md border border-[#27272A] bg-[#18181B] px-4 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA]"
          >
            Continue in Local Workspace
          </button>
        </div>
      </div>
    </div>
  );
}
