import { DiffEditor } from '@monaco-editor/react';
import { Check, X } from 'lucide-react';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function DiffPreviewModal() {
  const diffPreview = useIdeStore((s) => s.diffPreview);
  const setDiffPreview = useIdeStore((s) => s.setDiffPreview);
  const acceptChangeSetOp = useIdeStore((s) => s.acceptChangeSetOp);
  const rejectChangeSetOp = useIdeStore((s) => s.rejectChangeSetOp);

  if (!diffPreview) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6">
      <div className="flex h-[82vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-[#27272A] bg-[#111113] shadow-2xl">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#27272A] px-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="truncate text-xs font-semibold text-[#FAFAFA]">{diffPreview.title}</span>
            <span className="font-mono text-[11px] text-[#A1A1AA] truncate">{diffPreview.path}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {diffPreview.changeSetId && diffPreview.opId && (
              <>
                <button
                  type="button"
                  onClick={() => rejectChangeSetOp(diffPreview.changeSetId!, diffPreview.opId!)}
                  className="flex items-center gap-1.5 rounded border border-[#27272A] bg-[#18181B] px-2.5 py-1 text-xs font-medium text-[#A1A1AA] transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA]"
                >
                  <X className="h-3.5 w-3.5 text-[#EF4444]" />
                  <span>Reject</span>
                </button>
                <button
                  type="button"
                  onClick={() => void acceptChangeSetOp(diffPreview.changeSetId!, diffPreview.opId!)}
                  className="flex items-center gap-1.5 rounded bg-[#FAFAFA] px-3 py-1 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7]"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Accept Patch</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDiffPreview(null)}
              className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
              aria-label="Close diff preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#09090B]">
          <DiffEditor
            original={diffPreview.original}
            modified={diffPreview.modified}
            language={diffPreview.language}
            theme="paperbuild-dark"
            options={{
              readOnly: true,
              renderSideBySide: true,
              fontFamily: 'JetBrains Mono, ui-monospace, monospace',
              fontSize: 12.5,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              automaticLayout: true,
            }}
          />
        </div>
      </div>
    </div>
  );
}
