import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Square,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AgentMode, AgentProviderId } from '../../shared/types.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

const MODE_OPTIONS: Array<{ id: AgentMode; label: string; desc: string }> = [
  { id: 'review', label: 'Review', desc: 'Shows inline diffs on files to accept/reject' },
  { id: 'auto-accept', label: 'Auto-Accept', desc: 'Applies edits directly to files' },
  { id: 'autopilot', label: 'Autopilot', desc: 'Edits, compiles & repairs errors' },
];

export function FloatingAgentBar() {
  const activeProject = useIdeStore((s) => s.activeProject);
  const agentMode = useIdeStore((s) => s.agentMode);
  const setAgentMode = useIdeStore((s) => s.setAgentMode);
  const agentProvider = useIdeStore((s) => s.agentProvider);
  const setAgentProvider = useIdeStore((s) => s.setAgentProvider);
  const agentModel = useIdeStore((s) => s.agentModel);
  const setAgentModel = useIdeStore((s) => s.setAgentModel);
  const agentProviders = useIdeStore((s) => s.agentProviders);
  const loadAgentProviders = useIdeStore((s) => s.loadAgentProviders);
  const agentMessages = useIdeStore((s) => s.agentMessages);
  const changeSets = useIdeStore((s) => s.changeSets);
  const isAgentRunning = useIdeStore((s) => s.isAgentRunning);
  const agentStatusText = useIdeStore((s) => s.agentStatusText);
  const runAgentPrompt = useIdeStore((s) => s.runAgentPrompt);
  const stopAgentRun = useIdeStore((s) => s.stopAgentRun);
  const openFile = useIdeStore((s) => s.openFile);
  const rollbackPreAgent = useIdeStore((s) => s.rollbackPreAgent);

  const [prompt, setPrompt] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const [openMenu, setOpenMenu] = useState<'mode' | 'provider' | null>(null);
  const [isMobileCollapsed, setIsMobileCollapsed] = useState(() => window.innerWidth < 640);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void loadAgentProviders();
  }, [loadAgentProviders]);

  useEffect(() => {
    const mobileLayout = window.matchMedia('(max-width: 639px)');
    const updateMobileLayout = () => setIsMobileCollapsed(mobileLayout.matches);
    mobileLayout.addEventListener('change', updateMobileLayout);
    return () => mobileLayout.removeEventListener('change', updateMobileLayout);
  }, []);

  // Close upward menus when clicking outside
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Scroll conversation to latest response when expanded
  useEffect(() => {
    if (isExpanded && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [agentMessages, isExpanded]);

  const activeProviderInfo = agentProviders.find((p) => p.id === agentProvider);
  const defaultModelPlaceholder =
    activeProviderInfo?.defaultModel || (agentProvider === 'openai-compatible' ? 'gpt-4o' : 'gemini-helium');
  const activeModeLabel = MODE_OPTIONS.find((m) => m.id === agentMode)?.label ?? 'Review';
  const activeProviderLabel =
    agentProvider === 'openai-compatible'
      ? agentModel.trim() || 'OpenAI-Compatible'
      : agentModel.trim() || 'Gemini';

  const latestAssistantMsg = [...agentMessages].reverse().find((m) => m.role === 'assistant');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = prompt.trim();
    if (!clean || isAgentRunning) return;
    setPrompt('');
    setOpenMenu(null);
    void runAgentPrompt(clean);
  };

  const pendingOps = changeSets.flatMap((cs) => cs.operations).filter((op) => op.status === 'pending');

  if (activeProject?.shareRole === 'viewer') return null;

  if (isMobileCollapsed) {
    return (
      <div className="pointer-events-none absolute bottom-4 left-4 z-0 sm:hidden">
        <button
          type="button"
          onClick={() => setIsMobileCollapsed(false)}
          aria-label="Open AI chat"
          title="Open AI chat"
          className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-[#111113]/90 text-[#FAFAFA] shadow-xl backdrop-blur-xl transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <Sparkles className="h-5 w-5" />
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-0 flex justify-center px-4 xl:z-30">
      <div
        ref={rootRef}
        className="pointer-events-auto flex w-full max-w-2xl flex-col rounded-2xl border border-white/15 bg-[#111113]/65 text-xs text-[#FAFAFA] shadow-[0_16px_48px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl backdrop-saturate-150"
      >
        {/* Expandable conversation header at top of the floating dock */}
        {(agentMessages.length > 0 || isAgentRunning || pendingOps.length > 0) && (
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-1.5">
            <button
              type="button"
              onClick={() => setIsExpanded((v) => !v)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[11px] text-[#D4D4D8] hover:text-[#FAFAFA]"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
              )}
              {isAgentRunning ? (
                <span className="flex items-center gap-1.5 truncate text-[#FAFAFA]">
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                  <span className="truncate">{agentStatusText || 'Working...'}</span>
                </span>
              ) : latestAssistantMsg?.content ? (
                <span className="truncate text-[#A1A1AA]">
                  {isExpanded ? `Messages (${agentMessages.length})` : latestAssistantMsg.content}
                </span>
              ) : (
                <span className="text-[#A1A1AA]">Messages ({agentMessages.length})</span>
              )}
            </button>

            {pendingOps.length > 0 && (
              <button
                type="button"
                onClick={() => void openFile(pendingOps[0].path)}
                className="shrink-0 rounded-md border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-300 transition-colors hover:bg-amber-500/25"
                title="Jump to pending inline diff in editor"
              >
                {pendingOps.length} {pendingOps.length === 1 ? 'file' : 'files'} to review
              </button>
            )}
          </div>
        )}

        {/* Expanded upward message & AI response drawer (responses only; edits live on files) */}
        {isExpanded && agentMessages.length > 0 && (
          <div className="max-h-[38vh] space-y-2.5 overflow-y-auto border-b border-white/10 px-3.5 py-3">
            {agentMessages.map((msg) => {
              const cs = msg.changeSetId ? changeSets.find((c) => c.id === msg.changeSetId) : undefined;
              const touchedFiles = cs?.operations ?? [];

              return (
                <div
                  key={msg.id}
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    msg.role === 'user'
                      ? 'ml-8 border-white/15 bg-white/10 text-[#FAFAFA]'
                      : 'mr-4 border-white/10 bg-black/35 text-[#E4E4E7]'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between text-[10px] text-[#A1A1AA]">
                    <span className="font-semibold text-[#D4D4D8]">
                      {msg.role === 'user' ? 'You' : 'PaperBuild AI'}
                    </span>
                    <span className="font-mono">{msg.mode}</span>
                  </div>

                  {msg.content ? (
                    <div className="whitespace-pre-wrap leading-relaxed text-[#E4E4E7]">{msg.content}</div>
                  ) : (
                    isAgentRunning &&
                    msg.role === 'assistant' && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>{agentStatusText || 'Thinking...'}</span>
                      </div>
                    )
                  )}

                  {msg.role === 'assistant' && touchedFiles.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-1.5 text-[11px]">
                      <span className="text-[#A1A1AA]">Files:</span>
                      {touchedFiles.map((op) => (
                        <button
                          key={op.id}
                          type="button"
                          onClick={() => void openFile(op.path)}
                          className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-[#FAFAFA] hover:bg-white/15"
                          title="Open file in editor"
                        >
                          {op.path}
                        </button>
                      ))}
                      {cs?.preAgentCommitOid && (
                        <button
                          type="button"
                          onClick={() => rollbackPreAgent(cs.preAgentCommitOid!)}
                          className="ml-auto flex items-center gap-1 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-[#A1A1AA] hover:text-[#FAFAFA]"
                          title="Rollback to pre-AI Git checkpoint"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          <span>Rollback</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}

        {/* Chat composer box */}
        <form onSubmit={handleSubmit} className="px-3 pt-2.5 pb-2">
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder="Ask AI to edit LaTeX, add citations, or fix build errors..."
              className="max-h-28 min-h-[38px] w-full resize-none bg-transparent text-xs leading-relaxed text-[#FAFAFA] placeholder-[#A1A1AA]/65 outline-none"
            />

            {isAgentRunning ? (
              <button
                type="button"
                onClick={stopAgentRun}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/20 bg-white/15 px-3 text-[11px] font-semibold text-[#FAFAFA] transition-colors hover:bg-white/25"
                title="Stop AI generation"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!prompt.trim()}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAFAFA] text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:opacity-35"
                aria-label="Send prompt"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Bottom compact row: upward-expanding Mode & AI dropdowns */}
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
            <div className="flex items-center gap-1.5">
              {/* Upward Mode Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  disabled={isAgentRunning}
                  onClick={() => setOpenMenu((m) => (m === 'mode' ? null : 'mode'))}
                  className="flex h-6 items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 text-[11px] font-medium text-[#E4E4E7] transition-colors hover:bg-white/10 disabled:opacity-50"
                >
                  <span>{activeModeLabel}</span>
                  <ChevronUp className="h-3 w-3 text-[#A1A1AA]" />
                </button>

                {openMenu === 'mode' && (
                  <div className="absolute bottom-full left-0 z-40 mb-2 w-60 rounded-xl border border-white/15 bg-[#111113]/95 p-1.5 shadow-2xl backdrop-blur-xl">
                    {MODE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setAgentMode(opt.id);
                          setOpenMenu(null);
                        }}
                        className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                          agentMode === opt.id
                            ? 'bg-white/15 text-[#FAFAFA]'
                            : 'text-[#D4D4D8] hover:bg-white/10'
                        }`}
                      >
                        <div>
                          <div className="text-[11px] font-medium">{opt.label}</div>
                          <div className="text-[10px] text-[#A1A1AA]">{opt.desc}</div>
                        </div>
                        {agentMode === opt.id && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FAFAFA]" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Upward AI Provider & Model Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  disabled={isAgentRunning}
                  onClick={() => setOpenMenu((m) => (m === 'provider' ? null : 'provider'))}
                  className="flex h-6 max-w-[190px] items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 text-[11px] font-medium text-[#E4E4E7] transition-colors hover:bg-white/10 disabled:opacity-50"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-[#A1A1AA]" />
                  <span className="truncate">{activeProviderLabel}</span>
                  <ChevronUp className="h-3 w-3 shrink-0 text-[#A1A1AA]" />
                </button>

                {openMenu === 'provider' && (
                  <div className="absolute bottom-full left-0 z-40 mb-2 w-64 space-y-2 rounded-xl border border-white/15 bg-[#111113]/95 p-2 shadow-2xl backdrop-blur-xl">
                    <div className="space-y-1">
                      {(
                        [
                          { id: 'gemini', label: 'Gemini' },
                          { id: 'openai-compatible', label: 'OpenAI-Compatible' },
                        ] as Array<{ id: AgentProviderId; label: string }>
                      ).map((prov) => {
                        const info = agentProviders.find((p) => p.id === prov.id);
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            onClick={() => setAgentProvider(prov.id)}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                              agentProvider === prov.id
                                ? 'bg-white/15 text-[#FAFAFA]'
                                : 'text-[#D4D4D8] hover:bg-white/10'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-medium">{prov.label}</div>
                              <div className="truncate font-mono text-[10px] text-[#A1A1AA]">
                                {info?.defaultModel ||
                                  (prov.id === 'openai-compatible' ? 'gpt-4o' : 'gemini-helium')}
                              </div>
                            </div>
                            {agentProvider === prov.id && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#FAFAFA]" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="border-t border-white/10 pt-2">
                      <label className="mb-1 block text-[10px] font-medium text-[#A1A1AA]">
                        Model override (optional)
                      </label>
                      <input
                        type="text"
                        value={agentModel}
                        onChange={(e) => setAgentModel(e.target.value)}
                        placeholder={defaultModelPlaceholder}
                        className="h-7 w-full rounded-md border border-white/15 bg-black/50 px-2 font-mono text-[11px] text-[#FAFAFA] placeholder-[#71717A] outline-none focus:border-white/30"
                      />
                    </div>

                    {activeProviderInfo && !activeProviderInfo.configured && (
                      <p className="rounded-md border border-white/10 bg-black/40 px-2 py-1.5 text-[10px] leading-relaxed text-[#A1A1AA]">
                        {agentProvider === 'openai-compatible'
                          ? 'Set OPENAI_COMPAT_API_KEY and OPENAI_COMPAT_BASE_URL in Settings > Secrets.'
                          : 'Set GEMINI_API_KEY in Settings > Secrets.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex min-w-0 items-center gap-2">
              {activeProviderInfo && !activeProviderInfo.configured && (
                <span className="hidden truncate text-[10px] text-amber-300/90 sm:inline">
                  {agentProvider === 'openai-compatible'
                    ? 'Set OPENAI_COMPAT_API_KEY in Secrets'
                    : 'Set GEMINI_API_KEY in Secrets'}
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsMobileCollapsed(true)}
                aria-label="Hide AI chat"
                title="Hide AI chat"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/5 text-[#D4D4D8] transition-colors hover:bg-white/10 sm:hidden"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
