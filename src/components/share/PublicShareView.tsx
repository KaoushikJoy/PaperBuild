import Editor, { loader } from '@monaco-editor/react';
import JSZip from 'jszip';
import {
  BookOpen,
  Code2,
  CopyPlus,
  Download,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  FolderArchive,
  Globe,
  Loader2,
  Lock,
  PanelLeft,
} from 'lucide-react';
import * as monaco from 'monaco-editor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { signInWithEmailPassword, signUpWithEmailPassword, type SupabaseUser } from '../../db/supabaseAuth.ts';
import { registerLatexLanguage } from '../../lib/latexLanguage.ts';
import { isSupabaseConfigured } from '../../lib/supabaseClient.ts';
import type { CompileResponse, SharedProjectFile, SharedProjectLookupResponse } from '../../shared/types.ts';
import { fetchSharedProject } from '../../share/shareClient.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';
import { base64ToUint8 } from '../../vfs/vfs.ts';
import { PdfViewer } from '../preview/PdfViewer.tsx';

loader.config({ monaco });

interface PublicShareViewProps {
  shareToken: string;
  onGoogleSignIn: () => void;
  onSupabaseAuthenticated: (user: SupabaseUser) => Promise<void>;
  onExitShareView: () => void;
  isSigningIn: boolean;
  authNotice: string | null;
}

export function PublicShareView({
  shareToken,
  onGoogleSignIn,
  onSupabaseAuthenticated,
  onExitShareView,
  isSigningIn,
  authNotice,
}: PublicShareViewProps) {
  const user = useIdeStore((s) => s.user);
  const supabaseUser = useIdeStore((s) => s.supabaseUser);
  const cloneSharedProjectToWorkspace = useIdeStore((s) => s.cloneSharedProjectToWorkspace);

  const [lookup, setLookup] = useState<SharedProjectLookupResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePath, setActivePath] = useState<string>('');
  const [showFiles, setShowFiles] = useState(true);
  const [viewMode, setViewMode] = useState<'split' | 'pdf' | 'source'>('split');
  const [compileResult, setCompileResult] = useState<CompileResponse | null>(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isCloning, setIsCloning] = useState(false);

  // Auth gate state when share_access === 'authenticated'
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);

  useMemo(() => {
    registerLatexLanguage(monaco, {
      getBibKeys: () => [],
      getLabels: () => [],
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const res = await fetchSharedProject(shareToken);
      if (!active) return;
      setLookup(res);
      setLoading(false);

      if (res.status === 'ok' && res.project && res.files) {
        const files = res.files;
        const root = res.project.rootFile;
        const initialFile =
          files.find((f) => f.path === root)?.path ??
          files.find((f) => f.kind === 'text')?.path ??
          files[0]?.path ??
          '';
        setActivePath((prev) => (prev && files.some((f) => f.path === prev) ? prev : initialFile));

        // Compile PDF automatically for public preview
        setIsCompiling(true);
        try {
          const compRes = await fetch('/api/compile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              projectId: `share-${res.project.id}`,
              rootFile: res.project.rootFile,
              engine: res.project.engine,
              files: files.map((f) => ({
                path: f.path,
                kind: f.kind,
                content: f.content,
              })),
            }),
          });
          if (active && compRes.ok) {
            const compiled = (await compRes.json()) as CompileResponse;
            setCompileResult(compiled);
          }
        } catch {
          // Preview remains optional if compile fails
        } finally {
          if (active) setIsCompiling(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [shareToken, user?.uid, supabaseUser?.id]);

  const files: SharedProjectFile[] = lookup?.files ?? [];
  const project = lookup?.project;
  const activeFile = files.find((f) => f.path === activePath) ?? null;

  const handleGateAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    try {
      if (authTab === 'signin') {
        const res = await signInWithEmailPassword(email, password);
        if (res.user) await onSupabaseAuthenticated(res.user);
      } else {
        const res = await signUpWithEmailPassword(email, password);
        if (res.session?.user) {
          await onSupabaseAuthenticated(res.session.user);
        } else {
          setAuthInfo(`If registration can proceed, a verification email will be sent to ${email.trim()}.`);
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!compileResult?.pdfBase64 || !project) return;
    const bytes = base64ToUint8(compileResult.pdfBase64);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.slug}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = async () => {
    if (!project) return;
    const zip = new JSZip();
    for (const f of files) {
      if (f.kind === 'binary') {
        zip.file(f.path, base64ToUint8(f.content));
      } else {
        zip.file(f.path, f.content);
      }
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.slug}.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCloneToWorkspace = async () => {
    if (!project) return;
    setIsCloning(true);
    try {
      await cloneSharedProjectToWorkspace(project, files);
      onExitShareView();
    } finally {
      setIsCloning(false);
    }
  };

  const handlePublicInverseSyncTex = async (page: number, x: number, y: number) => {
    if (!compileResult?.jobId) return;
    try {
      const res = await fetch('/api/synctex/inverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: compileResult.jobId, page, x, y }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { found: boolean; file: string; line: number };
      if (data.found && data.file) {
        setActivePath(data.file);
        if (viewMode === 'pdf') setViewMode('split');
        setTimeout(() => {
          editorRef.current?.revealLineInCenter(data.line);
          editorRef.current?.setPosition({ lineNumber: data.line, column: 1 });
        }, 60);
      }
    } catch {
      // Ignore synctex failures
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#09090B] text-xs text-[#A1A1AA]">
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-[#FAFAFA]" />
          <span>Loading shared manuscript...</span>
        </div>
      </div>
    );
  }

  if (!lookup || lookup.status === 'not_found') {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#09090B] p-6 text-[#FAFAFA]">
        <div className="w-full max-w-md rounded-lg border border-[#27272A] bg-[#111113] p-6 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B]">
            <Lock className="h-4 w-4 text-[#A1A1AA]" />
          </div>
          <h1 className="mt-4 text-base font-semibold text-[#FAFAFA]">Shared project unavailable</h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
            This share link is invalid, expired, or has been turned off by the owner.
          </p>
          <button
            type="button"
            onClick={onExitShareView}
            className="mt-5 rounded-md bg-[#FAFAFA] px-4 py-2 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7]"
          >
            Go to PaperBuild
          </button>
        </div>
      </div>
    );
  }

  if (lookup.status === 'auth_required') {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#09090B] p-6 text-[#FAFAFA]">
        <div className="w-full max-w-md rounded-lg border border-[#27272A] bg-[#111113] p-6 shadow-2xl">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B]">
              <Lock className="h-4 w-4 text-[#F59E0B]" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-[#FAFAFA]">
                Sign in to view &ldquo;{project?.name ?? 'Shared Manuscript'}&rdquo;
              </h1>
              <p className="text-[11px] text-[#71717A]">
                The owner requires an account to access this shared project.
              </p>
            </div>
          </div>

          {(authError || authNotice) && (
            <div className="mt-4 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              {authError || authNotice}
            </div>
          )}

          {authInfo && (
            <div className="mt-4 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-2 text-xs text-[#86EFAC]">
              {authInfo}
            </div>
          )}

          <div className="mt-5">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={onGoogleSignIn}
              className="gsi-material-button flex w-full items-center justify-center gap-2.5"
            >
              {isSigningIn ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#09090B]" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
              )}
              <span>Continue with Google</span>
            </button>
          </div>

          {isSupabaseConfigured && (
            <>
              <div className="my-4 flex items-center gap-3 text-[11px] text-[#52525B]">
                <span className="h-px flex-1 bg-[#27272A]" />
                <span>or email &amp; password</span>
                <span className="h-px flex-1 bg-[#27272A]" />
              </div>

              <div className="mb-3 flex gap-1 rounded-md border border-[#27272A] bg-[#09090B] p-1">
                <button
                  type="button"
                  onClick={() => setAuthTab('signin')}
                  className={`flex-1 rounded py-1 text-xs font-medium ${
                    authTab === 'signin' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab('signup')}
                  className={`flex-1 rounded py-1 text-xs font-medium ${
                    authTab === 'signup' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={(e) => void handleGateAuthSubmit(e)} className="space-y-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="h-9 w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="h-9 w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
                />
                <button
                  type="submit"
                  disabled={authBusy}
                  className="flex h-9 w-full items-center justify-center rounded-md bg-[#FAFAFA] text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-60"
                >
                  {authBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : authTab === 'signin' ? 'Sign In & Open' : 'Create Account'}
                </button>
              </form>
            </>
          )}

          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={onExitShareView}
              className="text-xs text-[#71717A] transition-colors hover:text-[#FAFAFA]"
            >
              Return to PaperBuild workspace
            </button>
          </div>
        </div>
      </div>
    );
  }

  const language = activeFile?.path.endsWith('.bib')
    ? 'bibtex'
    : activeFile?.path.endsWith('.tex') || activeFile?.path.endsWith('.sty') || activeFile?.path.endsWith('.cls')
      ? 'latex'
      : 'plaintext';

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#09090B] text-[#FAFAFA]">
      {/* Top Header */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-4 border-b border-[#27272A] bg-[#111113] px-3 text-xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowFiles((v) => !v)}
            title="Toggle Files"
            className={`rounded p-1.5 transition-colors ${
              showFiles ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onExitShareView}
            className="flex items-center gap-1.5 font-semibold tracking-tight text-[#FAFAFA] hover:underline whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>PaperBuild</span>
          </button>

          <span className="text-[#3F3F46]">/</span>

          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-[#FAFAFA]">{project?.name}</span>
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA] whitespace-nowrap">
              <Globe className="h-3 w-3 text-[#22C55E]" />
              <span>Public view</span>
              <span aria-hidden="true">·</span>
              <span>Read-only</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{project?.engine}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* View layout selector */}
          <div className="flex items-center rounded border border-[#27272A] bg-[#09090B] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                viewMode === 'split' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              Split
            </button>
            <button
              type="button"
              onClick={() => setViewMode('pdf')}
              className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                viewMode === 'pdf' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              <Eye className="h-3 w-3" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('source')}
              className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                viewMode === 'source' ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              <Code2 className="h-3 w-3" />
              <span>Source</span>
            </button>
          </div>

          {project?.allowDownload && (
            <>
              <button
                type="button"
                disabled={!compileResult?.pdfBase64}
                onClick={handleDownloadPdf}
                className="flex h-7 items-center gap-1.5 rounded border border-[#27272A] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#27272A] disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">PDF</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadZip()}
                className="flex h-7 items-center gap-1.5 rounded border border-[#27272A] bg-[#18181B] px-2.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#27272A] whitespace-nowrap"
              >
                <FolderArchive className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ZIP</span>
              </button>

              <button
                type="button"
                disabled={isCloning}
                onClick={() => void handleCloneToWorkspace()}
                className="flex h-7 items-center gap-1.5 rounded bg-[#FAFAFA] px-3 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-60 whitespace-nowrap"
              >
                {isCloning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CopyPlus className="h-3.5 w-3.5" />}
                <span>Make a Copy</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onExitShareView}
            className="flex h-7 items-center rounded border border-[#27272A] bg-[#09090B] px-2.5 text-xs text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] whitespace-nowrap"
          >
            {user || supabaseUser ? 'My Projects' : 'Open Workspace'}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Read-only file sidebar */}
        {showFiles && (
          <aside className="flex w-56 shrink-0 flex-col border-r border-[#27272A] bg-[#111113]">
            <div className="flex h-8 items-center justify-between border-b border-[#27272A] px-3 text-[11px] font-semibold text-[#A1A1AA]">
              <span>Manuscript Files</span>
              <span className="font-mono tabular-nums text-[#71717A]">{files.length}</span>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {files.map((f) => {
                const isActive = f.path === activePath;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => {
                      setActivePath(f.path);
                      if (viewMode === 'pdf') setViewMode('split');
                    }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      isActive
                        ? 'bg-[#18181B] font-medium text-[#FAFAFA]'
                        : 'text-[#A1A1AA] hover:bg-[#18181B]/60 hover:text-[#FAFAFA]'
                    }`}
                  >
                    {f.kind === 'binary' ? (
                      <FileImage className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                    ) : f.path.endsWith('.tex') ? (
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                    )}
                    <span className="truncate font-mono text-[11px]">{f.path}</span>
                  </button>
                );
              })}
            </div>
          </aside>
        )}

        {/* Source Viewer */}
        {viewMode !== 'pdf' && (
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#27272A] bg-[#111113] px-3 text-[11px] text-[#A1A1AA]">
              <span className="font-mono text-[#FAFAFA]">{activeFile?.path ?? 'No file selected'}</span>
              <span>Read-only source</span>
            </div>
            <div className="min-h-0 flex-1 bg-[#09090B]">
              {activeFile?.kind === 'binary' ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-xs text-[#71717A]">
                  <FileImage className="h-8 w-8 text-[#3F3F46]" />
                  <span>Binary asset ({activeFile.path})</span>
                </div>
              ) : (
                <Editor
                  height="100%"
                  language={language}
                  theme="paperbuild-dark"
                  value={activeFile?.content ?? ''}
                  onMount={(editor) => {
                    editorRef.current = editor;
                  }}
                  options={{
                    readOnly: true,
                    domReadOnly: true,
                    minimap: { enabled: false },
                    fontSize: 13,
                    fontFamily: '"JetBrains Mono", monospace',
                    wordWrap: 'on',
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    padding: { top: 14, bottom: 20 },
                  }}
                />
              )}
            </div>
          </main>
        )}

        {/* PDF Preview */}
        {viewMode !== 'source' && (
          <section
            className={`min-w-0 shrink-0 border-l border-[#27272A] ${
              viewMode === 'pdf' ? 'flex-1 border-l-0' : 'w-[44%] min-w-[320px]'
            }`}
          >
            <PdfViewer
              overrideCompileResult={compileResult}
              overrideIsCompiling={isCompiling}
              readOnly
              onPublicInverseSyncTex={(page, x, y) => void handlePublicInverseSyncTex(page, x, y)}
            />
          </section>
        )}
      </div>
    </div>
  );
}
