/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Loader2, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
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
  const [isWideLayout, setIsWideLayout] = useState(() => window.innerWidth >= 1280);
  const [explorerWidth, setExplorerWidth] = useState(240);
  const [rightPanelWidth, setRightPanelWidth] = useState(() => Math.max(320, Math.round(window.innerWidth * 0.38)));
  const resizingPane = useRef<{ pane: 'explorer' | 'right'; startX: number; startWidth: number } | null>(null);
  const getExplorerMaxWidth = useCallback(
    () => Math.max(180, Math.min(480, window.innerWidth - (rightPane ? rightPanelWidth : 0) - 320 - (rightPane ? 8 : 4))),
    [rightPane, rightPanelWidth]
  );
  const getRightPanelMaxWidth = useCallback(
    () => Math.max(320, window.innerWidth - (showExplorer ? explorerWidth : 0) - 320 - (showExplorer ? 8 : 4)),
    [showExplorer, explorerWidth]
  );
  const [activeShareToken, setActiveShareToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('share')?.trim();
    return t || null;
  });

  useEffect(() => {
    const clampPaneWidths = () => {
      if (window.innerWidth < 1280) return;
      setExplorerWidth((width) => Math.min(width, getExplorerMaxWidth()));
      setRightPanelWidth((width) => Math.min(width, getRightPanelMaxWidth()));
    };

    clampPaneWidths();
    window.addEventListener('resize', clampPaneWidths);
    return () => window.removeEventListener('resize', clampPaneWidths);
  }, [getExplorerMaxWidth, getRightPanelMaxWidth]);

  useEffect(() => {
    const compactLayout = window.matchMedia('(max-width: 1279px)');
    const updateLayout = () => {
      setIsWideLayout(!compactLayout.matches);
      if (compactLayout.matches) {
        useIdeStore.setState({ showExplorer: false, rightPane: null });
      }
    };
    updateLayout();
    compactLayout.addEventListener('change', updateLayout);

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
      compactLayout.removeEventListener('change', updateLayout);
      unsubSupa();
      unsubFirebase();
    };
  }, [setAuthChecking, setPasswordRecoveryMode, setSignedOut, setSupabaseSignedIn, setAuthNotice]);

  const startPaneResize = (
    pane: 'explorer' | 'right',
    event: ReactPointerEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizingPane.current = {
      pane,
      startX: event.clientX,
      startWidth: pane === 'explorer' ? explorerWidth : rightPanelWidth,
    };
  };

  const movePaneResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const activeResize = resizingPane.current;
    if (!activeResize) return;

    const delta = event.clientX - activeResize.startX;
    if (activeResize.pane === 'explorer') {
      setExplorerWidth(Math.min(getExplorerMaxWidth(), Math.max(180, activeResize.startWidth + delta)));
      return;
    }

    setRightPanelWidth(Math.min(getRightPanelMaxWidth(), Math.max(320, activeResize.startWidth - delta)));
  };

  const endPaneResize = () => {
    resizingPane.current = null;
  };

  const adjustPaneWidth = (pane: 'explorer' | 'right', event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const direction = pane === 'explorer' ? (event.key === 'ArrowRight' ? 1 : -1) : event.key === 'ArrowLeft' ? 1 : -1;
    if (pane === 'explorer') {
      setExplorerWidth((width) => Math.min(getExplorerMaxWidth(), Math.max(180, width + direction * 16)));
    } else {
      setRightPanelWidth((width) => Math.min(getRightPanelMaxWidth(), Math.max(320, width + direction * 16)));
    }
  };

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
            <aside
              style={isWideLayout ? { width: explorerWidth } : undefined}
              className="absolute inset-y-0 left-0 z-20 w-[min(85vw,300px)] border-r border-[#27272A] bg-[#09090B] xl:relative xl:z-0 xl:min-w-0 xl:max-w-none xl:shrink-0"
            >
              <FileTree />
            </aside>
            <div
              role="separator"
              aria-label="Resize Explorer"
              aria-orientation="vertical"
              aria-valuemin={180}
              aria-valuemax={getExplorerMaxWidth()}
              aria-valuenow={explorerWidth}
              tabIndex={0}
              onPointerDown={(event) => startPaneResize('explorer', event)}
              onPointerMove={movePaneResize}
              onPointerUp={endPaneResize}
              onPointerCancel={endPaneResize}
              onKeyDown={(event) => adjustPaneWidth('explorer', event)}
              className="group relative z-20 hidden w-1 shrink-0 cursor-col-resize touch-none bg-[#27272A] transition-colors hover:bg-[#52525B] focus-visible:bg-[#A1A1AA] focus-visible:outline-none xl:block"
            >
              <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#52525B] opacity-0 group-hover:opacity-100" />
            </div>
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

          {rightPane && (
            <div
              role="separator"
              aria-label={`Resize ${rightPane === 'preview' ? 'PDF preview' : 'Git panel'}`}
              aria-orientation="vertical"
              aria-valuemin={320}
              aria-valuemax={getRightPanelMaxWidth()}
              aria-valuenow={rightPanelWidth}
              tabIndex={0}
              onPointerDown={(event) => startPaneResize('right', event)}
              onPointerMove={movePaneResize}
              onPointerUp={endPaneResize}
              onPointerCancel={endPaneResize}
              onKeyDown={(event) => adjustPaneWidth('right', event)}
              className="group relative z-20 hidden w-1 shrink-0 cursor-col-resize touch-none bg-[#27272A] transition-colors hover:bg-[#52525B] focus-visible:bg-[#A1A1AA] focus-visible:outline-none xl:block"
            >
              <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#52525B] opacity-0 group-hover:opacity-100" />
            </div>
          )}

        {/* Right Pane: Mutually exclusive (Preview OR Git, never both) */}
        {rightPane === 'preview' && (
            <section
              style={isWideLayout ? { width: rightPanelWidth } : undefined}
              className="absolute inset-0 z-10 border-l border-[#27272A] bg-[#09090B] xl:relative xl:inset-auto xl:min-w-[300px] xl:shrink-0"
            >
            <PdfViewer />
          </section>
        )}

        {rightPane === 'git' && (
          <aside
            style={isWideLayout ? { width: rightPanelWidth } : undefined}
            className="absolute inset-0 z-10 flex flex-col border-l border-[#27272A] bg-[#111113] xl:relative xl:inset-auto xl:min-w-[300px] xl:shrink-0"
          >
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
