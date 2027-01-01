import { AlertTriangle, X } from 'lucide-react';
import { useState } from 'react';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function ConfirmDialog() {
  const confirmModal = useIdeStore((s) => s.confirmModal);
  const closeConfirm = useIdeStore((s) => s.closeConfirm);
  const [busy, setBusy] = useState(false);

  if (!confirmModal) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await confirmModal.onConfirm();
      closeConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-lg border border-[#27272A] bg-[#111113] p-5 text-[#FAFAFA] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {confirmModal.destructive && (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
            )}
            <h2 className="text-sm font-semibold text-[#FAFAFA]">{confirmModal.title}</h2>
          </div>
          <button
            type="button"
            onClick={closeConfirm}
            disabled={busy}
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#A1A1AA]">{confirmModal.message}</p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={closeConfirm}
            disabled={busy}
            className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              confirmModal.destructive
                ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                : 'bg-[#FAFAFA] text-[#09090B] hover:bg-[#E4E4E7]'
            }`}
          >
            {busy ? 'Working...' : confirmModal.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
