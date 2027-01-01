import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ShareAccessLevel } from '../../shared/types.ts';
import { buildShareUrl } from '../../share/shareClient.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function ShareModal() {
  const shareModalProjectId = useIdeStore((s) => s.shareModalProjectId);
  const projects = useIdeStore((s) => s.projects);
  const activeProject = useIdeStore((s) => s.activeProject);
  const defaultShareAccess = useIdeStore((s) => s.defaultShareAccess);
  const closeShareModal = useIdeStore((s) => s.closeShareModal);
  const setDefaultShareAccess = useIdeStore((s) => s.setDefaultShareAccess);
  const updateProjectShareSettings = useIdeStore((s) => s.updateProjectShareSettings);

  const project =
    (activeProject?.id === shareModalProjectId ? activeProject : null) ??
    projects.find((p) => p.id === shareModalProjectId) ??
    null;

  const [tab, setTab] = useState<'share' | 'settings'>('share');
  const [enabled, setEnabled] = useState(false);
  const [access, setAccess] = useState<ShareAccessLevel>('public');
  const [allowDownload, setAllowDownload] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!project) return;
    setTab('share');
    setEnabled(Boolean(project.shareEnabled));
    setAccess(project.shareAccess ?? defaultShareAccess);
    setAllowDownload(project.shareAllowDownload ?? true);
    setCopied(false);
    setErrorMsg(null);
    setStatusMsg(null);
  }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!shareModalProjectId || !project) return null;

  const shareUrl = project.shareToken ? buildShareUrl(project.shareToken) : '';

  const applyChanges = async (next: {
    enabled: boolean;
    access: ShareAccessLevel;
    allowDownload: boolean;
    rotateToken?: boolean;
  }) => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await updateProjectShareSettings(project.id, next);
      setEnabled(Boolean(updated.shareEnabled));
      setAccess(updated.shareAccess ?? next.access);
      setAllowDownload(updated.shareAllowDownload ?? next.allowDownload);
      if (next.rotateToken) {
        setStatusMsg('Share link rotated. Previous links no longer work.');
      } else if (next.enabled) {
        setStatusMsg('Public view link is live and up to date.');
      } else {
        setStatusMsg('Sharing turned off. Only you can access this project.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save share settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Copy failed. Select the URL field and copy manually.');
    }
  };

  const handleEnableOrChangeGeneralAccess = async (mode: 'restricted' | 'public' | 'authenticated') => {
    if (mode === 'restricted') {
      setEnabled(false);
      await applyChanges({ enabled: false, access, allowDownload });
      return;
    }
    setEnabled(true);
    setAccess(mode);
    await applyChanges({ enabled: true, access: mode, allowDownload });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-[#27272A] bg-[#111113] text-[#FAFAFA] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#27272A] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {tab === 'settings' && (
              <button
                type="button"
                onClick={() => setTab('share')}
                className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
                title="Back to Share"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 id="share-modal-title" className="truncate text-sm font-semibold text-[#FAFAFA]">
                {tab === 'settings' ? 'Share settings' : `Share "${project.name}"`}
              </h2>
              <p className="mt-0.5 text-[11px] text-[#71717A]">
                {tab === 'settings'
                  ? 'Control public view account rules and viewer permissions'
                  : 'Invite others to view your manuscript and compiled PDF'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setTab((t) => (t === 'share' ? 'settings' : 'share'))}
              title="Share settings"
              className={`rounded p-1.5 transition-colors ${
                tab === 'settings'
                  ? 'bg-[#18181B] text-[#FAFAFA]'
                  : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={closeShareModal}
              title="Close"
              className="rounded p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'share' ? (
          <div className="space-y-5 px-5 py-4">
            {/* General access block (Google Drive / Sheets pattern) */}
            <div>
              <div className="mb-2 text-xs font-medium text-[#D4D4D8]">General access</div>

              <div className="flex items-start justify-between gap-3 rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#27272A] bg-[#18181B]">
                    {!enabled ? (
                      <Lock className="h-4 w-4 text-[#A1A1AA]" />
                    ) : access === 'authenticated' ? (
                      <UserCheck className="h-4 w-4 text-[#F59E0B]" />
                    ) : (
                      <Globe className="h-4 w-4 text-[#22C55E]" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="General access level"
                        disabled={saving}
                        value={!enabled ? 'restricted' : access}
                        onChange={(e) =>
                          void handleEnableOrChangeGeneralAccess(
                            e.target.value as 'restricted' | 'public' | 'authenticated'
                          )
                        }
                        className="h-8 rounded border border-[#27272A] bg-[#111113] px-2.5 text-xs font-medium text-[#FAFAFA] outline-none focus:border-[#52525B]"
                      >
                        <option value="restricted">Restricted</option>
                        <option value="public">Anyone with the link (No account needed)</option>
                        <option value="authenticated">Signed-in users with the link (Account required)</option>
                      </select>
                      {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#A1A1AA]" />}
                    </div>

                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#71717A]">
                      {!enabled
                        ? 'Only you can open this project.'
                        : access === 'authenticated'
                          ? 'Public view requires visitors to sign in with a PaperBuild or Google account.'
                          : 'Anyone on the internet with this link can view the source and PDF without an account.'}
                    </p>
                  </div>
                </div>

                {enabled && (
                  <span className="shrink-0 pt-1 text-[11px] font-medium text-[#A1A1AA]">Viewer</span>
                )}
              </div>
            </div>

            {/* Share link row */}
            {enabled && shareUrl && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-medium text-[#D4D4D8]">Public view link</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void applyChanges({ enabled: true, access, allowDownload, rotateToken: true })
                    }
                    className="flex items-center gap-1 text-[11px] text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Reset link</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="h-9 flex-1 rounded-md border border-[#27272A] bg-[#09090B] px-3 font-mono text-[11px] text-[#D4D4D8] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="flex h-9 items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-3 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy link'}</span>
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                {errorMsg}
              </div>
            )}

            {statusMsg && !errorMsg && (
              <div className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-xs text-[#A1A1AA]">
                {statusMsg}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 px-5 py-4">
            {/* Project Public View Settings */}
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-4 rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <div>
                  <div className="text-xs font-medium text-[#FAFAFA]">Require account for public view</div>
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    When enabled, visitors opening this shared link must sign in before viewing the manuscript or PDF.
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Require account for public view"
                  disabled={saving}
                  checked={access === 'authenticated'}
                  onChange={(e) => {
                    const nextAccess: ShareAccessLevel = e.target.checked ? 'authenticated' : 'public';
                    setAccess(nextAccess);
                    if (enabled) {
                      void applyChanges({ enabled: true, access: nextAccess, allowDownload });
                    }
                  }}
                  className="mt-1 h-4 w-4 accent-[#FAFAFA] cursor-pointer"
                />
              </div>

              <div className="flex items-start justify-between gap-4 rounded-md border border-[#27272A] bg-[#09090B] p-3">
                <div>
                  <div className="text-xs font-medium text-[#FAFAFA]">Allow download &amp; copy to workspace</div>
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    Let public viewers download the compiled PDF, export a ZIP archive, or clone a copy to their workspace.
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Allow download and copy to workspace"
                  disabled={saving}
                  checked={allowDownload}
                  onChange={(e) => {
                    const nextAllow = e.target.checked;
                    setAllowDownload(nextAllow);
                    if (enabled) {
                      void applyChanges({ enabled: true, access, allowDownload: nextAllow });
                    }
                  }}
                  className="mt-1 h-4 w-4 accent-[#FAFAFA] cursor-pointer"
                />
              </div>
            </div>

            <div className="border-t border-[#27272A] pt-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#D4D4D8]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#A1A1AA]" />
                <span>Default setting for newly shared projects</span>
              </div>
              <p className="mt-1 text-[11px] text-[#71717A]">
                Choose whether new public links allow anonymous access or require visitors to sign in.
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDefaultShareAccess('public')}
                  className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                    defaultShareAccess === 'public'
                      ? 'border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]'
                      : 'border-[#27272A] bg-[#09090B] text-[#A1A1AA] hover:text-[#FAFAFA]'
                  }`}
                >
                  <div className="font-medium">No account needed</div>
                  <div className="mt-0.5 text-[10px] text-[#71717A]">Anyone with the link</div>
                </button>
                <button
                  type="button"
                  onClick={() => setDefaultShareAccess('authenticated')}
                  className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                    defaultShareAccess === 'authenticated'
                      ? 'border-[#FAFAFA] bg-[#18181B] text-[#FAFAFA]'
                      : 'border-[#27272A] bg-[#09090B] text-[#A1A1AA] hover:text-[#FAFAFA]'
                  }`}
                >
                  <div className="font-medium">Account required</div>
                  <div className="mt-0.5 text-[10px] text-[#71717A]">Signed-in users only</div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#27272A] px-5 py-3">
          {enabled && shareUrl ? (
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open public view</span>
            </a>
          ) : (
            <span className="text-[11px] text-[#71717A]">
              {enabled ? 'Preparing link...' : 'Enable public view to generate a share link'}
            </span>
          )}

          <button
            type="button"
            onClick={closeShareModal}
            className="rounded-md bg-[#FAFAFA] px-4 py-1.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
