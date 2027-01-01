import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  FolderArchive,
  GitBranch,
  Globe,
  Loader2,
  Lock,
  LogOut,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { TexEngine } from '../../shared/types.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

interface TopBarProps {
  onConnectGoogle: () => void;
  onSignOut: () => void;
  isSigningOut: boolean;
}

export function TopBar({ onConnectGoogle, onSignOut, isSigningOut }: TopBarProps) {
  const activeProject = useIdeStore((s) => s.activeProject);
  const projects = useIdeStore((s) => s.projects);
  const entries = useIdeStore((s) => s.entries);
  const accessToken = useIdeStore((s) => s.accessToken);
  const syncState = useIdeStore((s) => s.syncState);
  const syncMessage = useIdeStore((s) => s.syncMessage);
  const isCompiling = useIdeStore((s) => s.isCompiling);
  const compileResult = useIdeStore((s) => s.compileResult);
  const showExplorer = useIdeStore((s) => s.showExplorer);
  const rightPane = useIdeStore((s) => s.rightPane);

  const setShowExplorer = useIdeStore((s) => s.setShowExplorer);
  const toggleRightPane = useIdeStore((s) => s.toggleRightPane);
  const goToProjectsPage = useIdeStore((s) => s.goToProjectsPage);
  const renameActiveProject = useIdeStore((s) => s.renameActiveProject);
  const switchProject = useIdeStore((s) => s.switchProject);
  const createProject = useIdeStore((s) => s.createProject);
  const setProjectEngine = useIdeStore((s) => s.setProjectEngine);
  const setProjectRootFile = useIdeStore((s) => s.setProjectRootFile);
  const compileProject = useIdeStore((s) => s.compileProject);
  const exportProjectZip = useIdeStore((s) => s.exportProjectZip);
  const importProjectZip = useIdeStore((s) => s.importProjectZip);
  const syncDriveNow = useIdeStore((s) => s.syncDriveNow);
  const openShareModal = useIdeStore((s) => s.openShareModal);
  const setShowSettings = useIdeStore((s) => s.setShowSettings);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [showExportMenu, setShowExportMenu] = useState(false);

  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const canManageProject = !activeProject?.shareRole || activeProject.shareRole === 'owner';
  const canSyncDrive = !activeProject?.shareRole || activeProject.shareRole === 'owner';
  const isReadOnly = activeProject?.shareRole === 'viewer';

  const texFiles = useMemo(
    () => entries.filter((e) => e.type === 'file' && e.path.endsWith('.tex')).map((e) => e.path),
    [entries]
  );

  const downloadPdf = () => {
    if (!compileResult?.pdfBase64 || !activeProject) return;
    const bin = atob(compileResult.pdfBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes.buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.slug}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  };

  const renderSyncIcon = () => {
    if (syncState === 'SYNCING') return <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#F59E0B]" />;
    if (syncState === 'CONFLICT' || syncState === 'ERROR') {
      return <AlertTriangle className="h-3.5 w-3.5 text-[#EF4444]" />;
    }
    if (syncState === 'OFFLINE' || !accessToken) return <CloudOff className="h-3.5 w-3.5 text-[#71717A]" />;
    return <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" />;
  };

  return (
    <header className="relative z-30 flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#27272A] bg-[#111113] px-2.5 py-1 text-xs xl:h-10 xl:flex-nowrap xl:gap-4 xl:py-0">
      {/* Left zone: pane toggles + projects link + project title + Drive sync */}
      <div className="order-1 flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setShowExplorer(!showExplorer)}
          title="Toggle Explorer"
          className={`rounded p-1.5 transition-colors ${
            showExplorer ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
          }`}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void goToProjectsPage()}
          className="hidden shrink-0 whitespace-nowrap font-semibold tracking-tight text-[#FAFAFA] hover:underline lg:inline"
          title="View all projects"
        >
          PaperBuild
        </button>

        <span className="hidden text-[#3F3F46] lg:inline">/</span>

        <button
          type="button"
          onClick={() => void goToProjectsPage()}
          className="hidden shrink-0 whitespace-nowrap rounded px-1.5 py-1 text-xs text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] lg:inline"
        >
          Projects
        </button>

        <span className="hidden text-[#3F3F46] lg:inline">/</span>

        {/* Inline project title + project switcher */}
        <div className="relative flex items-center gap-1 min-w-0">
          {editingTitle && activeProject && canManageProject ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                setEditingTitle(false);
                void renameActiveProject(titleDraft);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setEditingTitle(false);
                  void renameActiveProject(titleDraft);
                }
                if (e.key === 'Escape') setEditingTitle(false);
              }}
              className="h-6 w-36 rounded border border-[#3F3F46] bg-[#09090B] px-2 text-xs font-medium text-[#FAFAFA] outline-none sm:w-48"
            />
          ) : (
            <button
              type="button"
              onClick={() => setShowProjectMenu((v) => !v)}
              onDoubleClick={() => {
                if (activeProject && canManageProject) {
                  setTitleDraft(activeProject.name);
                  setEditingTitle(true);
                  setShowProjectMenu(false);
                }
              }}
              title={canManageProject ? 'Click to switch projects · Double-click to rename' : 'Shared project'}
              className="max-w-[120px] truncate rounded px-2 py-1 text-left font-medium text-[#FAFAFA] transition-colors hover:bg-[#18181B] sm:max-w-[200px]"
            >
              {activeProject?.name ?? 'Workspace'}
            </button>
          )}

          {showProjectMenu && (
            <div className="absolute left-0 top-8 z-40 w-64 rounded-md border border-[#27272A] bg-[#111113] p-2 shadow-2xl">
              <div className="mb-1.5 px-1.5 text-[11px] font-semibold text-[#A1A1AA]">Projects</div>
              <div className="max-h-44 space-y-0.5 overflow-y-auto">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setShowProjectMenu(false);
                      void switchProject(p.id);
                    }}
                    className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      p.id === activeProject?.id
                        ? 'bg-[#18181B] font-medium text-[#FAFAFA]'
                        : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="ml-2 font-mono text-[10px] text-[#71717A]">{p.engine}</span>
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newProjectName.trim()) return;
                  const name = newProjectName.trim();
                  setNewProjectName('');
                  setShowProjectMenu(false);
                  void createProject(name);
                }}
                className="mt-2 flex items-center gap-1 border-t border-[#27272A] pt-2"
              >
                <input
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="New project name..."
                  className="h-7 flex-1 rounded border border-[#27272A] bg-[#09090B] px-2 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none"
                />
                <button
                  type="submit"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#FAFAFA] text-[#09090B] hover:bg-[#E4E4E7]"
                  title="Create Project"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Drive Sync status / trigger */}
        {canSyncDrive && (accessToken ? (
          <button
            type="button"
            onClick={() => void syncDriveNow()}
            title={`${syncMessage} — Click to sync now`}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#09090B] px-2 py-1 text-[11px] text-[#A1A1AA] transition-colors hover:border-[#3F3F46] hover:text-[#FAFAFA]"
          >
            {renderSyncIcon()}
            <span className="hidden max-w-[160px] truncate xl:inline">{syncMessage}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnectGoogle}
            title="Connect Google Drive"
            aria-label="Connect Google Drive"
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#27272A] bg-[#09090B] px-2 py-1 text-[11px] text-[#A1A1AA] transition-colors hover:border-[#3F3F46] hover:text-[#FAFAFA]"
          >
            <Cloud className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Connect Drive</span>
          </button>
        ))}
      </div>

      {/* Right zone: Engine, Root file, Compile, Export, Inspector & Preview toggles */}
      <div className="order-3 flex w-full min-w-0 items-center gap-1 overflow-x-auto xl:order-2 xl:w-auto xl:flex-1 xl:justify-end xl:gap-2 xl:overflow-visible">
        {activeProject && (
          <>
            <select
              aria-label="TeX Engine"
              disabled={!canManageProject}
              value={activeProject.engine}
              onChange={(e) => void setProjectEngine(e.target.value as TexEngine)}
              className="h-7 max-w-[100px] rounded border border-[#27272A] bg-[#09090B] px-1.5 font-mono text-[11px] text-[#FAFAFA] outline-none xl:max-w-none xl:px-2"
            >
              <option value="pdflatex">pdflatex</option>
              <option value="xelatex">xelatex</option>
              <option value="lualatex">lualatex</option>
            </select>

            <select
              aria-label="Root TeX File"
              disabled={!canManageProject}
              value={activeProject.rootFile}
              onChange={(e) => void setProjectRootFile(e.target.value)}
              className="hidden h-7 max-w-[140px] rounded border border-[#27272A] bg-[#09090B] px-2 font-mono text-[11px] text-[#FAFAFA] outline-none xl:block"
            >
              {texFiles.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </>
        )}

        <button
          type="button"
          onClick={() => void compileProject()}
          disabled={isCompiling}
          className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded bg-[#FAFAFA] px-2 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-60 xl:px-3"
          title="Compile manuscript (Ctrl/Cmd+S)"
        >
          {isCompiling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
          <span>{isCompiling ? 'Compiling' : 'Compile'}</span>
        </button>

        {/* Export dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowExportMenu((v) => !v)}
            className="flex h-7 items-center gap-1.5 rounded border border-[#27272A] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Export</span>
          </button>

          {showExportMenu && (
            <div className="absolute right-0 top-8 z-40 w-44 rounded-md border border-[#27272A] bg-[#111113] p-1 shadow-2xl">
              <button
                type="button"
                disabled={!compileResult?.pdfBase64}
                onClick={downloadPdf}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[#FAFAFA] hover:bg-[#18181B] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5 text-[#A1A1AA]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExportMenu(false);
                  void exportProjectZip();
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[#FAFAFA] hover:bg-[#18181B]"
              >
                <FolderArchive className="h-3.5 w-3.5 text-[#A1A1AA]" />
                <span>Export ZIP</span>
              </button>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    zipInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[#FAFAFA] hover:bg-[#18181B]"
                >
                  <FolderArchive className="h-3.5 w-3.5 text-[#A1A1AA]" />
                  <span>Import ZIP...</span>
                </button>
              )}
            </div>
          )}
          <input
            ref={zipInputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importProjectZip(file);
              e.target.value = '';
            }}
          />
        </div>

        <span className="h-4 w-px bg-[#27272A]" />

        <button
          type="button"
          onClick={() => toggleRightPane('git')}
          title="Git Version Control"
          aria-label="Git version control"
          className={`flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-medium transition-colors whitespace-nowrap ${
            rightPane === 'git'
              ? 'bg-[#18181B] text-[#FAFAFA]'
              : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
          }`}
        >
          <GitBranch className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Git</span>
        </button>

        <button
          type="button"
          onClick={() => toggleRightPane('preview')}
          title="Toggle PDF Preview"
          aria-label="Toggle PDF preview"
          className={`flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-medium transition-colors whitespace-nowrap ${
            rightPane === 'preview'
              ? 'bg-[#18181B] text-[#FAFAFA]'
              : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
          }`}
        >
          <PanelRight className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Preview</span>
        </button>

        {activeProject && canManageProject && (
          <button
            type="button"
            onClick={() => openShareModal(activeProject.id)}
            title={
              activeProject.shareEnabled
                ? activeProject.shareAccess === 'authenticated'
                  ? 'Shared (Account required) · Manage sharing'
                  : 'Shared (Public link) · Manage sharing'
                : 'Share project & public view settings'
            }
            className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border px-2.5 text-xs font-medium transition-colors ${
              activeProject.shareEnabled
                ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#FAFAFA] hover:bg-[#22C55E]/20'
                : 'border-[#27272A] bg-[#18181B] text-[#FAFAFA] hover:bg-[#27272A]'
            }`}
          >
            {activeProject.shareEnabled ? (
              <Globe className="h-3.5 w-3.5 text-[#22C55E]" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-[#A1A1AA]" />
            )}
            <span className="hidden xl:inline">Share</span>
          </button>
        )}
      </div>

      <div className="order-2 flex shrink-0 items-center gap-1 xl:order-3">
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          title="Settings"
          aria-label="Open settings"
          className="rounded p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onSignOut}
          disabled={isSigningOut}
          title="Sign out from this device"
          aria-label="Sign out from this device"
          className="rounded p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
