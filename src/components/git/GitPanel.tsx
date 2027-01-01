import { FileDiff, GitBranch, GitCommit, History, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function GitPanel() {
  const gitStatuses = useIdeStore((s) => s.gitStatuses);
  const gitCommits = useIdeStore((s) => s.gitCommits);
  const commitGitChanges = useIdeStore((s) => s.commitGitChanges);
  const rollbackGitCommit = useIdeStore((s) => s.rollbackGitCommit);
  const openGitFileDiff = useIdeStore((s) => s.openGitFileDiff);

  const [message, setMessage] = useState('');
  const [committing, setCommitting] = useState(false);

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || committing) return;
    setCommitting(true);
    try {
      await commitGitChanges(message);
      setMessage('');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#111113]">
      <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5 text-[#FAFAFA]">
          <GitBranch className="h-3.5 w-3.5 text-[#A1A1AA]" />
          <span className="font-mono">main</span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
          {gitStatuses.length} changed
        </span>
      </div>

      {/* Commit form */}
      <form onSubmit={handleCommit} className="border-b border-[#27272A] p-2.5">
        <input
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Commit message..."
          className="w-full rounded border border-[#27272A] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA] placeholder-[#52525B] outline-none focus:border-[#52525B]"
        />
        <button
          type="submit"
          disabled={committing || !message.trim() || gitStatuses.length === 0}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded bg-[#FAFAFA] px-3 py-1.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-40"
        >
          <GitCommit className="h-3.5 w-3.5" />
          <span>{committing ? 'Committing...' : 'Commit Snapshot'}</span>
        </button>
      </form>

      <div className="flex-1 overflow-y-auto">
        {/* Changed files */}
        <div className="border-b border-[#27272A] p-2.5">
          <div className="mb-1.5 text-[11px] font-semibold text-[#A1A1AA]">Working Tree</div>
          {gitStatuses.length === 0 ? (
            <div className="text-xs text-[#71717A]">Working tree clean.</div>
          ) : (
            <div className="space-y-1">
              {gitStatuses.map((item) => {
                const badge = item.status === 'added' ? 'A' : item.status === 'deleted' ? 'D' : 'M';
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => void openGitFileDiff(item.path)}
                    className="flex w-full items-center justify-between rounded border border-[#27272A] bg-[#09090B] px-2 py-1.5 text-left transition-colors hover:bg-[#18181B]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          badge === 'A'
                            ? 'text-[#22C55E]'
                            : badge === 'D'
                              ? 'text-[#EF4444]'
                              : 'text-[#F59E0B]'
                        }`}
                      >
                        {badge}
                      </span>
                      <span className="truncate font-mono text-[11px] text-[#FAFAFA]">{item.path}</span>
                    </div>
                    <FileDiff className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Commit history */}
        <div className="p-2.5">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-[#A1A1AA]">
            <History className="h-3.5 w-3.5" />
            <span>Commit History</span>
          </div>
          {gitCommits.length === 0 ? (
            <div className="text-xs text-[#71717A]">No commits yet.</div>
          ) : (
            <div className="space-y-1.5">
              {gitCommits.map((c, idx) => (
                <div
                  key={c.oid}
                  className="rounded border border-[#27272A] bg-[#09090B] p-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-[#FAFAFA] leading-snug">{c.message}</span>
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => rollbackGitCommit(c.oid)}
                        title="Restore this snapshot"
                        className="shrink-0 rounded p-1 text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#71717A]">
                    <span>{c.oid.slice(0, 7)}</span>
                    <span>·</span>
                    <span>{new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
