import { useState } from 'react';
import {
  Database,
  CloudOff,
  FileText,
  Info,
  LogOut,
  Settings,
  Share2,
  UserRound,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { TexEngine } from '../../shared/types.ts';
import type { SupabaseUser } from '../../db/supabaseAuth.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';
import { vfs } from '../../vfs/vfs.ts';

type SettingsSection = 'General' | 'Profile' | 'Data' | 'About';

const sections: { id: SettingsSection; icon: typeof Settings }[] = [
  { id: 'General', icon: Settings },
  { id: 'Profile', icon: UserRound },
  { id: 'Data', icon: Database },
  { id: 'About', icon: FileText },
];

const engines: { value: TexEngine; label: string }[] = [
  { value: 'pdflatex', label: 'pdfLaTeX' },
  { value: 'xelatex', label: 'XeLaTeX' },
  { value: 'lualatex', label: 'LuaLaTeX' },
];

function getUserName(supabaseUser: SupabaseUser | null, firebaseUser: User | null): string {
  const metadata = supabaseUser?.user_metadata;
  for (const key of ['full_name', 'name', 'display_name']) {
    const value = metadata?.[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return firebaseUser?.displayName || 'Name not provided';
}

export function SettingsModal() {
  const showSettings = useIdeStore((s) => s.showSettings);
  const setShowSettings = useIdeStore((s) => s.setShowSettings);
  const projects = useIdeStore((s) => s.projects);
  const supabaseUser = useIdeStore((s) => s.supabaseUser);
  const firebaseUser = useIdeStore((s) => s.user);
  const driveConnected = useIdeStore((s) => s.driveConnected);
  const disconnectDrive = useIdeStore((s) => s.disconnectDrive);
  const defaultTexEngine = useIdeStore((s) => s.defaultTexEngine);
  const setDefaultTexEngine = useIdeStore((s) => s.setDefaultTexEngine);
  const openShareModal = useIdeStore((s) => s.openShareModal);
  const signOutUser = useIdeStore((s) => s.signOutUser);
  const signOutEverywhere = useIdeStore((s) => s.signOutEverywhere);
  const deleteAccount = useIdeStore((s) => s.deleteAccount);
  const requestConfirm = useIdeStore((s) => s.requestConfirm);
  const agentMessages = useIdeStore((s) => s.agentMessages);
  const isAgentRunning = useIdeStore((s) => s.isAgentRunning);
  const clearAgentConversation = useIdeStore((s) => s.clearAgentConversation);

  const [section, setSection] = useState<SettingsSection>('General');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  if (!showSettings) return null;

  const close = () => {
    setShowSettings(false);
    setError(null);
    setNotice(null);
  };

  const exportWorkspace = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const blob = await vfs.exportWorkspaceZip();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `paperbuild-workspace-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Workspace export downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the workspace.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      if (supabaseUser) {
        await signOutEverywhere();
      } else {
        await signOutUser();
      }
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectDrive = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const googleRevoked = await disconnectDrive();
      setNotice(
        googleRevoked
          ? 'Google Drive disconnected and its authorization revoked.'
          : 'Google Drive disconnected from PaperBuild. You can also remove its Google permission in your Google Account.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disconnect Google Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    setError(null);
    try {
      await deleteAccount();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account deletion failed.');
      setDeleteAccountOpen(false);
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="flex max-h-[calc(100dvh-1rem)] min-h-0 w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#27272A] bg-[#111113] text-[#FAFAFA] shadow-2xl sm:max-h-[85vh] sm:min-h-[430px] sm:flex-row">
        <aside className="shrink-0 border-b border-[#27272A] p-4 sm:w-48 sm:border-b-0 sm:border-r">
          <div className="flex items-center justify-between sm:mb-5">
            <h2 id="settings-title" className="px-2 text-base font-semibold">
              Settings
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close settings"
              className="rounded p-1.5 text-[#A1A1AA] hover:bg-[#27272A] hover:text-[#FAFAFA] sm:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <nav aria-label="Settings sections" className="mt-3 flex gap-1 overflow-x-auto sm:mt-0 sm:flex-col">
            {sections.map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSection(id);
                  setError(null);
                  setNotice(null);
                }}
                aria-current={section === id ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                  section === id
                    ? 'bg-[#27272A] text-[#FAFAFA]'
                    : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {id}
              </button>
            ))}
          </nav>
        </aside>

        <main className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8">
          <div className="mb-5 hidden items-center justify-between sm:flex">
            <h3 className="text-lg font-medium">{section}</h3>
            <button
              type="button"
              onClick={close}
              aria-label="Close settings"
              className="rounded p-1.5 text-[#A1A1AA] hover:bg-[#27272A] hover:text-[#FAFAFA]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {section === 'General' && (
            <section aria-labelledby="general-heading">
              <h3 id="general-heading" className="mb-4 text-lg font-medium sm:hidden">
                General
              </h3>
              <label className="flex flex-col gap-3 border-b border-[#27272A] py-4 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  <span className="block text-sm">Default compiler</span>
                  <span className="mt-1 block text-xs text-[#71717A]">
                    Used for new projects. Saved to Supabase when signed in, or this browser in local mode.
                  </span>
                </span>
                <select
                  aria-label="Default compiler for new projects"
                  value={defaultTexEngine}
                  onChange={async (event) => {
                    const engine = engines.find((option) => option.value === event.target.value)?.value;
                    if (!engine) return;
                    try {
                      await setDefaultTexEngine(engine);
                      setError(null);
                      setNotice('Default compiler saved.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Could not save this setting.');
                    }
                  }}
                  className="h-9 min-w-36 rounded-full border border-[#27272A] bg-[#18181B] px-3 text-sm text-[#FAFAFA] outline-none focus:border-[#52525B]"
                >
                  {engines.map((engine) => (
                    <option key={engine.value} value={engine.value}>
                      {engine.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="py-4 text-xs leading-relaxed text-[#71717A]">
                PaperBuild currently uses a dark interface and English labels. Theme and language choices are not
                offered until they can be applied throughout the editor.
              </p>
            </section>
          )}

          {section === 'Profile' && (
            <section aria-labelledby="profile-heading">
              <h3 id="profile-heading" className="mb-4 text-lg font-medium sm:hidden">
                Profile
              </h3>
              <div className="divide-y divide-[#27272A]">
                <ProfileRow label="Name" value={getUserName(supabaseUser, firebaseUser)} />
                <ProfileRow label="Email address" value={supabaseUser?.email || firebaseUser?.email || 'Not available'} />
                <ProfileRow
                  label="Phone number"
                  value={supabaseUser?.phone || firebaseUser?.phoneNumber || 'Not provided'}
                />
                <div className="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div>
                    <div className="text-sm">Google Drive</div>
                    <p className="mt-1 text-xs text-[#71717A]">
                      {driveConnected
                        ? 'Connected to this PaperBuild account across devices.'
                        : 'No Google Drive account is connected.'}
                    </p>
                  </div>
                  {driveConnected && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDisconnectDrive()}
                      className="flex shrink-0 items-center gap-2 rounded-full border border-[#EF4444]/60 px-3.5 py-2 text-sm text-[#F87171] hover:bg-[#EF4444]/10 disabled:opacity-50"
                    >
                      <CloudOff className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  )}
                </div>
                <div className="flex flex-col items-start gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div>
                    <div className="text-sm">{supabaseUser ? 'Log out of all devices' : 'Sign out'}</div>
                    <p className="mt-1 text-xs text-[#71717A]">
                      {supabaseUser
                        ? 'Revoke active PaperBuild sign-in sessions and disconnect this browser.'
                        : 'Disconnect the current local and Google Drive sessions.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSignOut()}
                    className="flex shrink-0 items-center gap-2 rounded-full border border-[#EF4444]/60 px-3.5 py-2 text-sm text-[#F87171] hover:bg-[#EF4444]/10 disabled:opacity-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {busy ? 'Signing out…' : supabaseUser ? 'Log out all' : 'Sign out'}
                  </button>
                </div>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-[#71717A]">
                Use the top-right button to sign out this device only. Log out all devices also signs out other
                PaperBuild sessions; existing access tokens may remain valid briefly until they expire.
              </p>
              {supabaseUser && (
                <div className="mt-6 flex flex-col items-start justify-between gap-4 border-t border-[#27272A] pt-5 sm:flex-row">
                  <div>
                    <div className="text-sm font-medium text-[#F87171]">Delete account and data</div>
                    <p className="mt-1 max-w-lg text-xs leading-relaxed text-[#71717A]">
                      Permanently remove your Supabase account, cloud projects, and share links. PaperBuild revokes
                      its saved Drive access first; deletion stops if Google cannot confirm revocation.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || deletingAccount}
                    onClick={() => {
                      setDeleteConfirmation('');
                      setDeleteAccountOpen(true);
                    }}
                    className="shrink-0 rounded-full border border-[#EF4444]/60 px-3.5 py-2 text-sm text-[#F87171] hover:bg-[#EF4444]/10 disabled:opacity-50"
                  >
                    Delete account
                  </button>
                </div>
              )}
            </section>
          )}

          {section === 'Data' && (
            <section aria-labelledby="data-heading" className="space-y-5">
              <h3 id="data-heading" className="text-lg font-medium sm:hidden">
                Data
              </h3>
              <div className="flex items-center justify-between gap-4 border-b border-[#27272A] pb-4">
                <div>
                  <div className="text-sm">Shared links</div>
                  <p className="mt-1 text-xs text-[#71717A]">
                    Manage sharing separately for each project.
                  </p>
                </div>
                <Share2 className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
              </div>

              <div className="divide-y divide-[#27272A]">
                {projects.length === 0 ? (
                  <p className="py-4 text-sm text-[#71717A]">No projects in this workspace.</p>
                ) : (
                  projects.map((project) => (
                    <div key={project.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm">{project.name}</div>
                        <div className="mt-1 text-xs text-[#71717A]">
                          {project.shareEnabled
                            ? project.shareAccess === 'authenticated'
                              ? 'Shared · account required'
                              : 'Shared · anyone with link'
                            : 'Not shared'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          openShareModal(project.id);
                        }}
                        className="shrink-0 rounded-full border border-[#3F3F46] px-3.5 py-1.5 text-sm hover:bg-[#27272A]"
                      >
                        Manage
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-[#27272A] py-4">
                <div>
                  <div className="text-sm">Export workspace</div>
                  <p className="mt-1 text-xs text-[#71717A]">
                    Download all project files in one ZIP archive.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || projects.length === 0}
                  onClick={() => void exportWorkspace()}
                  className="shrink-0 rounded-full border border-[#3F3F46] px-3.5 py-2 text-sm hover:bg-[#27272A] disabled:opacity-50"
                >
                  {busy ? 'Exporting…' : 'Export'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-[#27272A] py-4">
                <div>
                  <div className="text-sm">Clear assistant conversation</div>
                  <p className="mt-1 text-xs text-[#71717A]">
                    Remove the current project's in-memory assistant messages. This does not change project files.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isAgentRunning || agentMessages.length === 0}
                  onClick={() =>
                    requestConfirm({
                      title: 'Clear assistant conversation',
                      message: 'Remove the assistant messages for the current project? Project files will not change.',
                      confirmLabel: 'Clear conversation',
                      destructive: true,
                      onConfirm: clearAgentConversation,
                    })
                  }
                  className="shrink-0 rounded-full border border-[#EF4444]/60 px-3.5 py-2 text-sm text-[#F87171] hover:bg-[#EF4444]/10 disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            </section>
          )}

          {section === 'About' && (
            <section aria-labelledby="about-heading">
              <h3 id="about-heading" className="mb-4 text-lg font-medium sm:hidden">
                About
              </h3>
              <div className="flex items-center gap-3 border-b border-[#27272A] py-4">
                <Info className="h-5 w-5 text-[#A1A1AA]" />
                <div>
                  <div className="text-sm font-medium">PaperBuild</div>
                  <p className="mt-1 text-xs text-[#71717A]">A local-first LaTeX writing workspace.</p>
                </div>
              </div>
              <div className="border-b border-[#27272A] py-4">
                <div className="text-sm">Privacy and storage</div>
                <p className="mt-1 text-xs leading-relaxed text-[#71717A]">
                  Projects are stored in this browser and synchronized to your Supabase account when signed in.
                  AI requests are sent to the provider configured for your workspace.
                </p>
              </div>
              <a
                href="https://www.apache.org/licenses/LICENSE-2.0"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between py-4 text-sm hover:text-[#A1A1AA]"
              >
                Open source license
                <span className="text-xs text-[#71717A]">Apache License 2.0 ↗</span>
              </a>
            </section>
          )}

          {(error || notice) && (
            <p
              role={error ? 'alert' : 'status'}
              className={`mt-4 rounded-md border px-3 py-2 text-xs ${
                error
                  ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                  : 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#86EFAC]'
              }`}
            >
              {error || notice}
            </p>
          )}
        </main>
        </div>
      </div>

      {deleteAccountOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-2 sm:p-4" role="presentation">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            className="w-full max-w-md rounded-xl border border-[#7F1D1D] bg-[#111113] p-5 text-[#FAFAFA] shadow-2xl"
          >
            <h2 id="delete-account-title" className="text-base font-semibold text-[#F87171]">
              Permanently delete your account?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#D4D4D8]">
              This deletes your Supabase login, cloud projects and share links. Cached copies of those cloud projects
              on this browser are removed too. This cannot be undone.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                PaperBuild must confirm revocation of its saved Google Drive access before deletion can finish. Drive files
                and offline-only projects are not deleted; a separate Firebase identity is not deleted.
            </p>
            <label className="mt-5 block text-xs text-[#A1A1AA]">
              Type <span className="font-mono font-semibold text-[#FAFAFA]">DELETE</span> to confirm
              <input
                autoFocus
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                aria-label="Type DELETE to confirm account deletion"
                autoComplete="off"
                className="mt-2 h-10 w-full rounded-md border border-[#3F3F46] bg-[#09090B] px-3 text-sm text-[#FAFAFA] outline-none focus:border-[#EF4444]"
              />
            </label>
            {error && (
              <p role="alert" className="mt-3 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                {error}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setDeleteAccountOpen(false)}
                className="rounded-md border border-[#3F3F46] px-3.5 py-2 text-sm hover:bg-[#27272A] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAccount || deleteConfirmation !== 'DELETE'}
                onClick={() => void handleDeleteAccount()}
                className="rounded-md bg-[#DC2626] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deletingAccount ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <span className="text-sm">{label}</span>
      <span className="max-w-[65%] truncate text-right text-sm text-[#A1A1AA]">{value}</span>
    </div>
  );
}
