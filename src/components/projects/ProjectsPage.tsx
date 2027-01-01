import {
  ArrowRight,
  BookOpen,
  Check,
  Cloud,
  Database,
  Download,
  FolderArchive,
  LogOut,
  Plus,
  Search,
  Settings,
  Share2,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { TexEngine } from '../../shared/types.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';
import { vfs } from '../../vfs/vfs.ts';

interface ProjectsPageProps {
  onConnectGoogle: () => void;
  onSignOut: () => void;
  isSigningOut: boolean;
}

export function ProjectsPage({ onConnectGoogle, onSignOut, isSigningOut }: ProjectsPageProps) {
  const projects = useIdeStore((s) => s.projects);
  const projectFileCounts = useIdeStore((s) => s.projectFileCounts);
  const user = useIdeStore((s) => s.user);
  const supabaseUser = useIdeStore((s) => s.supabaseUser);
  const accessToken = useIdeStore((s) => s.accessToken);

  const openProjectInEditor = useIdeStore((s) => s.openProjectInEditor);
  const createProject = useIdeStore((s) => s.createProject);
  const deleteProjectById = useIdeStore((s) => s.deleteProjectById);
  const importProjectZip = useIdeStore((s) => s.importProjectZip);
  const openShareModal = useIdeStore((s) => s.openShareModal);
  const setShowSettings = useIdeStore((s) => s.setShowSettings);

  const [query, setQuery] = useState('');
  const [engineFilter, setEngineFilter] = useState<'all' | TexEngine>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (engineFilter !== 'all' && p.engine !== engineFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.rootFile.toLowerCase().includes(q) ||
        p.ownerEmail?.toLowerCase().includes(q) === true ||
        p.ownerName?.toLowerCase().includes(q) === true
      );
    });
  }, [projects, query, engineFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    setNewName('');
    setShowCreateForm(false);
    await createProject(clean, true);
  };

  const handleExportProject = async (projectId: string, slug: string) => {
    const blob = await vfs.exportZip(projectId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportNewZip = async (file: File) => {
    const baseName = file.name.replace(/\.zip$/i, '') || 'Imported Manuscript';
    await createProject(baseName, true);
    await importProjectZip(file);
  };

  const accountEmail = supabaseUser?.email || user?.email;

  return (
    <div className="flex h-screen h-[100dvh] w-full flex-col overflow-hidden bg-[#09090B] text-[#FAFAFA]">
      {/* Clean 3-zone top bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#27272A] bg-[#111113] px-3 py-2 sm:h-14 sm:flex-nowrap sm:px-6 sm:py-0">
        <div className="order-1 flex shrink-0 items-center gap-2.5 whitespace-nowrap">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-[#27272A] bg-[#18181B]">
            <BookOpen className="h-3.5 w-3.5 text-[#FAFAFA]" />
          </div>
          <span className="text-base font-semibold tracking-tight text-[#FAFAFA]">PaperBuild</span>
        </div>

        <div className="order-3 flex w-full min-w-0 items-center justify-between gap-3 text-xs text-[#A1A1AA] sm:order-2 sm:w-auto sm:flex-1 sm:justify-end sm:gap-4">
          {supabaseUser && (
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <Database className="h-3.5 w-3.5 text-[#22C55E]" />
              <span>Supabase synced</span>
            </span>
          )}
          {accessToken ? (
            <span
              role="status"
              title="Google Drive connected"
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#22C55E]/40 bg-[#22C55E]/10 px-2.5 py-1 text-xs font-medium text-[#4ADE80] shadow-[0_0_10px_rgba(34,197,94,0.15)]"
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>Drive connected</span>
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
          ) : (
            <button
              type="button"
              onClick={onConnectGoogle}
              title="Connect Google Drive to sync projects"
              className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#1A73E8] to-[#2E9E5B] px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_2px_12px_rgba(26,115,232,0.35)] ring-1 ring-white/20 transition-all hover:brightness-110 hover:shadow-[0_2px_18px_rgba(46,158,91,0.5)] active:scale-[0.98]"
            >
              <Cloud className="h-4 w-4" strokeWidth={2.5} />
              <span>Connect Google Drive</span>
            </button>
          )}
          {accountEmail && (
            <span className="hidden max-w-[200px] truncate font-mono text-[11px] text-[#71717A] lg:inline">
              {accountEmail}
            </span>
          )}
        </div>

        <div className="order-2 flex shrink-0 items-center gap-1.5 sm:order-3 sm:gap-2">
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            title="Settings"
            aria-label="Open settings"
            className="flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA] sm:px-3"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            disabled={isSigningOut}
            title="Sign out from this device"
            aria-label="Sign out from this device"
            className="flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA] disabled:opacity-50 sm:px-3"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </header>

      {/* Main content container */}
      <main className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-5xl">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#FAFAFA]">Projects</h1>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                All manuscripts stored in your local workspace{supabaseUser ? ' and Supabase database' : ''}.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => zipInputRef.current?.click()}
                className="flex h-9 items-center gap-1.5 rounded-md border border-[#27272A] bg-[#111113] px-3.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#18181B] whitespace-nowrap"
              >
                <FolderArchive className="h-3.5 w-3.5 text-[#A1A1AA]" />
                <span>Import ZIP</span>
              </button>
              <input
                ref={zipInputRef}
                type="file"
                accept=".zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportNewZip(file);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="flex h-9 items-center gap-1.5 rounded-md bg-[#FAFAFA] px-4 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Project</span>
              </button>
            </div>
          </div>

          {showCreateForm && (
            <form
              onSubmit={handleCreate}
              className="mt-5 flex items-center gap-2 rounded-lg border border-[#27272A] bg-[#111113] p-3"
            >
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter manuscript title (e.g., Quantum Error Mitigation 2027)..."
                className="h-9 flex-1 rounded-md border border-[#27272A] bg-[#09090B] px-3 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="h-9 rounded-md border border-[#27272A] bg-[#18181B] px-3 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-md bg-[#FAFAFA] px-4 text-xs font-semibold text-[#09090B] hover:bg-[#E4E4E7]"
              >
                Create & Open
              </button>
            </form>
          )}

          {/* Filter & Search bar */}
          <div className="mt-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects by title or root file..."
                className="h-9 w-full rounded-md border border-[#27272A] bg-[#111113] pl-9 pr-3 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
              />
            </div>

            <div className="max-w-full overflow-x-auto rounded-md border border-[#27272A] bg-[#111113] p-1">
              <div className="flex w-max items-center gap-1">
              {(['all', 'pdflatex', 'xelatex', 'lualatex'] as const).map((eng) => (
                <button
                  key={eng}
                  type="button"
                  onClick={() => setEngineFilter(eng)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    engineFilter === eng
                      ? 'bg-[#18181B] text-[#FAFAFA]'
                      : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
                  }`}
                >
                  {eng === 'all' ? 'All Engines' : eng}
                </button>
              ))}
              </div>
            </div>
          </div>

          {/* Projects list / table */}
          <div className="mt-5 overflow-hidden rounded-lg border border-[#27272A] bg-[#111113]">
            {filteredProjects.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
                <p className="text-sm font-medium text-[#FAFAFA]">No matching projects</p>
                <p className="text-xs text-[#71717A]">
                  Create a new LaTeX manuscript or import an existing project ZIP archive.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#27272A]">
                {filteredProjects.map((project) => {
                  const fileCount = projectFileCounts[project.id] ?? 1;
                  const isSharedWithMe = Boolean(project.shareRole && project.shareRole !== 'owner');
                  const ownerLabel = project.ownerName
                    ? `${project.ownerName}${project.ownerEmail ? ` · ${project.ownerEmail}` : ''}`
                    : project.ownerEmail || 'PaperBuild user';
                  const updatedStr = new Date(project.updatedAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={project.id}
                      className="flex flex-col justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-[#18181B]/70 sm:flex-row sm:items-center"
                    >
                      <button
                        type="button"
                        onClick={() => void openProjectInEditor(project.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="text-sm font-semibold text-[#FAFAFA] truncate">{project.name}</div>
                        {project.cloudSyncIssue === 'cloud-sync-failed' && (
                          <div
                            className="mt-1 text-[11px] leading-relaxed text-amber-300"
                            role="status"
                          >
                            Saved only on this device — Supabase rejected cloud sync. Re-apply the latest
                            supabase/schema.sql in the Supabase SQL Editor, then reload to retry sync.
                          </div>
                        )}
                        {project.cloudSyncIssue === 'project-id-conflict' && (
                          <div
                            className="mt-1 text-[11px] leading-relaxed text-amber-300"
                            role="status"
                          >
                            This local copy's ID belongs to another Supabase account, so cloud sync was
                            rejected. It is saved as a new copy under your account on next sign-in —
                            deleting it here removes this local copy permanently.
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA] tabular-nums">
                          <span className="font-mono text-[#D4D4D8]">{project.rootFile}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{project.engine}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {fileCount} {fileCount === 1 ? 'file' : 'files'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Updated {updatedStr}</span>
                          {project.driveFolderId && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Drive synced</span>
                            </>
                          )}
                          {project.shareEnabled && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#22C55E]">
                                {project.shareAccess === 'authenticated' ? 'Shared (Account required)' : 'Public link'}
                              </span>
                            </>
                          )}
                          {isSharedWithMe && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-violet-300">
                                Shared by {ownerLabel} · {project.shareRole === 'editor' ? 'Can edit' : 'View only'}
                              </span>
                            </>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isSharedWithMe && (
                          <button
                            type="button"
                            onClick={() => openShareModal(project.id)}
                            title="Share project"
                            className={`rounded border p-2 transition-colors ${
                              project.shareEnabled
                                ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E] hover:bg-[#22C55E]/20'
                                : 'border-[#27272A] bg-[#09090B] text-[#A1A1AA] hover:text-[#FAFAFA]'
                            }`}
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleExportProject(project.id, project.slug)}
                          title="Export ZIP"
                          className="rounded border border-[#27272A] bg-[#09090B] p-2 text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {!isSharedWithMe && (
                          <button
                            type="button"
                            onClick={() => deleteProjectById(project.id)}
                            title="Delete project"
                            className="rounded border border-[#27272A] bg-[#09090B] p-2 text-[#A1A1AA] transition-colors hover:text-[#EF4444]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void openProjectInEditor(project.id)}
                          className="flex items-center gap-1.5 rounded bg-[#FAFAFA] px-3 py-1.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] whitespace-nowrap"
                        >
                          <span>Open</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
