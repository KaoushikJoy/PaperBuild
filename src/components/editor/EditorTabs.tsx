import { FileCode2, FileImage, FileText, X } from 'lucide-react';
import { useIdeStore } from '../../store/useIdeStore.ts';
import { basenameVfs, isBinaryExtension } from '../../vfs/pathGuard.ts';

export function EditorTabs() {
  const openTabs = useIdeStore((s) => s.openTabs);
  const activeTabPath = useIdeStore((s) => s.activeTabPath);
  const dirtyPaths = useIdeStore((s) => s.dirtyPaths);
  const changeSets = useIdeStore((s) => s.changeSets);
  const openFile = useIdeStore((s) => s.openFile);
  const closeTab = useIdeStore((s) => s.closeTab);

  if (openTabs.length === 0) {
    return (
      <div className="flex h-9 items-center border-b border-[#27272A] bg-[#111113] px-3 text-xs text-[#A1A1AA]">
        No file open
      </div>
    );
  }

  return (
    <div className="flex h-9 items-center overflow-x-auto border-b border-[#27272A] bg-[#111113]">
      {openTabs.map((path) => {
        const active = path === activeTabPath;
        const dirty = Boolean(dirtyPaths[path]);
        const name = basenameVfs(path);
        const binary = isBinaryExtension(path);
        const pendingOp = changeSets
          .flatMap((cs) => cs.operations)
          .find((o) => o.path === path && o.status === 'pending');

        return (
          <div
            key={path}
            className={`group flex h-full shrink-0 items-center border-r border-[#27272A] transition-colors ${
              active ? 'bg-[#09090B] text-[#FAFAFA]' : 'bg-[#111113] text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]'
            }`}
          >
            <button
              type="button"
              onClick={() => void openFile(path)}
              title={pendingOp ? `${path} (AI changes pending)` : path}
              className="flex h-full items-center gap-1.5 pl-3 pr-1.5 text-xs font-medium whitespace-nowrap"
            >
              {binary ? (
                <FileImage className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
              ) : path.endsWith('.bib') ? (
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
              ) : (
                <FileText className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
              )}
              <span>{name}</span>
              {pendingOp ? (
                <span
                  className="ml-0.5 font-mono text-[10px] font-semibold text-[#F59E0B]"
                  title="AI proposed changes pending review"
                >
                  {pendingOp.type === 'create' ? 'A' : pendingOp.type === 'delete' ? 'D' : 'M'}
                </span>
              ) : (
                dirty && <span className="ml-0.5 text-[10px] text-[#FAFAFA]" title="Unsaved changes">●</span>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                closeTab(path);
              }}
              aria-label={`Close ${name}`}
              className="mr-1.5 rounded p-0.5 text-[#71717A] opacity-70 transition-colors hover:bg-[#27272A] hover:text-[#FAFAFA] group-hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
