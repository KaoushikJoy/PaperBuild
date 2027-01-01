/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FloatingAgentBar } from './components/agent/FloatingAgentBar.tsx';
import { AuthConnectScreen } from './components/auth/AuthConnectScreen.tsx';
import { ConfirmDialog } from './components/common/ConfirmDialog.tsx';
import { DiffPreviewModal } from './components/editor/DiffPreviewModal.tsx';
import { EditorTabs } from './components/editor/EditorTabs.tsx';
import { LogDrawer } from './components/editor/LogDrawer.tsx';
import { MonacoLaTeX } from './components/editor/MonacoLaTeX.tsx';
import { FileTree } from './components/explorer/FileTree.tsx';
import { GitPanel } from './components/git/GitPanel.tsx';
import { TopBar } from './components/layout/TopBar.tsx';
import { PdfViewer } from './components/preview/PdfViewer.tsx';
import { ProjectsPage } from './components/projects/ProjectsPage.tsx';
import { PublicShareView } from './components/share/PublicShareView.tsx';
import { ShareModal } from './components/share/ShareModal.tsx';
import { WorkspaceSettingsModal } from './components/share/WorkspaceSettingsModal.tsx';
import {
  getCurrentSupabaseSession,
  signInWithGoogleIdToken,
  subscribeSupabaseAuth,
  type SupabaseUser,
} from './db/supabaseAuth.ts';
import { completeGoogleSignIn, googleSignIn, initAuth } from './drive/authClient.ts';
import { useIdeStore } from './store/useIdeStore.ts';

function getGoogleSignInErrorMessage(error: unknown): string {
  const code =
    error instanceof Error && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return 'This site is not authorized for Google Sign-In. Add this hostname in Firebase Console under Authentication > Settings > Authorized domains, then try again.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is disabled for this Firebase project. Enable the Google provider under Firebase Console > Authentication > Sign-in method.';
    case 'auth/popup-blocked':
      return 'The browser blocked the Google Sign-In popup. Allow pop-ups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google Sign-In was cancelled. Try again when ready.';
    case 'auth/invalid-api-key':
      return 'Google Sign-In has an invalid Firebase API key. Check the VITE_FIREBASE_* environment variables in Vercel and redeploy.';
    case 'auth/network-request-failed':
      return 'Google Sign-In could not reach Firebase. Check your connection and try again.';
    default:
      return error instanceof Error
        ? `Google Sign-In failed: ${error.message}`
        : 'Google Sign-In failed unexpectedly. Please try again.';
  }
}

export default function App() {
  const isCheckingAuth = useIdeStore((s) => s.isCheckingAuth);
  const needsAuth = useIdeStore((s) => s.needsAuth);
  const authNotice = useIdeStore((s) => s.authNotice);
  const currentPage = useIdeStore((s) => s.currentPage);
  const setSignedIn = useIdeStore((s) => s.setSignedIn);
  const setSupabaseSignedIn = useIdeStore((s) => s.setSupabaseSignedIn);
  const setPasswordRecoveryMode = useIdeStore((s) => s.setPasswordRecoveryMode);
  const setSignedOut = useIdeStore((s) => s.setSignedOut);
  const signOutUser = useIdeStore((s) => s.signOutUser);
  const setAuthChecking = useIdeStore((s) => s.setAuthChecking);
  const enterOfflineWorkspace = useIdeStore((s) => s.enterOfflineWorkspace);
  const setAuthNotice = useIdeStore((s) => s.setAuthNotice);

  const showExplorer = useIdeStore((s) => s.showExplorer);
  const rightPane = useIdeStore((s) => s.rightPane);

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [activeShareToken, setActiveShareToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('share')?.trim();
    return t || null;
  });

  useEffect(() => {
    let active = true;

    async function checkInitialAuth() {
      const isRecoveryUrl =
        window.location.hash.includes('type=recovery') ||
        window.location.search.includes('type=recovery');
      const supaSession = await getCurrentSupabaseSession();
      if (!active) return;
      if (isRecoveryUrl) {
        setPasswordRecoveryMode();
        setAuthChecking(false);
        return;
      }
      if (supaSession?.user) {
        await setSupabaseSignedIn(supaSession.user);
      } else {
        setAuthChecking(false);
      }
    }
    void checkInitialAuth();

    const unsubSupa = subscribeSupabaseAuth({
      onSignedIn: (supaUser) => {
        if (!active) return;
        const state = useIdeStore.getState();
        if (state.authView === 'reset-password') return;
        if (!state.supabaseUser || state.supabaseUser.id !== supaUser.id || state.needsAuth) {
          void setSupabaseSignedIn(supaUser);
        }
      },
      onPasswordRecovery: () => {
        if (!active) return;
        setPasswordRecoveryMode();
      },
      onSignedOut: () => {
        if (!active) return;
        const state = useIdeStore.getState();
        if (!state.accessToken && !state.offlineMode) {
          setSignedOut();
        }
      },
    });

    const unsubFirebase = initAuth(
      (signedInUser, token) => {
        if (!active) return;
        void setSignedIn(signedInUser, token);
      },
      () => {
        if (!active) return;
        const state = useIdeStore.getState();
        if (!state.supabaseUser && !state.offlineMode && state.authView !== 'reset-password') {
          setSignedOut();
        }
      }
    );

    return () => {
      active = false;
      unsubSupa();
      unsubFirebase();
    };
  }, [setAuthChecking, setPasswordRecoveryMode, setSignedIn, setSignedOut, setSupabaseSignedIn]);

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    let result: Awaited<ReturnType<typeof googleSignIn>> = null;
    try {
      result = await googleSignIn();
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      setAuthNotice(getGoogleSignInErrorMessage(err));
      setIsLoggingIn(false);
      return;
    }

    try {
      if (result) {
        if (!result.idToken) {
          throw new Error('Google did not provide an ID token for Supabase sign-in.');
        }
        const supaSession = await signInWithGoogleIdToken(result.idToken);
        const supaUser: SupabaseUser = supaSession.user;
        await setSignedIn(result.user, result.accessToken, supaUser);
      }
    } catch (err) {
      console.error('Workspace initialization failed:', err);
      await signOutUser();
      setAuthNotice(err instanceof Error ? err.message : 'Failed to initialize workspace.');
    } finally {
      completeGoogleSignIn();
      setIsLoggingIn(false);
    }
  };

  const exitShareView = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('share');
    window.history.replaceState({}, '', url.toString());
    setActiveShareToken(null);
  };

  if (isCheckingAuth) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#09090B] text-xs text-[#A1A1AA]">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-[#FAFAFA]" />
          <span>Initializing PaperBuild workspace...</span>
        </div>
      </div>
    );
  }

  if (activeShareToken) {
    return (
      <>
        <PublicShareView
          shareToken={activeShareToken}
          onGoogleSignIn={() => void handleGoogleSignIn()}
          onSupabaseAuthenticated={setSupabaseSignedIn}
          onExitShareView={exitShareView}
          isSigningIn={isLoggingIn}
          authNotice={authNotice}
        />
        <ConfirmDialog />
      </>
    );
  }

  if (needsAuth) {
    return (
      <AuthConnectScreen
        onGoogleSignIn={() => void handleGoogleSignIn()}
        onSupabaseAuthenticated={setSupabaseSignedIn}
        onContinueOffline={() => void enterOfflineWorkspace()}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  if (currentPage === 'projects') {
    return (
      <>
        <ProjectsPage onConnectGoogle={() => void handleGoogleSignIn()} />
        <ShareModal />
        <WorkspaceSettingsModal />
        <ConfirmDialog />
      </>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#09090B] text-[#FAFAFA]">
      <TopBar onConnectGoogle={() => void handleGoogleSignIn()} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane: Explorer (20%) */}
        {showExplorer && (
          <aside className="w-[240px] shrink-0 border-r border-[#27272A] lg:w-[20%] lg:min-w-[210px] lg:max-w-[290px]">
            <FileTree />
          </aside>
        )}

        {/* Center Pane: Editor + Floating Liquid Glass AI Bar + LogDrawer */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <EditorTabs />
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <MonacoLaTeX />
            <FloatingAgentBar />
          </div>
          <LogDrawer />
        </main>

        {/* Right Pane: Mutually exclusive (Preview OR Git, never both) */}
        {rightPane === 'preview' && (
          <section className="w-[38%] min-w-[300px] shrink-0 border-l border-[#27272A]">
            <PdfViewer />
          </section>
        )}

        {rightPane === 'git' && (
          <aside className="flex w-[320px] shrink-0 flex-col border-l border-[#27272A] bg-[#111113]">
            <div className="flex h-9 shrink-0 items-center border-b border-[#27272A] px-3 text-xs font-medium text-[#FAFAFA]">
              Git Version Control
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <GitPanel />
            </div>
          </aside>
        )}
      </div>

      <DiffPreviewModal />
      <ShareModal />
      <WorkspaceSettingsModal />
      <ConfirmDialog />
    </div>
  );
}
