/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Loader2, X } from 'lucide-react';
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
import { SettingsModal } from './components/settings/SettingsModal.tsx';
import {
  getCurrentSupabaseSession,
  signInWithGoogleOAuth,
  subscribeSupabaseAuth,
} from './db/supabaseAuth.ts';
import { initAuth } from './drive/authClient.ts';
import { startDriveOAuth } from './drive/driveConnection.ts';
import { useIdeStore } from './store/useIdeStore.ts';

export default function App() {
  const isCheckingAuth = useIdeStore((s) => s.isCheckingAuth);
  const needsAuth = useIdeStore((s) => s.needsAuth);
  const authNotice = useIdeStore((s) => s.authNotice);
  const currentPage = useIdeStore((s) => s.currentPage);
  const setSignedOut = useIdeStore((s) => s.setSignedOut);
  const setSupabaseSignedIn = useIdeStore((s) => s.setSupabaseSignedIn);
  const setPasswordRecoveryMode = useIdeStore((s) => s.setPasswordRecoveryMode);
  const setAuthChecking = useIdeStore((s) => s.setAuthChecking);
  const enterOfflineWorkspace = useIdeStore((s) => s.enterOfflineWorkspace);
  const signOutCurrentDevice = useIdeStore((s) => s.signOutCurrentDevice);
  const setAuthNotice = useIdeStore((s) => s.setAuthNotice);

  const showExplorer = useIdeStore((s) => s.showExplorer);
  const rightPane = useIdeStore((s) => s.rightPane);

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [activeShareToken, setActiveShareToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('share')?.trim();
    return t || null;
  });

  useEffect(() => {
    const compactLayout = window.matchMedia('(max-width: 1279px)');
    const closeSidePanes = () => {
      if (compactLayout.matches) {
        useIdeStore.setState({ showExplorer: false, rightPane: null });
      }
    };
    closeSidePanes();
    compactLayout.addEventListener('change', closeSidePanes);

    let active = true;

    async function checkInitialAuth() {
      const isRecoveryUrl =
        window.location.hash.includes('type=recovery') ||
        window.location.search.includes('type=recovery');
      const driveResult = new URLSearchParams(window.location.search).get('drive');
      if (driveResult) {
        const url = new URL(window.location.href);
        url.searchParams.delete('drive');
        window.history.replaceState({}, '', url.toString());
      }
      const supaSession = await getCurrentSupabaseSession();
      if (!active) return;
      if (isRecoveryUrl) {
        setPasswordRecoveryMode();
        setAuthChecking(false);
        return;
      }
      if (supaSession?.user) {
        await setSupabaseSignedIn(supaSession.user);
        if (driveResult === 'connected') {
          setAuthNotice('Google Drive connected to this PaperBuild account.');
        } else if (driveResult === 'cancelled') {
          setAuthNotice('Google Drive connection was cancelled.');
        } else if (driveResult === 'error') {
          setAuthNotice('Google Drive could not be connected. Check the OAuth setup and try again.');
        }
      } else {
        setAuthChecking(false);
        if (driveResult) {
          setAuthNotice(
            driveResult === 'connected'
              ? 'Google Drive was linked. Sign in to the same PaperBuild account to use it.'
              : 'Google Drive could not be connected. Sign in to PaperBuild and try again.'
          );
        }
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
      (firebaseUser) => {
        if (!active) return;
        useIdeStore.setState({ user: firebaseUser });
      },
      () => {
        if (!active) return;
        useIdeStore.setState({ user: null });
      }
    );

    return () => {
      active = false;
      compactLayout.removeEventListener('change', closeSidePanes);
      unsubSupa();
      unsubFirebase();
    };
  }, [setAuthChecking, setPasswordRecoveryMode, setSignedOut, setSupabaseSignedIn, setAuthNotice]);

  const handleSignOutCurrentDevice = async () => {
    setIsSigningOut(true);
    setAuthNotice(null);
    try {
      await signOutCurrentDevice();
    } catch (err) {
      console.error('Current-device sign-out failed:', err);
      setAuthNotice(err instanceof Error ? err.message : 'Could not sign out this device.');
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      await signInWithGoogleOAuth();
    } catch (err) {
      console.error('Supabase Google Sign-In failed:', err);
      setAuthNotice(err instanceof Error ? err.message : 'Google Sign-In failed.');
      setIsLoggingIn(false);
    }
  };

  const handleConnectGoogleDrive = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const authorizationUrl = await startDriveOAuth();
      window.location.assign(authorizationUrl);
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Google Drive connection failed.');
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
        <ProjectsPage
          onConnectGoogle={() => void handleConnectGoogleDrive()}
          onSignOut={() => void handleSignOutCurrentDevice()}
          isSigningOut={isSigningOut}
        />
        <WorkspaceNotice />
        <ShareModal />
        <SettingsModal />
        <ConfirmDialog />
      </>
    );
  }

  return (
    <>
      <div className="flex h-screen h-[100dvh] w-full flex-col overflow-hidden bg-[#09090B] text-[#FAFAFA]">
      <TopBar
        onConnectGoogle={() => void handleConnectGoogleDrive()}
        onSignOut={() => void handleSignOutCurrentDevice()}
        isSigningOut={isSigningOut}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane: Explorer (20%) */}
        {showExplorer && (
          <>
            <button
              type="button"
              onClick={() => useIdeStore.getState().setShowExplorer(false)}
              aria-label="Close Explorer"
              className="absolute inset-0 z-10 bg-black/50 xl:hidden"
            />
            <aside className="absolute inset-y-0 left-0 z-20 w-[min(85vw,300px)] border-r border-[#27272A] bg-[#09090B] xl:relative xl:z-0 xl:w-[20%] xl:min-w-[210px] xl:max-w-[290px] xl:shrink-0">
            <FileTree />
            </aside>
          </>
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
          <section className="absolute inset-0 z-10 border-l border-[#27272A] bg-[#09090B] xl:relative xl:inset-auto xl:w-[38%] xl:min-w-[300px] xl:shrink-0">
            <PdfViewer />
          </section>
        )}

        {rightPane === 'git' && (
          <aside className="absolute inset-0 z-10 flex flex-col border-l border-[#27272A] bg-[#111113] xl:relative xl:inset-auto xl:w-[320px] xl:shrink-0">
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
      <SettingsModal />
      <ConfirmDialog />
      </div>
      <WorkspaceNotice />
    </>
  );
}

function WorkspaceNotice() {
  const notice = useIdeStore((s) => s.authNotice);
  const setAuthNotice = useIdeStore((s) => s.setAuthNotice);
  if (!notice) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-4 right-4 z-[80] flex max-w-md items-start gap-3 rounded-lg border border-[#EF4444]/40 bg-[#18181B] px-4 py-3 text-sm text-[#FCA5A5] shadow-xl"
    >
      <span>{notice}</span>
      <button
        type="button"
        onClick={() => setAuthNotice(null)}
        aria-label="Dismiss notification"
        className="shrink-0 rounded p-0.5 text-[#A1A1AA] hover:bg-[#27272A] hover:text-[#FAFAFA]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
