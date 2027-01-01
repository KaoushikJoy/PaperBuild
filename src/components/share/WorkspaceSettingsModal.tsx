import { Globe, UserCheck, X } from 'lucide-react';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function WorkspaceSettingsModal() {
  const showWorkspaceSettings = useIdeStore((s) => s.showWorkspaceSettings);
  const setShowWorkspaceSettings = useIdeStore((s) => s.setShowWorkspaceSettings);
  const defaultShareAccess = useIdeStore((s) => s.defaultShareAccess);
  const setDefaultShareAccess = useIdeStore((s) => s.setDefaultShareAccess);

  if (!showWorkspaceSettings) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-settings-title"
    >
      <div className="w-full max-w-md rounded-lg border border-[#27272A] bg-[#111113] text-[#FAFAFA] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#27272A] px-5 py-4">
          <div>
            <h2 id="workspace-settings-title" className="text-sm font-semibold text-[#FAFAFA]">
              Workspace Settings
            </h2>
            <p className="mt-0.5 text-[11px] text-[#71717A]">
              Configure default access policy for shared project links
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowWorkspaceSettings(false)}
            className="rounded p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="text-xs font-medium text-[#D4D4D8]">Default Public View Access</div>
          <p className="text-[11px] leading-relaxed text-[#71717A]">
            Choose whether newly shared projects can be opened without an account or require visitors to sign in first. You can override this per project in the Share dialog.
          </p>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => setDefaultShareAccess('public')}
              className={`flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors ${
                defaultShareAccess === 'public'
                  ? 'border-[#FAFAFA] bg-[#18181B]'
                  : 'border-[#27272A] bg-[#09090B] hover:border-[#3F3F46]'
              }`}
            >
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" />
              <div>
                <div className="text-xs font-medium text-[#FAFAFA]">Anyone with the link (No account needed)</div>
                <div className="mt-0.5 text-[11px] text-[#71717A]">
                  Public viewers can open shared manuscripts and PDFs immediately without signing in.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setDefaultShareAccess('authenticated')}
              className={`flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors ${
                defaultShareAccess === 'authenticated'
                  ? 'border-[#FAFAFA] bg-[#18181B]'
                  : 'border-[#27272A] bg-[#09090B] hover:border-[#3F3F46]'
              }`}
            >
              <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              <div>
                <div className="text-xs font-medium text-[#FAFAFA]">Signed-in users only (Account required)</div>
                <div className="mt-0.5 text-[11px] text-[#71717A]">
                  Visitors must sign in with a PaperBuild or Google account before viewing shared manuscripts.
                </div>
              </div>
            </button>
          </div>
        </div>

        <div className="flex justify-end border-t border-[#27272A] px-5 py-3">
          <button
            type="button"
            onClick={() => setShowWorkspaceSettings(false)}
            className="rounded-md bg-[#FAFAFA] px-4 py-1.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
