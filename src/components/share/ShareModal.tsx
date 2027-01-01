import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  listProjectShares,
  removeProjectShare,
  shareProjectWithEmail,
  type ProjectShareMember,
} from '../../db/projectRepository.ts';
import type { ShareAccessLevel } from '../../shared/types.ts';
import { buildShareUrl } from '../../share/shareClient.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function ShareModal() {
  const shareModalProjectId = useIdeStore((s) => s.shareModalProjectId);
  const projects = useIdeStore((s) => s.projects);
  const activeProject = useIdeStore((s) => s.activeProject);
  const supabaseUser = useIdeStore((s) => s.supabaseUser);
  const closeShareModal = useIdeStore((s) => s.closeShareModal);
  const updateProjectShareSettings = useIdeStore((s) => s.updateProjectShareSettings);

  const project =
    (activeProject?.id === shareModalProjectId ? activeProject : null) ??
    projects.find((p) => p.id === shareModalProjectId) ??
    null;

  const [enabled, setEnabled] = useState(false);
  const [access, setAccess] = useState<ShareAccessLevel>('public');
  const [allowDownload, setAllowDownload] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePermission, setInvitePermission] = useState<'viewer' | 'editor'>('viewer');
  const [sharedMembers, setSharedMembers] = useState<ProjectShareMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberActionEmail, setMemberActionEmail] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const canManageSharing = !project?.shareRole || project.shareRole === 'owner';

  useEffect(() => {
    if (!project) return;
    setEnabled(Boolean(project.shareEnabled));
    setAccess(project.shareAccess ?? 'public');
    setAllowDownload(project.shareAllowDownload ?? true);
    setCopied(false);
    setErrorMsg(null);
    setStatusMsg(null);
    setInviteEmail('');
    setInvitePermission('viewer');
    setSharedMembers([]);
    setInviteError(null);
    setInviteStatus(null);
  }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    if (!project || !shareModalProjectId || !canManageSharing || !supabaseUser) {
      setSharedMembers([]);
      setLoadingMembers(false);
      return () => {
        active = false;
      };
    }

    setLoadingMembers(true);
    void listProjectShares(project.id)
      .then((members) => {
        if (active) setSharedMembers(members);
      })
      .catch((error) => {
        if (active) {
          setInviteError(error instanceof Error ? error.message : 'Unable to load project access list.');
        }
      })
      .finally(() => {
        if (active) setLoadingMembers(false);
      });

    return () => {
      active = false;
    };
  }, [project?.id, shareModalProjectId, canManageSharing, supabaseUser?.id]);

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
        setStatusMsg(
          sharedMembers.length > 0
            ? 'Public link disabled. Individual account shares are unchanged.'
            : 'Sharing turned off. Only you can access this project.'
        );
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

  const refreshSharedMembers = async (projectId: string) => {
    setSharedMembers(await listProjectShares(projectId));
  };

  const handleShareWithEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!project || !inviteEmail.trim()) return;

    const email = inviteEmail.trim();
    setMemberActionEmail(email);
    setInviteError(null);
    setInviteStatus(null);
    try {
      await shareProjectWithEmail(project.id, email, invitePermission);
      await refreshSharedMembers(project.id);
      setInviteEmail('');
      setInviteStatus(`Project shared with ${email}. It will appear in their Projects list.`);
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'Unable to share with this account.');
    } finally {
      setMemberActionEmail(null);
    }
  };

  const handlePermissionChange = async (member: ProjectShareMember, permission: 'viewer' | 'editor') => {
    if (!project || permission === member.permission) return;
    setMemberActionEmail(member.email);
    setInviteError(null);
    setInviteStatus(null);
    try {
      await shareProjectWithEmail(project.id, member.email, permission);
      await refreshSharedMembers(project.id);
      setInviteStatus(`Access updated for ${member.email}.`);
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'Unable to update project access.');
    } finally {
      setMemberActionEmail(null);
    }
  };

  const handleRemoveAccess = async (member: ProjectShareMember) => {
    if (!project) return;
    setMemberActionEmail(member.email);
    setInviteError(null);
    setInviteStatus(null);
    try {
      await removeProjectShare(project.id, member.email);
      await refreshSharedMembers(project.id);
      setInviteStatus(`Access removed for ${member.email}.`);
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'Unable to remove project access.');
    } finally {
      setMemberActionEmail(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-lg border border-[#27272A] bg-[#111113] text-[#FAFAFA] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#27272A] px-5 py-4">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="truncate text-sm font-semibold text-[#FAFAFA]">
              Share "{project.name}"
            </h2>
            <p className="mt-0.5 text-[11px] text-[#71717A]">
              Manage access and download permissions for this project
            </p>
          </div>

          <button
            type="button"
            onClick={closeShareModal}
            title="Close"
            className="rounded p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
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
                        ? sharedMembers.length > 0
                          ? 'Only you and the accounts listed below can open this project.'
                          : 'Only you can open this project.'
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

            <section className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
              <div className="text-xs font-medium text-[#FAFAFA]">Share with specific people</div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#71717A]">
                Only existing PaperBuild accounts can be added. Shared projects appear in the recipient&apos;s
                Projects list. No email notification is sent.
              </p>

              {!supabaseUser ? (
                <p className="mt-3 rounded border border-amber-400/20 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                  Sign in with a PaperBuild account and configure Supabase cloud storage to share by email.
                </p>
              ) : canManageSharing ? (
                <>
                  <form onSubmit={(event) => void handleShareWithEmail(event)} className="mt-3 flex flex-wrap gap-2">
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(event) => setInviteEmail(event.target.value)}
                      placeholder="person@example.com"
                      aria-label="Account email to share with"
                      disabled={memberActionEmail !== null}
                      className="h-9 min-w-[180px] flex-1 rounded-md border border-[#27272A] bg-[#111113] px-3 text-xs text-[#FAFAFA] placeholder-[#71717A] outline-none focus:border-[#52525B] disabled:opacity-50"
                    />
                    <select
                      aria-label="Permission for new share"
                      value={invitePermission}
                      onChange={(event) => setInvitePermission(event.target.value as 'viewer' | 'editor')}
                      disabled={memberActionEmail !== null}
                      className="h-9 rounded-md border border-[#27272A] bg-[#111113] px-2 text-xs text-[#FAFAFA] outline-none"
                    >
                      <option value="viewer">Can view</option>
                      <option value="editor">Can edit</option>
                    </select>
                    <button
                      type="submit"
                      disabled={memberActionEmail !== null || !inviteEmail.trim()}
                      className="h-9 rounded-md bg-[#FAFAFA] px-3 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-50"
                    >
                      {memberActionEmail === inviteEmail.trim() ? 'Sharing…' : 'Share'}
                    </button>
                  </form>

                  <div className="mt-3 space-y-2 border-t border-[#27272A] pt-3">
                    {loadingMembers ? (
                      <div className="flex items-center gap-2 text-[11px] text-[#A1A1AA]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Loading access…
                      </div>
                    ) : sharedMembers.length > 0 ? (
                      sharedMembers.map((member) => (
                        <div key={member.email} className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-xs text-[#D4D4D8]">{member.email}</span>
                          <select
                            aria-label={`Access for ${member.email}`}
                            value={member.permission}
                            disabled={memberActionEmail !== null}
                            onChange={(event) =>
                              void handlePermissionChange(member, event.target.value as 'viewer' | 'editor')
                            }
                            className="h-8 rounded border border-[#27272A] bg-[#111113] px-2 text-[11px] text-[#FAFAFA] outline-none"
                          >
                            <option value="viewer">Can view</option>
                            <option value="editor">Can edit</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Remove access for ${member.email}`}
                            title="Remove access"
                            disabled={memberActionEmail !== null}
                            onClick={() => void handleRemoveAccess(member)}
                            className="rounded border border-[#27272A] p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#EF4444] disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    ) : (
                      <p className="text-[11px] text-[#71717A]">No accounts have access yet.</p>
                    )}
                  </div>
                  {inviteError && (
                    <p role="alert" className="mt-2 text-[11px] text-[#FCA5A5]">{inviteError}</p>
                  )}
                  {inviteStatus && !inviteError && (
                    <p role="status" className="mt-2 text-[11px] text-[#86EFAC]">{inviteStatus}</p>
                  )}
                </>
              ) : (
                <p className="mt-3 text-[11px] text-[#71717A]">Only the project owner can manage access.</p>
              )}
            </section>

            <div className="flex items-start justify-between gap-4 rounded-md border border-[#27272A] bg-[#09090B] p-3">
              <div>
                <div className="text-xs font-medium text-[#FAFAFA]">Allow download &amp; copy to workspace</div>
                <p className="mt-1 text-[11px] text-[#71717A]">
                  Let viewers download the compiled PDF, export a ZIP archive, or clone a copy to their workspace.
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
