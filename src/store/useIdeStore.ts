import type { User } from 'firebase/auth';
import { create } from 'zustand';
import { fetchAgentProviders, streamAgentStep } from '../agent/agentClient.ts';
import {
  deleteSupabaseFile,
  deleteSupabaseProject,
  pushProjectToSupabase,
  syncWorkspaceWithSupabase,
  upsertSupabaseFile,
  upsertSupabaseProject,
} from '../db/projectRepository.ts';
import {
  signOutSupabase,
  signOutSupabaseThisDevice,
  signOutSupabaseEverywhere,
  deleteSupabaseAccount,
  markSupabaseWorkspaceSeeded,
  updateSupabaseDefaultTexEngine,
  type SupabaseUser,
} from '../db/supabaseAuth.ts';
import { logout } from '../drive/authClient.ts';
import {
  clearAccessToken,
  disconnectDriveConnection,
  getDriveConnectionStatus,
  getAccessToken,
} from '../drive/driveConnection.ts';
import { DriveAuthError } from '../drive/driveClient.ts';
import { loadSyncIndex, syncProjectWithDrive } from '../drive/syncEngine.ts';
import {
  commitAllChanges,
  createPreAgentCheckpoint,
  ensureGitRepo,
  getGitHistory,
  getGitStatus,
  getUnifiedDiffAgainstHead,
  readFileAtCommit,
  rollbackToCommit,
} from '../git/gitEngine.ts';
import { applyInlineHunkDecision } from '../lib/inlineDiff.ts';
import { STARTER_FILES, STARTER_PROJECT_NAME } from '../lib/starterProject.ts';
import { publishProjectShareToServer } from '../share/shareClient.ts';
import type {
  AgentMessage,
  AgentMode,
  AgentProviderId,
  AgentProviderInfo,
  AgentToolTraceItem,
  ChangeSet,
  CompileFilePayload,
  CompileResponse,
  GitCommitInfo,
  GitFileStatus,
  ProjectMeta,
  ProposedFileOp,
  ShareAccessLevel,
  SharedProjectFile,
  SharedProjectLookupResponse,
  SyncState,
  TexEngine,
} from '../shared/types.ts';
import { isBinaryExtension, normalizeVfsPath, slugifyProjectName } from '../vfs/pathGuard.ts';
import { base64ToUint8, uint8ToBase64, vfs, VfsEntry } from '../vfs/vfs.ts';

type AuthView =
  | 'signin'
  | 'signup'
  | 'forgot'
  | 'reset-password';

type AppPage = 'projects' | 'editor';

interface DiffPreviewState {
  title: string;
  path: string;
  original: string;
  modified: string;
  language: string;
  changeSetId?: string;
  opId?: string;
}

interface ConfirmModalState {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface IdeState {
  // Auth
  isCheckingAuth: boolean;
  needsAuth: boolean;
  offlineMode: boolean;
  authView: AuthView;
  user: User | null;
  supabaseUser: SupabaseUser | null;
  accessToken: string | null;
  driveConnected: boolean;
  authNotice: string | null;

  // Navigation & Projects
  currentPage: AppPage;
  projects: ProjectMeta[];
  projectFileCounts: Record<string, number>;
  activeProject: ProjectMeta | null;
  entries: VfsEntry[];
  openTabs: string[];
  activeTabPath: string | null;
  dirtyPaths: Record<string, boolean>;
  cursorJump: { file: string; line: number; timestamp: number } | null;

  // Compilation & Preview
  isCompiling: boolean;
  compileResult: CompileResponse | null;
  syncTexHighlight: { page: number; x: number; y: number; width: number; height: number; timestamp: number } | null;
  showLogDrawer: boolean;
  logTab: 'problems' | 'log';

  // Git
  gitStatuses: GitFileStatus[];
  gitCommits: GitCommitInfo[];
  gitUnifiedDiff: string;

  // AI Agent
  agentMode: AgentMode;
  agentProvider: AgentProviderId;
  agentModel: string;
  agentProviders: AgentProviderInfo[];
  agentMessages: AgentMessage[];
  changeSets: ChangeSet[];
  isAgentRunning: boolean;
  agentStatusText: string;
  agentAbortController: AbortController | null;

  // Diff & Confirmation modals
  diffPreview: DiffPreviewState | null;
  confirmModal: ConfirmModalState | null;

  // Sharing
  shareModalProjectId: string | null;
  showSettings: boolean;

  // Preferences
  defaultTexEngine: TexEngine;

  // Drive Sync
  syncState: SyncState;
  syncMessage: string;
  driveFolderUrl: string | null;

  // Layout (at most one right pane open at a time: preview OR git)
  showExplorer: boolean;
  rightPane: 'preview' | 'git' | null;

  // Actions
  setAuthChecking: (checking: boolean) => void;
  setAuthView: (view: AuthView) => void;
  setSupabaseSignedIn: (supaUser: SupabaseUser) => Promise<void>;
  disconnectDrive: () => Promise<boolean>;
  setPasswordRecoveryMode: () => void;
  setSignedOut: () => void;
  enterOfflineWorkspace: () => Promise<void>;
  signOutCurrentDevice: () => Promise<void>;
  signOutUser: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  setAuthNotice: (msg: string | null) => void;

  goToProjectsPage: () => Promise<void>;
  openProjectInEditor: (projectId: string) => Promise<void>;
  deleteProjectById: (projectId: string) => void;

  bootstrapWorkspace: (landingPage?: AppPage) => Promise<void>;
  createProject: (name: string, openEditor?: boolean) => Promise<void>;
  switchProject: (projectId: string) => Promise<void>;
  renameActiveProject: (name: string) => Promise<void>;
  setProjectEngine: (engine: TexEngine) => Promise<void>;
  setProjectRootFile: (rootFile: string) => Promise<void>;

  refreshFiles: () => Promise<void>;
  openFile: (path: string) => Promise<void>;
  closeTab: (path: string) => void;
  updateFileInMemory: (path: string, content: string) => Promise<void>;
  saveAndCompile: () => Promise<void>;
  createNewFile: (path: string, content?: string) => Promise<void>;
  createNewFolder: (path: string) => Promise<void>;
  renameVfsPath: (oldPath: string, newPath: string) => Promise<void>;
  deleteVfsPath: (path: string) => void;
  uploadAssetFiles: (fileList: FileList | File[]) => Promise<void>;
  exportProjectZip: () => Promise<void>;
  importProjectZip: (file: File) => Promise<void>;

  compileProject: () => Promise<void>;
  forwardSyncTex: (file: string, line: number) => Promise<void>;
  inverseSyncTex: (page: number, x: number, y: number) => Promise<void>;
  jumpToSource: (file: string, line: number) => Promise<void>;

  refreshGit: () => Promise<void>;
  commitGitChanges: (message: string) => Promise<void>;
  rollbackGitCommit: (oid: string) => void;
  openGitFileDiff: (path: string) => Promise<void>;

  setAgentMode: (mode: AgentMode) => void;
  setAgentProvider: (provider: AgentProviderId) => void;
  setAgentModel: (model: string) => void;
  clearAgentConversation: () => void;
  loadAgentProviders: () => Promise<void>;
  runAgentPrompt: (prompt: string) => Promise<void>;
  stopAgentRun: () => void;
  acceptChangeSetOp: (changeSetId: string, opId: string) => Promise<void>;
  rejectChangeSetOp: (changeSetId: string, opId: string) => void;
  resolveChangeSetHunk: (
    changeSetId: string,
    opId: string,
    hunkIndex: number,
    decision: 'accept' | 'reject'
  ) => Promise<void>;
  openOpDiff: (changeSetId: string, op: ProposedFileOp) => void;
  rollbackPreAgent: (commitOid: string) => void;

  syncDriveNow: () => Promise<void>;

  setDiffPreview: (diff: DiffPreviewState | null) => void;
  requestConfirm: (modal: ConfirmModalState) => void;
  closeConfirm: () => void;
  openShareModal: (projectId?: string) => void;
  closeShareModal: () => void;
  setShowSettings: (v: boolean) => void;
  setDefaultTexEngine: (engine: TexEngine) => Promise<void>;
  updateProjectShareSettings: (
    projectId: string,
    patch: { enabled: boolean; access: ShareAccessLevel; allowDownload: boolean; rotateToken?: boolean }
  ) => Promise<ProjectMeta>;
  syncActiveProjectShareSnapshot: () => Promise<void>;
  cloneSharedProjectToWorkspace: (
    projectInfo: NonNullable<SharedProjectLookupResponse['project']>,
    files: SharedProjectFile[]
  ) => Promise<void>;
  setShowExplorer: (v: boolean) => void;
  toggleRightPane: (pane: 'preview' | 'git') => void;
  setShowLogDrawer: (v: boolean) => void;
  setLogTab: (tab: 'problems' | 'log') => void;
}

let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let shareDebounceTimer: ReturnType<typeof setTimeout> | null = null;
const DEFAULT_TEX_ENGINE_STORAGE_KEY = 'paperbuild_default_tex_engine';

function getDefaultTexEngine(): TexEngine {
  try {
    const saved = localStorage.getItem(DEFAULT_TEX_ENGINE_STORAGE_KEY);
    return saved === 'xelatex' || saved === 'lualatex' ? saved : 'pdflatex';
  } catch {
    return 'pdflatex';
  }
}

function getUserDefaultTexEngine(user: SupabaseUser): TexEngine | null {
  const value = user.user_metadata?.default_tex_engine;
  return value === 'pdflatex' || value === 'xelatex' || value === 'lualatex' ? value : null;
}

function scheduleSyncDebounced(get: () => IdeState) {
  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    const state = get();
    if (
      state.accessToken &&
      !state.offlineMode &&
      (!state.activeProject?.shareRole || state.activeProject.shareRole === 'owner')
    ) {
      void state.syncDriveNow();
    }
  }, 1500);

  if (shareDebounceTimer) clearTimeout(shareDebounceTimer);
  shareDebounceTimer = setTimeout(() => {
    const state = get();
    if (
      state.activeProject?.shareEnabled &&
      (!state.activeProject.shareRole || state.activeProject.shareRole === 'owner')
    ) {
      void state.syncActiveProjectShareSnapshot();
    }
  }, 1200);
}

async function buildCompilePayload(projectId: string): Promise<CompileFilePayload[]> {
  const entries = await vfs.listFiles(projectId, false);
  const files: CompileFilePayload[] = [];
  for (const e of entries) {
    if (e.type !== 'file') continue;
    if (e.kind === 'binary') {
      files.push({
        path: e.path,
        kind: 'binary',
        content: uint8ToBase64(e.binaryContent ?? new Uint8Array(0)),
      });
    } else {
      files.push({
        path: e.path,
        kind: 'text',
        content: e.textContent ?? '',
      });
    }
  }
  return files;
}

function getWorkspaceLoadErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error !== 'object' || error === null) {
    return 'Could not load cloud workspace from Supabase.';
  }

  const dbError = error as {
    code?: unknown;
    message?: unknown;
    hint?: unknown;
  };
  const code = typeof dbError.code === 'string' ? dbError.code : '';
  const message =
    typeof dbError.message === 'string' ? dbError.message : 'Could not load cloud workspace from Supabase.';
  const hint = typeof dbError.hint === 'string' ? dbError.hint : '';

  if (code === 'PGRST204' || code === 'PGRST205' || code === '42703' || code === '42P01') {
    return `${message} Apply the latest supabase/schema.sql in your Supabase SQL Editor, then reload.`;
  }
  if (code === '42501') {
    return `${message} Check the table grants and Row-Level Security policies in supabase/schema.sql.`;
  }

  return [message, code ? `(${code})` : '', hint ? `Hint: ${hint}` : ''].filter(Boolean).join(' ');
}

/**
 * IndexedDB is shared by every account that signs in on this browser, so a
 * raw vfs.listProjects() can contain another account's cached projects.
 * When signed in, only show unowned (offline-created), own, and shared
 * projects — never a different account's copy. This stops deleted/other-
 * account projects from "coming back" after create/rename/delete actions
 * reload the local list.
 */
function visibleLocalProjects(list: ProjectMeta[], userId: string | null): ProjectMeta[] {
  if (!userId) return list;
  return list.filter(
    (p) => !p.ownerId || p.ownerId === userId || p.shareRole === 'viewer' || p.shareRole === 'editor'
  );
}

/**
 * The default (starter) project must be created only once per account —
 * not every time the workspace happens to be empty. Otherwise deleting
 * your last project "resurrects" the default project on the next refresh.
 * Remembered per account in localStorage and, when signed in, in Supabase
 * user metadata (so the choice survives across devices).
 */
function starterSeededStorageKey(userId: string | null): string {
  return `paperbuild_starter_seeded:${userId ?? 'offline'}`;
}

function hasStarterBeenSeeded(userId: string | null, supaUser: SupabaseUser | null): boolean {
  try {
    if (localStorage.getItem(starterSeededStorageKey(userId)) === '1') return true;
  } catch {
    // Ignore storage errors and fall through to the metadata check.
  }
  return supaUser?.user_metadata?.paperbuild_workspace_seeded === true;
}

function markStarterSeededLocal(userId: string | null): void {
  try {
    localStorage.setItem(starterSeededStorageKey(userId), '1');
  } catch {
    // Ignore storage errors; the Supabase metadata flag is the fallback.
  }
}

async function markStarterSeededCloud(supaUser: SupabaseUser | null): Promise<void> {
  if (!supaUser || supaUser.user_metadata?.paperbuild_workspace_seeded === true) return;
  try {
    await markSupabaseWorkspaceSeeded();
  } catch (error) {
    console.error('Could not persist the workspace-seeded flag to Supabase:', error);
  }
}

export const useIdeStore = create<IdeState>((set, get) => ({
  isCheckingAuth: true,
  needsAuth: true,
  offlineMode: false,
  authView: 'signin',
  user: null,
  supabaseUser: null,
  accessToken: null,
  driveConnected: false,
  authNotice: null,

  currentPage: 'projects',
  projects: [],
  projectFileCounts: {},
  activeProject: null,
  entries: [],
  openTabs: [],
  activeTabPath: null,
  dirtyPaths: {},
  cursorJump: null,

  isCompiling: false,
  compileResult: null,
  syncTexHighlight: null,
  showLogDrawer: false,
  logTab: 'problems',

  gitStatuses: [],
  gitCommits: [],
  gitUnifiedDiff: '',

  agentMode: 'review',
  agentProvider: 'gemini',
  agentModel: '',
  agentProviders: [],
  agentMessages: [],
  changeSets: [],
  isAgentRunning: false,
  agentStatusText: '',
  agentAbortController: null,

  diffPreview: null,
  confirmModal: null,

  shareModalProjectId: null,
  showSettings: false,
  defaultTexEngine: getDefaultTexEngine(),

  syncState: 'OFFLINE',
  syncMessage: 'Local workspace',
  driveFolderUrl: null,

  showExplorer: typeof window === 'undefined' || window.innerWidth >= 1280,
  rightPane: typeof window === 'undefined' || window.innerWidth >= 1280 ? 'preview' : null,

  setAuthChecking: (checking) => set({ isCheckingAuth: checking }),

  setAuthView: (view) => set({ authView: view }),

  setSupabaseSignedIn: async (supaUser) => {
    const state = get();
    if (state.supabaseUser?.id === supaUser.id && !state.needsAuth && !state.isCheckingAuth) {
      return;
    }
    set((s) => ({
      isCheckingAuth: false,
      needsAuth: false,
      offlineMode: false,
      supabaseUser: supaUser,
      defaultTexEngine: getUserDefaultTexEngine(supaUser) ?? s.defaultTexEngine,
      authNotice: null,
      syncState: s.accessToken ? 'IDLE' : 'OFFLINE',
      syncMessage: s.accessToken ? s.syncMessage : 'Supabase DB connected',
    }));
    try {
      await get().bootstrapWorkspace('projects');
    } catch (err) {
      const message = getWorkspaceLoadErrorMessage(err);
      set({
        isCheckingAuth: false,
        needsAuth: false,
        authNotice: `Supabase cloud storage failed: ${message}`,
        syncState: 'ERROR',
        syncMessage: 'Supabase cloud load failed',
      });
      return;
    }

    try {
      const driveToken = await getAccessToken();
      set({
        accessToken: driveToken,
        driveConnected: Boolean(driveToken),
        syncState: driveToken ? 'IDLE' : 'OFFLINE',
        syncMessage: driveToken ? 'Connected to Google Drive' : 'Supabase DB connected',
      });
      if (driveToken && get().activeProject) {
        await get().syncDriveNow();
      }
    } catch (err) {
      let driveConnected = false;
      let statusError: unknown = null;
      try {
        driveConnected = await getDriveConnectionStatus();
      } catch (error) {
        statusError = error;
      }
      set({
        accessToken: null,
        driveConnected,
        syncState: 'ERROR',
        syncMessage:
          statusError instanceof Error
            ? statusError.message
            : err instanceof Error
              ? err.message
              : 'Could not restore Google Drive connection.',
      });
    }
  },

  disconnectDrive: async () => {
    const result = await disconnectDriveConnection();
    clearAccessToken();
    set({
      accessToken: null,
      driveConnected: false,
      syncState: 'OFFLINE',
      syncMessage: 'Google Drive disconnected',
    });
    return result.googleRevoked;
  },

  setPasswordRecoveryMode: () => {
    set({
      isCheckingAuth: false,
      needsAuth: true,
      authView: 'reset-password',
      authNotice: 'Email verified. Enter your new password below.',
    });
  },

  setSignedOut: () => {
    set({
      isCheckingAuth: false,
      needsAuth: true,
      offlineMode: false,
      authView: 'signin',
      user: null,
      supabaseUser: null,
      accessToken: null,
      driveConnected: false,
      syncState: 'OFFLINE',
      syncMessage: 'Signed out',
    });
  },

  enterOfflineWorkspace: async () => {
    set({
      isCheckingAuth: false,
      needsAuth: false,
      offlineMode: true,
      syncState: 'OFFLINE',
      syncMessage: 'Local-only mode',
    });
    await get().bootstrapWorkspace('projects');
  },

  signOutUser: async () => {
    await Promise.allSettled([logout(), signOutSupabase()]);
    clearAccessToken();
    get().setSignedOut();
  },

  signOutCurrentDevice: async () => {
    await signOutSupabaseThisDevice();
    try {
      await logout();
    } finally {
      clearAccessToken();
      get().setSignedOut();
    }
  },

  signOutEverywhere: async () => {
    await signOutSupabaseEverywhere();
    try {
      await logout();
    } finally {
      clearAccessToken();
      get().setSignedOut();
    }
  },

  deleteAccount: async () => {
    const deletedUserId = get().supabaseUser?.id;
    const { projectIds, driveRevoked } = await deleteSupabaseAccount();
    const deletedIds = new Set(projectIds);
    let cachedProjects = get().projects;
    let cacheReadFailed = false;
    try {
      cachedProjects = await vfs.listProjects();
    } catch (error) {
      cacheReadFailed = true;
      console.error('Could not reload local project metadata after account deletion:', error);
    }

    const detachedProjects = cachedProjects.map((project) => {
      const belongsToDeletedAccount =
        deletedIds.has(project.id) ||
        (Boolean(deletedUserId) && project.ownerId === deletedUserId) ||
        project.shareRole === 'editor' ||
        project.shareRole === 'viewer';
      if (!belongsToDeletedAccount) return project;

      return {
        ...project,
        ownerId: undefined,
        ownerEmail: undefined,
        ownerName: undefined,
        shareRole: undefined,
        shareEnabled: false,
        shareToken: undefined,
        shareManageSecret: undefined,
        cloudSyncIssue: undefined,
      };
    });
    const projectsToPersist = detachedProjects.filter((project, index) => project !== cachedProjects[index]);
    const metadataPersistence = await Promise.allSettled(projectsToPersist.map((project) => vfs.saveProject(project)));
    const failedMetadataCount = metadataPersistence.filter((result) => result.status === 'rejected').length;
    await get().signOutUser();
    const deletionNotices: string[] = [];
    if (!driveRevoked) {
      deletionNotices.push(
        'Google could not confirm Drive authorization revocation. Remove PaperBuild from your Google Account permissions.'
      );
    }
    if (cacheReadFailed) {
      deletionNotices.push('Your browser-local project files were preserved, but their account metadata could not be refreshed.');
    }
    if (failedMetadataCount > 0) {
      deletionNotices.push(
        `${failedMetadataCount} local project metadata record(s) could not be detached from the deleted account. Your project files were preserved.`
      );
    }

    set((state) => {
      const detachedById = new Map(detachedProjects.map((project) => [project.id, project]));
      const activeProject = state.activeProject
        ? detachedById.get(state.activeProject.id) ?? state.activeProject
        : null;

      return {
        projects: detachedProjects,
        activeProject,
        agentMessages: [],
        changeSets: [],
        confirmModal: null,
        shareModalProjectId: null,
        showSettings: false,
        accessToken: null,
        driveConnected: false,
        syncState: 'OFFLINE',
        syncMessage: 'Account deleted',
        authNotice: deletionNotices.length > 0 ? `Account deleted. ${deletionNotices.join(' ')}` : null,
      };
    });
  },

  setAuthNotice: (msg) => set({ authNotice: msg }),

  goToProjectsPage: async () => {
    const supaUser = get().supabaseUser;
    let projects: ProjectMeta[];
    try {
      projects = supaUser
        ? await syncWorkspaceWithSupabase(supaUser.id)
        : await vfs.listProjects();
    } catch (error) {
      set({
        currentPage: 'projects',
        authNotice: `Could not refresh projects: ${getWorkspaceLoadErrorMessage(error)}`,
      });
      return;
    }
    const counts: Record<string, number> = {};
    for (const p of projects) {
      const files = await vfs.listFiles(p.id, false);
      counts[p.id] = files.filter((f) => f.type === 'file').length;
    }
    set({ currentPage: 'projects', projects, projectFileCounts: counts });
  },

  openProjectInEditor: async (projectId) => {
    set({ currentPage: 'editor' });
    await get().switchProject(projectId);
  },

  deleteProjectById: (projectId) => {
    const target = get().projects.find((p) => p.id === projectId);
    if (!target) return;
    if (target.shareRole && target.shareRole !== 'owner') {
      set({ authNotice: 'Only the project owner can delete a shared project.' });
      return;
    }
    get().requestConfirm({
      title: 'Delete project',
      message: `Permanently remove "${target.name}" and all of its files from your workspace${
        get().supabaseUser ? ' and Supabase database' : ''
      }?`,
      confirmLabel: 'Delete Project',
      destructive: true,
      onConfirm: async () => {
        const supaUser = get().supabaseUser;
        if (supaUser) {
          try {
            // Delete the cloud row first. It only matches rows owned by the
            // signed-in account, so deleting another account's leftover
            // local copy is a harmless no-op there. If this throws, keep the
            // local copy and tell the user instead of silently resurrecting
            // the project from Supabase on the next refresh.
            await deleteSupabaseProject(supaUser.id, projectId);
          } catch (error) {
            set({
              authNotice:
                error instanceof Error
                  ? `Could not delete "${target.name}" from Supabase: ${error.message} The project was kept locally — try again.`
                  : `Could not delete "${target.name}" from Supabase. The project was kept locally — try again.`,
            });
            return;
          }
        }
        await vfs.deleteProject(projectId);
        const projects = visibleLocalProjects(await vfs.listProjects(), supaUser?.id ?? null);
        if (projects.length === 0) {
          // Last project deleted: remember this account's workspace was
          // already seeded so bootstrap does not recreate the default
          // project on the next refresh/sign-in.
          markStarterSeededLocal(supaUser?.id ?? null);
          await markStarterSeededCloud(supaUser);
        }
        const counts = { ...get().projectFileCounts };
        delete counts[projectId];
        set((s) => ({
          projects,
          projectFileCounts: counts,
          activeProject: s.activeProject?.id === projectId ? null : s.activeProject,
          currentPage: s.activeProject?.id === projectId ? 'projects' : s.currentPage,
        }));
      },
    });
  },

  bootstrapWorkspace: async (landingPage = 'projects') => {
    const supaUser = get().supabaseUser;
    let projects: ProjectMeta[];
    let syncError: unknown = null;
    try {
      projects = supaUser
        ? await syncWorkspaceWithSupabase(supaUser.id)
        : await vfs.listProjects();
    } catch (error) {
      // Cloud load failed — fall back to the local workspace so the user's
      // projects (including the default one) still show up, and surface the
      // error as a notice instead of an empty screen.
      syncError = error;
      projects = visibleLocalProjects(await vfs.listProjects(), supaUser?.id ?? null);
    }

    // Seed the default project only for a brand-new workspace. If this
    // account already had projects (or seeded+deleted the default one),
    // an empty list just means "no projects" — never resurrect the starter.
    const alreadySeeded = hasStarterBeenSeeded(supaUser?.id ?? null, supaUser);
    if (projects.length === 0 && !alreadySeeded) {
      const id = crypto.randomUUID();
      const now = Date.now();
      const starter: ProjectMeta = {
        id,
        name: STARTER_PROJECT_NAME,
        slug: slugifyProjectName(STARTER_PROJECT_NAME),
        rootFile: 'main.tex',
        engine: get().defaultTexEngine,
        ...(supaUser ? { ownerId: supaUser.id, shareRole: 'owner' as const } : {}),
        createdAt: now,
        updatedAt: now,
      };
      await vfs.saveProject(starter);
      for (const f of STARTER_FILES) {
        await vfs.writeFile(id, f.path, f.content, 'text');
      }
      await ensureGitRepo(id);
      let starterToShow = starter;
      if (supaUser) {
        try {
          await pushProjectToSupabase(supaUser.id, starter);
        } catch (error) {
          console.error('Could not push the default project to Supabase:', error);
          starterToShow = { ...starter, cloudSyncIssue: 'cloud-sync-failed' };
          await vfs.saveProject(starterToShow);
        }
      }
      projects = [starterToShow];
    }

    if (projects.length > 0) {
      markStarterSeededLocal(supaUser?.id ?? null);
      await markStarterSeededCloud(supaUser);
    }

    const counts: Record<string, number> = {};
    for (const p of projects) {
      const files = await vfs.listFiles(p.id, false);
      counts[p.id] = files.filter((f) => f.type === 'file').length;
    }

    set({ projects, projectFileCounts: counts, currentPage: landingPage });
    if (syncError) {
      set({ authNotice: `Supabase cloud storage failed: ${getWorkspaceLoadErrorMessage(syncError)}` });
    } else if (projects.some((p) => p.cloudSyncIssue === 'cloud-sync-failed')) {
      set({
        authNotice:
          'Some projects are saved only on this device because Supabase rejected cloud sync. Re-apply the latest supabase/schema.sql in your Supabase SQL Editor, then reload.',
      });
    }
    if (landingPage === 'editor' && projects[0]) {
      const targetId = get().activeProject?.id ?? projects[0].id;
      await get().switchProject(targetId);
    }
  },

  createProject: async (name, openEditor = true) => {
    const clean = name.trim() || 'Untitled Paper';
    const id = crypto.randomUUID();
    const now = Date.now();
    const supaUser = get().supabaseUser;
    const project: ProjectMeta = {
      id,
      name: clean,
      slug: slugifyProjectName(clean),
      rootFile: 'main.tex',
      engine: get().defaultTexEngine,
      ...(supaUser ? { ownerId: supaUser.id, shareRole: 'owner' as const } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await vfs.saveProject(project);
    await vfs.writeFile(
      id,
      'main.tex',
      `\\documentclass[11pt]{article}
\\usepackage{amsmath,amssymb}

\\title{${clean}}
\\author{Author Name}
\\date{January 2027}

\\begin{document}

\\maketitle

\\begin{abstract}
Write your abstract here.
\\end{abstract}

\\section{Introduction}
Begin drafting your manuscript in PaperBuild.

\\end{document}
`,
      'text'
    );
    await ensureGitRepo(id);

    if (supaUser) {
      try {
        await pushProjectToSupabase(supaUser.id, project);
      } catch (error) {
        console.error(`Could not push new project "${project.name}" to Supabase:`, error);
        await vfs.saveProject({ ...project, cloudSyncIssue: 'cloud-sync-failed' });
        set({
          authNotice:
            error instanceof Error
              ? `${error.message} The project was saved on this device only and will sync after the database fix is applied.`
              : 'The project was saved on this device only; cloud sync failed.',
        });
      }
    }

    const projects = visibleLocalProjects(await vfs.listProjects(), supaUser?.id ?? null);
    set((s) => ({
      projects,
      projectFileCounts: { ...s.projectFileCounts, [id]: 1 },
      currentPage: openEditor ? 'editor' : s.currentPage,
    }));
    if (openEditor) {
      await get().switchProject(id);
    }
  },

  switchProject: async (projectId) => {
    const project = await vfs.getProject(projectId);
    if (!project) return;
    await ensureGitRepo(project.id);
    const syncIdx = loadSyncIndex(project.id);
    set({
      activeProject: project,
      openTabs: [project.rootFile],
      activeTabPath: project.rootFile,
      dirtyPaths: {},
      compileResult: null,
      agentMessages: [],
      changeSets: [],
      driveFolderUrl:
        !project.shareRole || project.shareRole === 'owner' ? syncIdx.driveFolderUrl ?? null : null,
    });
    await get().refreshFiles();
    await get().refreshGit();
    if (
      (!project.shareRole || project.shareRole === 'owner') &&
      ((await getAccessToken()) ?? get().accessToken)
    ) {
      await get().syncDriveNow();
    }
    await get().compileProject();
  },

  renameActiveProject: async (name) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole && project.shareRole !== 'owner') {
      set({ authNotice: 'Only the project owner can rename this project.' });
      return;
    }
    const clean = name.trim();
    if (!clean || clean === project.name) return;
    const updated: ProjectMeta = {
      ...project,
      name: clean,
      slug: slugifyProjectName(clean),
      updatedAt: Date.now(),
    };
    await vfs.saveProject(updated);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await upsertSupabaseProject(updated, supaUser.id);
    }
    const projects = visibleLocalProjects(await vfs.listProjects(), supaUser?.id ?? null);
    set({ activeProject: updated, projects });
    scheduleSyncDebounced(get);
  },

  setProjectEngine: async (engine) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole && project.shareRole !== 'owner') {
      set({ authNotice: 'Only the project owner can change project settings.' });
      return;
    }
    const updated = { ...project, engine, updatedAt: Date.now() };
    await vfs.saveProject(updated);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await upsertSupabaseProject(updated, supaUser.id);
    }
    set({ activeProject: updated });
    await get().compileProject();
  },

  setProjectRootFile: async (rootFile) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole && project.shareRole !== 'owner') {
      set({ authNotice: 'Only the project owner can change project settings.' });
      return;
    }
    const updated = { ...project, rootFile, updatedAt: Date.now() };
    await vfs.saveProject(updated);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await upsertSupabaseProject(updated, supaUser.id);
    }
    set({ activeProject: updated });
    await get().compileProject();
  },

  refreshFiles: async () => {
    const project = get().activeProject;
    if (!project) return;
    const entries = await vfs.listFiles(project.id, false);
    set({ entries });
  },

  openFile: async (rawPath) => {
    const path = normalizeVfsPath(rawPath);
    const { openTabs } = get();
    if (!openTabs.includes(path)) {
      set({ openTabs: [...openTabs, path], activeTabPath: path });
    } else {
      set({ activeTabPath: path });
    }
  },

  closeTab: (path) => {
    const { openTabs, activeTabPath } = get();
    const nextTabs = openTabs.filter((t) => t !== path);
    let nextActive = activeTabPath;
    if (activeTabPath === path) {
      nextActive = nextTabs[nextTabs.length - 1] ?? null;
    }
    set({ openTabs: nextTabs, activeTabPath: nextActive });
  },

  updateFileInMemory: async (path, content) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    const written = await vfs.writeFile(project.id, path, content, 'text');
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await upsertSupabaseFile(project.id, path, 'text', content, written.sha256, written.size);
    }
    const entries = await vfs.listFiles(project.id, false);
    set((s) => ({
      entries,
      dirtyPaths: { ...s.dirtyPaths, [path]: true },
    }));
    scheduleSyncDebounced(get);
  },

  saveAndCompile: async () => {
    set({ dirtyPaths: {} });
    await get().refreshGit();
    await get().compileProject();
    scheduleSyncDebounced(get);
  },

  createNewFile: async (rawPath, content = '') => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    const path = normalizeVfsPath(rawPath);
    const kind = isBinaryExtension(path) ? 'binary' : 'text';
    const written = await vfs.writeFile(project.id, path, content, kind);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await upsertSupabaseFile(project.id, path, kind, content, written.sha256, written.size);
    }
    await get().refreshFiles();
    await get().openFile(path);
    await get().refreshGit();
    scheduleSyncDebounced(get);
  },

  createNewFolder: async (rawPath) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    const path = normalizeVfsPath(rawPath);
    await vfs.mkdir(project.id, path);
    await get().refreshFiles();
  },

  renameVfsPath: async (oldRawPath, newRawPath) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    const oldPath = normalizeVfsPath(oldRawPath);
    const newPath = normalizeVfsPath(newRawPath);
    await vfs.rename(project.id, oldPath, newPath);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await deleteSupabaseFile(project.id, oldPath);
      await pushProjectToSupabase(supaUser.id, project);
    }
    set((s) => ({
      openTabs: s.openTabs.map((t) => (t === oldPath ? newPath : t.startsWith(`${oldPath}/`) ? newPath + t.slice(oldPath.length) : t)),
      activeTabPath:
        s.activeTabPath === oldPath
          ? newPath
          : s.activeTabPath?.startsWith(`${oldPath}/`)
            ? newPath + s.activeTabPath.slice(oldPath.length)
            : s.activeTabPath,
    }));
    await get().refreshFiles();
    await get().refreshGit();
    scheduleSyncDebounced(get);
  },

  deleteVfsPath: (rawPath) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    const path = normalizeVfsPath(rawPath);
    get().requestConfirm({
      title: 'Delete file from workspace',
      message: `Remove "${path}" from ${project.name}? You can restore committed files from Git history.`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        await vfs.deleteFile(project.id, path);
        const supaUser = get().supabaseUser;
        if (supaUser) {
          await deleteSupabaseFile(project.id, path);
        }
        set((s) => {
          const nextTabs = s.openTabs.filter((t) => t !== path && !t.startsWith(`${path}/`));
          return {
            openTabs: nextTabs,
            activeTabPath:
              s.activeTabPath && (s.activeTabPath === path || s.activeTabPath.startsWith(`${path}/`))
                ? (nextTabs[nextTabs.length - 1] ?? null)
                : s.activeTabPath,
          };
        });
        await get().refreshFiles();
        await get().refreshGit();
        scheduleSyncDebounced(get);
      },
    });
  },

  uploadAssetFiles: async (fileList) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    const files = Array.from(fileList);
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        await get().importProjectZip(file);
        continue;
      }
      const binary = isBinaryExtension(file.name);
      const targetPath = binary ? `figures/${file.name}` : file.name;
      const cleanPath = normalizeVfsPath(targetPath);
      if (binary) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const written = await vfs.writeFile(project.id, cleanPath, buf, 'binary');
        const supaUser = get().supabaseUser;
        if (supaUser) {
          await upsertSupabaseFile(project.id, cleanPath, 'binary', buf, written.sha256, written.size);
        }
      } else {
        const text = await file.text();
        const written = await vfs.writeFile(project.id, cleanPath, text, 'text');
        const supaUser = get().supabaseUser;
        if (supaUser) {
          await upsertSupabaseFile(
            project.id,
            cleanPath,
            'text',
            text,
            written.sha256,
            written.size
          );
        }
      }
    }
    await get().refreshFiles();
    await get().refreshGit();
    scheduleSyncDebounced(get);
  },

  exportProjectZip: async () => {
    const project = get().activeProject;
    if (!project) return;
    const blob = await vfs.exportZip(project.id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.slug}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  },

  importProjectZip: async (file) => {
    const project = get().activeProject;
    if (!project) return;
    if (project.shareRole === 'viewer') {
      set({ authNotice: 'This project is shared with you as view-only.' });
      return;
    }
    await vfs.importZip(project.id, file);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      try {
        await pushProjectToSupabase(supaUser.id, project);
        if (project.cloudSyncIssue === 'cloud-sync-failed') {
          await vfs.saveProject({ ...project, cloudSyncIssue: undefined });
        }
      } catch (error) {
        console.error(`Could not push imported project "${project.name}" to Supabase:`, error);
        await vfs.saveProject({ ...project, cloudSyncIssue: 'cloud-sync-failed' });
        set({
          authNotice:
            error instanceof Error
              ? `${error.message} The imported files were saved on this device only.`
              : 'Imported files were saved on this device only; cloud sync failed.',
        });
      }
    }
    await get().refreshFiles();
    await get().refreshGit();
    await get().compileProject();
    scheduleSyncDebounced(get);
  },

  compileProject: async () => {
    const project = get().activeProject;
    if (!project || get().isCompiling) return;
    set({ isCompiling: true });
    try {
      const files = await buildCompilePayload(project.id);
      const res = await fetch('/api/compile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          rootFile: project.rootFile,
          engine: project.engine,
          files,
        }),
      });
      const data = (await res.json()) as CompileResponse;
      set((s) => ({
        compileResult: data,
        isCompiling: false,
        showLogDrawer: !data.success ? true : s.showLogDrawer,
        logTab: !data.success ? 'problems' : s.logTab,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Compilation request failed';
      set({
        isCompiling: false,
        showLogDrawer: true,
        compileResult: {
          jobId: '',
          success: false,
          engine: project.engine,
          compilerBackend: 'builtin-latex',
          diagnostics: [{ id: 'net-err', file: project.rootFile, line: 1, severity: 'error', message }],
          rawLog: message,
          durationMs: 0,
          pageCount: 0,
        },
      });
    }
  },

  forwardSyncTex: async (file, line) => {
    const compileResult = get().compileResult;
    if (!compileResult?.jobId) return;
    try {
      const res = await fetch('/api/synctex/forward', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: compileResult.jobId, file, line }),
      });
      const data = (await res.json()) as { found: boolean; page: number; x: number; y: number; width: number; height: number };
      if (data.found) {
        set({
          rightPane: 'preview',
          syncTexHighlight: { ...data, timestamp: Date.now() },
        });
      }
    } catch {
      // Ignore SyncTeX lookup errors
    }
  },

  inverseSyncTex: async (page, x, y) => {
    const compileResult = get().compileResult;
    if (!compileResult?.jobId) return;
    try {
      const res = await fetch('/api/synctex/inverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: compileResult.jobId, page, x, y }),
      });
      const data = (await res.json()) as { found: boolean; file: string; line: number };
      if (data.found && data.file) {
        await get().jumpToSource(data.file, data.line);
      }
    } catch {
      // Ignore SyncTeX inverse lookup errors
    }
  },

  jumpToSource: async (file, line) => {
    await get().openFile(file);
    set({ cursorJump: { file, line, timestamp: Date.now() } });
  },

  refreshGit: async () => {
    const project = get().activeProject;
    if (!project) return;
    const [gitStatuses, gitCommits, gitUnifiedDiff] = await Promise.all([
      getGitStatus(project.id),
      getGitHistory(project.id, 30),
      getUnifiedDiffAgainstHead(project.id),
    ]);
    set({ gitStatuses, gitCommits, gitUnifiedDiff });
  },

  commitGitChanges: async (message) => {
    const project = get().activeProject;
    if (!project) return;
    const user = get().user;
    const supaUser = get().supabaseUser;
    const authorName =
      (supaUser?.user_metadata?.full_name as string | undefined) ?? user?.displayName ?? undefined;
    const authorEmail = supaUser?.email ?? user?.email ?? undefined;
    await commitAllChanges(project.id, message, authorName, authorEmail);
    set({ dirtyPaths: {} });
    await get().refreshGit();
  },

  rollbackGitCommit: (oid) => {
    const project = get().activeProject;
    if (!project) return;
    get().requestConfirm({
      title: 'Restore Git checkpoint',
      message: `Restore all workspace files to commit ${oid.slice(0, 7)}? A new revert commit will be created.`,
      confirmLabel: 'Restore Snapshot',
      destructive: true,
      onConfirm: async () => {
        await rollbackToCommit(project.id, oid);
        const supaUser = get().supabaseUser;
        if (supaUser) {
          await pushProjectToSupabase(supaUser.id, project);
        }
        await get().refreshFiles();
        await get().refreshGit();
        await get().compileProject();
        scheduleSyncDebounced(get);
      },
    });
  },

  openGitFileDiff: async (path) => {
    const project = get().activeProject;
    if (!project) return;
    const commits = get().gitCommits;
    const headOid = commits[0]?.oid;
    const original = headOid ? await readFileAtCommit(project.id, headOid, path) : '';
    const entry = await vfs.getEntry(project.id, path);
    const modified = entry?.kind === 'text' ? (entry.textContent ?? '') : '';
    set({
      diffPreview: {
        title: `Git Diff: ${path} (HEAD → Working Tree)`,
        path,
        original,
        modified,
        language: path.endsWith('.bib') ? 'bibtex' : 'latex',
      },
    });
  },

  setAgentMode: (mode) => set({ agentMode: mode }),
  setAgentProvider: (provider) => set({ agentProvider: provider, agentModel: '' }),
  setAgentModel: (model) => set({ agentModel: model }),
  clearAgentConversation: () => set({ agentMessages: [] }),
  loadAgentProviders: async () => {
    try {
      const providers = await fetchAgentProviders();
      if (providers.length > 0) {
        set({ agentProviders: providers });
      }
    } catch {
      // Ignore provider discovery failures
    }
  },

  runAgentPrompt: async (prompt) => {
    const project = get().activeProject;
    if (!project || get().isAgentRunning) return;
    const mode = get().agentMode;
    const runId = crypto.randomUUID().slice(0, 6);

    let preAgentCommitOid: string | undefined;
    if (mode !== 'review') {
      preAgentCommitOid = await createPreAgentCheckpoint(project.id, runId);
      await get().refreshGit();
    }

    const userMsg: AgentMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: prompt,
      timestamp: Date.now(),
      mode,
    };

    const assistantMsgId = crypto.randomUUID();
    const changeSetId = crypto.randomUUID();
    const assistantMsg: AgentMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      mode,
      toolTrace: [],
      changeSetId,
    };

    const changeSet: ChangeSet = {
      id: changeSetId,
      prompt,
      mode,
      createdAt: Date.now(),
      summary: '',
      operations: [],
      preAgentCommitOid,
    };

    const controller = new AbortController();

    set((s) => ({
      isAgentRunning: true,
      agentStatusText: 'Starting assistant...',
      agentAbortController: controller,
      agentMessages: [...s.agentMessages, userMsg, assistantMsg],
      changeSets: [changeSet, ...s.changeSets],
    }));

    try {
      const files = await buildCompilePayload(project.id);
      const lastCompile = get().compileResult;
      const gitStatuses = get().gitStatuses;
      const gitDiff = get().gitUnifiedDiff;

      const activeProvider = get().agentProvider;
      const customModel = get().agentModel.trim();

      await streamAgentStep(
        {
          prompt,
          mode,
          provider: activeProvider,
          model: customModel || undefined,
          rootFile: project.rootFile,
          engine: project.engine,
          files,
          lastCompile: lastCompile
            ? {
                success: lastCompile.success,
                rawLog: lastCompile.rawLog,
                diagnostics: lastCompile.diagnostics,
              }
            : undefined,
          gitStatusSummary: gitStatuses.map((s) => `${s.status}: ${s.path}`).join('\n'),
          gitUnifiedDiff: gitDiff,
          history: get()
            .agentMessages.slice(0, -2)
            .map((m) => ({ role: m.role, content: m.content })),
        },
        {
          onStatus: (message) => set({ agentStatusText: message }),
          onDelta: (text) => {
            set((s) => ({
              agentMessages: s.agentMessages.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + text } : m
              ),
            }));
          },
          onToolCall: (call) => {
            const item: AgentToolTraceItem = {
              id: call.id,
              name: call.name,
              args: call.args,
              resultSummary: 'Running...',
              status: 'running',
              timestamp: Date.now(),
            };
            set((s) => ({
              agentMessages: s.agentMessages.map((m) =>
                m.id === assistantMsgId ? { ...m, toolTrace: [...(m.toolTrace ?? []), item] } : m
              ),
            }));
          },
          onToolResult: (res) => {
            set((s) => ({
              agentMessages: s.agentMessages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      toolTrace: (m.toolTrace ?? []).map((t) =>
                        t.id === res.id ? { ...t, resultSummary: res.summary, status: 'completed' } : t
                      ),
                    }
                  : m
              ),
            }));
          },
          onPatchOp: async (op) => {
            // In auto-accept or autopilot, apply directly to VFS and mark accepted
            if (mode !== 'review') {
              const supaUser = get().supabaseUser;
              if (op.type === 'delete') {
                await vfs.deleteFile(project.id, op.path);
                if (supaUser) {
                  await deleteSupabaseFile(project.id, op.path);
                }
              } else {
                const content = op.proposedContent ?? '';
                const written = await vfs.writeFile(project.id, op.path, content, 'text');
                if (supaUser) {
                  await upsertSupabaseFile(
                    project.id,
                    op.path,
                    'text',
                    content,
                    written.sha256,
                    written.size
                  );
                }
              }
              await get().refreshFiles();
              await get().refreshGit();
              op.status = 'accepted';
            }

            const prevActivePath = get().activeTabPath;
            const prevHasPending = get().changeSets.some((cs) =>
              cs.operations.some((existing) => existing.path === prevActivePath && existing.status === 'pending')
            );

            set((s) => ({
              changeSets: s.changeSets.map((cs) => {
                if (cs.id !== changeSetId) return cs;
                const filtered = cs.operations.filter((existing) => existing.path !== op.path);
                return { ...cs, operations: [...filtered, op] };
              }),
            }));

            if (mode === 'review' && !prevHasPending) {
              void get().openFile(op.path);
            }
          },
          onCompileResult: (compiled) => {
            set({ compileResult: compiled });
          },
          onDone: (summary) => {
            set((s) => ({
              isAgentRunning: false,
              agentStatusText: '',
              agentAbortController: null,
              agentMessages: s.agentMessages.map((m) =>
                m.id === assistantMsgId && !m.content ? { ...m, content: summary } : m
              ),
              changeSets: s.changeSets.map((cs) => (cs.id === changeSetId ? { ...cs, summary } : cs)),
            }));
          },
          onError: (error) => {
            set((s) => ({
              isAgentRunning: false,
              agentStatusText: '',
              agentAbortController: null,
              agentMessages: s.agentMessages.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content || `Error: ${error}` } : m
              ),
            }));
          },
        },
        controller.signal
      );

      if (mode !== 'review' && !controller.signal.aborted) {
        await get().compileProject();
        scheduleSyncDebounced(get);
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = err instanceof Error ? err.message : 'Agent request failed';
      set((s) => ({
        isAgentRunning: false,
        agentStatusText: '',
        agentAbortController: null,
        agentMessages: s.agentMessages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: isAbort ? m.content || 'Stopped.' : `Error: ${msg}`,
              }
            : m
        ),
      }));
    }
  },

  stopAgentRun: () => {
    const controller = get().agentAbortController;
    if (controller) {
      controller.abort();
    }
    set((s) => ({
      isAgentRunning: false,
      agentStatusText: '',
      agentAbortController: null,
      agentMessages: s.agentMessages.map((m, idx) =>
        idx === s.agentMessages.length - 1 && m.role === 'assistant' && !m.content
          ? { ...m, content: 'Stopped.' }
          : m
      ),
    }));
  },

  acceptChangeSetOp: async (changeSetId, opId) => {
    const project = get().activeProject;
    if (!project) return;
    const cs = get().changeSets.find((c) => c.id === changeSetId);
    const op = cs?.operations.find((o) => o.id === opId);
    if (!op) return;

    const supaUser = get().supabaseUser;
    if (op.type === 'delete') {
      await vfs.deleteFile(project.id, op.path);
      if (supaUser) {
        await deleteSupabaseFile(project.id, op.path);
      }
    } else {
      const content = op.proposedContent ?? '';
      const written = await vfs.writeFile(project.id, op.path, content, 'text');
      if (supaUser) {
        await upsertSupabaseFile(
          project.id,
          op.path,
          'text',
          content,
          written.sha256,
          written.size
        );
      }
    }

    set((s) => ({
      changeSets: s.changeSets.map((c) =>
        c.id === changeSetId
          ? {
              ...c,
              operations: c.operations.map((o) => (o.id === opId ? { ...o, status: 'accepted' } : o)),
            }
          : c
      ),
      diffPreview: s.diffPreview?.opId === opId ? null : s.diffPreview,
    }));

    await get().refreshFiles();
    await get().refreshGit();
    await get().compileProject();
    scheduleSyncDebounced(get);
  },

  rejectChangeSetOp: (changeSetId, opId) => {
    set((s) => ({
      changeSets: s.changeSets.map((c) =>
        c.id === changeSetId
          ? {
              ...c,
              operations: c.operations.map((o) => (o.id === opId ? { ...o, status: 'rejected' } : o)),
            }
          : c
      ),
      diffPreview: s.diffPreview?.opId === opId ? null : s.diffPreview,
    }));
  },

  resolveChangeSetHunk: async (changeSetId, opId, hunkIndex, decision) => {
    const project = get().activeProject;
    if (!project) return;
    const cs = get().changeSets.find((c) => c.id === changeSetId);
    const op = cs?.operations.find((o) => o.id === opId);
    if (!op || op.status !== 'pending') return;

    if (op.type === 'delete') {
      if (decision === 'accept') {
        await get().acceptChangeSetOp(changeSetId, opId);
      } else {
        get().rejectChangeSetOp(changeSetId, opId);
      }
      return;
    }

    const { nextOriginal, nextProposed, remainingHunks } = applyInlineHunkDecision(
      op.originalContent ?? '',
      op.proposedContent ?? '',
      hunkIndex,
      decision
    );

    if (remainingHunks === 0) {
      if (decision === 'accept') {
        set((s) => ({
          changeSets: s.changeSets.map((c) =>
            c.id === changeSetId
              ? {
                  ...c,
                  operations: c.operations.map((o) =>
                    o.id === opId ? { ...o, proposedContent: nextOriginal } : o
                  ),
                }
              : c
          ),
        }));
        await get().acceptChangeSetOp(changeSetId, opId);
      } else {
        get().rejectChangeSetOp(changeSetId, opId);
      }
      return;
    }

    if (decision === 'accept') {
      const written = await vfs.writeFile(project.id, op.path, nextOriginal, 'text');
      const supaUser = get().supabaseUser;
      if (supaUser) {
        await upsertSupabaseFile(
          project.id,
          op.path,
          'text',
          nextOriginal,
          written.sha256,
          written.size
        );
      }
      await get().refreshFiles();
      await get().refreshGit();
    }

    set((s) => ({
      changeSets: s.changeSets.map((c) =>
        c.id === changeSetId
          ? {
              ...c,
              operations: c.operations.map((o) =>
                o.id === opId
                  ? { ...o, originalContent: nextOriginal, proposedContent: nextProposed }
                  : o
              ),
            }
          : c
      ),
    }));
  },

  openOpDiff: (changeSetId, op) => {
    set({
      diffPreview: {
        title: `AI Proposed Change: ${op.path}`,
        path: op.path,
        original: op.originalContent ?? '',
        modified: op.proposedContent ?? '',
        language: op.path.endsWith('.bib') ? 'bibtex' : 'latex',
        changeSetId,
        opId: op.id,
      },
    });
  },

  rollbackPreAgent: (commitOid) => {
    get().rollbackGitCommit(commitOid);
  },

  syncDriveNow: async () => {
    const project = get().activeProject;
    const token = await getAccessToken();
    if (!token) {
      set({
        accessToken: null,
        driveConnected: false,
        syncState: 'OFFLINE',
        syncMessage: 'Connect Google Drive',
      });
      return;
    }
    set({ accessToken: token, driveConnected: true });
    if (!project) {
      set({ syncState: 'IDLE', syncMessage: 'Connected to Google Drive' });
      return;
    }

    set({ syncState: 'SYNCING', syncMessage: 'Syncing with Google Drive...' });
    try {
      let res: Awaited<ReturnType<typeof syncProjectWithDrive>>;
      try {
        res = await syncProjectWithDrive(token, project);
      } catch (error) {
        if (!(error instanceof DriveAuthError)) throw error;
        clearAccessToken();
        set({ accessToken: null });
        const refreshedToken = await getAccessToken(true);
        if (!refreshedToken) {
          set({ driveConnected: false });
          throw error;
        }
        set({ accessToken: refreshedToken, driveConnected: true });
        res = await syncProjectWithDrive(refreshedToken, project);
      }
      const updatedProject: ProjectMeta = {
        ...project,
        driveFolderId: res.driveFolderId,
        lastSyncedAt: Date.now(),
      };
      await vfs.saveProject(updatedProject);
      const supaUser = get().supabaseUser;
      if (supaUser) {
        await pushProjectToSupabase(supaUser.id, updatedProject);
      }
      if (res.downloaded > 0 || res.conflicts.length > 0) {
        await get().refreshFiles();
      }
      set({
        activeProject: updatedProject,
        driveConnected: true,
        driveFolderUrl: res.driveFolderUrl ?? get().driveFolderUrl,
        syncState: res.conflicts.length > 0 ? 'CONFLICT' : 'IDLE',
        syncMessage:
          res.conflicts.length > 0
            ? `Conflict copy created for ${res.conflicts.join(', ')}`
            : res.uploaded + res.downloaded > 0
              ? `Synced (${res.uploaded} up, ${res.downloaded} down)`
              : 'Synced',
      });
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearAccessToken();
        set({
          user: null,
          accessToken: null,
          syncState: 'ERROR',
          syncMessage: 'Google Drive authorization expired. Reconnect Drive.',
          authNotice: 'Google Drive authorization expired. Reconnect Drive to continue syncing.',
        });
        return;
      }
      set({
        syncState: 'ERROR',
        syncMessage: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  },

  setDiffPreview: (diff) => set({ diffPreview: diff }),
  requestConfirm: (modal) => set({ confirmModal: modal }),
  closeConfirm: () => set({ confirmModal: null }),

  openShareModal: (projectId) => {
    const targetId = projectId ?? get().activeProject?.id ?? null;
    if (targetId) {
      set({ shareModalProjectId: targetId });
    }
  },

  closeShareModal: () => set({ shareModalProjectId: null }),

  setShowSettings: (v) => set({ showSettings: v }),

  setDefaultTexEngine: async (engine) => {
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await updateSupabaseDefaultTexEngine(engine);
    } else {
      localStorage.setItem(DEFAULT_TEX_ENGINE_STORAGE_KEY, engine);
    }
    set({ defaultTexEngine: engine });
  },

  updateProjectShareSettings: async (projectId, patch) => {
    const project =
      (get().activeProject?.id === projectId ? get().activeProject : null) ??
      (await vfs.getProject(projectId));
    if (!project) {
      throw new Error('Project not found.');
    }

    const ownerLabel =
      get().supabaseUser?.email ??
      get().user?.displayName ??
      get().user?.email ??
      undefined;

    const serverRes = await publishProjectShareToServer(project, {
      enabled: patch.enabled,
      shareAccess: patch.access,
      allowDownload: patch.allowDownload,
      ownerLabel,
      rotateToken: patch.rotateToken,
    });

    const updated: ProjectMeta = {
      ...project,
      shareEnabled: patch.enabled,
      shareToken: serverRes.shareToken,
      shareAccess: patch.access,
      shareAllowDownload: patch.allowDownload,
      shareManageSecret: serverRes.manageSecret,
      updatedAt: Date.now(),
    };

    await vfs.saveProject(updated);
    const supaUser = get().supabaseUser;
    if (supaUser) {
      await pushProjectToSupabase(supaUser.id, updated);
    }

    const projects = visibleLocalProjects(await vfs.listProjects(), supaUser?.id ?? null);
    set((s) => ({
      projects,
      activeProject: s.activeProject?.id === projectId ? updated : s.activeProject,
    }));

    return updated;
  },

  syncActiveProjectShareSnapshot: async () => {
    const project = get().activeProject;
    if (!project || !project.shareEnabled) return;
    const ownerLabel =
      get().supabaseUser?.email ??
      get().user?.displayName ??
      get().user?.email ??
      undefined;
    try {
      const serverRes = await publishProjectShareToServer(project, {
        enabled: true,
        shareAccess: project.shareAccess ?? 'public',
        allowDownload: project.shareAllowDownload ?? true,
        ownerLabel,
      });
      if (
        serverRes.shareToken !== project.shareToken ||
        serverRes.manageSecret !== project.shareManageSecret
      ) {
        const updated: ProjectMeta = {
          ...project,
          shareToken: serverRes.shareToken,
          shareManageSecret: serverRes.manageSecret,
        };
        await vfs.saveProject(updated);
        const supaUser = get().supabaseUser;
        if (supaUser) {
          await upsertSupabaseProject(updated, supaUser.id);
        }
        set((s) => ({
          activeProject: s.activeProject?.id === project.id ? updated : s.activeProject,
        }));
      }
    } catch (err) {
      console.error('Failed to refresh shared project snapshot:', err);
      set({
        syncState: 'ERROR',
        syncMessage: err instanceof Error ? err.message : 'Failed to save shared project data.',
      });
    }
  },

  cloneSharedProjectToWorkspace: async (projectInfo, files) => {
    const id = crypto.randomUUID();
    const now = Date.now();
    const copyName = `${projectInfo.name} (Copy)`;
    const supaUser = get().supabaseUser;
    const cloned: ProjectMeta = {
      id,
      name: copyName,
      slug: slugifyProjectName(copyName),
      rootFile: projectInfo.rootFile,
      engine: projectInfo.engine,
      ...(supaUser ? { ownerId: supaUser.id, shareRole: 'owner' as const } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await vfs.saveProject(cloned);
    for (const f of files) {
      if (f.kind === 'binary') {
        await vfs.writeFile(id, f.path, base64ToUint8(f.content), 'binary');
      } else {
        await vfs.writeFile(id, f.path, f.content, 'text');
      }
    }
    await ensureGitRepo(id);
    if (supaUser) {
      await pushProjectToSupabase(supaUser.id, cloned);
    }

    const projects = visibleLocalProjects(await vfs.listProjects(), supaUser?.id ?? null);
    const counts = { ...get().projectFileCounts, [id]: files.length };
    set((s) => ({
      projects,
      projectFileCounts: counts,
      needsAuth: false,
      offlineMode: !s.user && !s.supabaseUser ? true : s.offlineMode,
      currentPage: 'editor',
    }));
    await get().switchProject(id);
  },

  setShowExplorer: (v) => set({ showExplorer: v }),
  toggleRightPane: (pane) =>
    set((s) => ({ rightPane: s.rightPane === pane ? null : pane })),
  setShowLogDrawer: (v) => set({ showLogDrawer: v }),
  setLogTab: (tab) => set({ logTab: tab }),
}));
