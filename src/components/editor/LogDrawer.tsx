import { AlertCircle, AlertTriangle, ChevronDown, Terminal } from 'lucide-react';
import { useIdeStore } from '../../store/useIdeStore.ts';

export function LogDrawer() {
  const showLogDrawer = useIdeStore((s) => s.showLogDrawer);
  const setShowLogDrawer = useIdeStore((s) => s.setShowLogDrawer);
  const logTab = useIdeStore((s) => s.logTab);
  const setLogTab = useIdeStore((s) => s.setLogTab);
  const compileResult = useIdeStore((s) => s.compileResult);
  const jumpToSource = useIdeStore((s) => s.jumpToSource);

  const diagnostics = compileResult?.diagnostics ?? [];
  const errorsCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningsCount = diagnostics.filter((d) => d.severity === 'warning').length;

  return (
    <div className="flex flex-col border-t border-[#27272A] bg-[#111113]">
      <div className="flex h-8 shrink-0 items-center justify-between px-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setLogTab('problems');
              setShowLogDrawer(true);
            }}
            className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showLogDrawer && logTab === 'problems'
                ? 'bg-[#18181B] text-[#FAFAFA]'
                : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
            }`}
          >
            <span>Problems</span>
            <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
              {errorsCount}E · {warningsCount}W
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLogTab('log');
              setShowLogDrawer(true);
            }}
            className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              showLogDrawer && logTab === 'log'
                ? 'bg-[#18181B] text-[#FAFAFA]'
                : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
            }`}
          >
            <Terminal className="h-3 w-3" />
            <span>Compiler Log</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          {compileResult && (
            <span className="font-mono text-[11px] tabular-nums text-[#A1A1AA]">
              {compileResult.success ? 'Build OK' : 'Build Failed'} · {compileResult.durationMs} ms
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowLogDrawer(!showLogDrawer)}
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
            aria-label={showLogDrawer ? 'Collapse log drawer' : 'Expand log drawer'}
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showLogDrawer ? '' : 'rotate-180'}`} />
          </button>
        </div>
      </div>

      {showLogDrawer && (
        <div className="h-44 overflow-y-auto border-t border-[#27272A] bg-[#09090B]">
          {logTab === 'problems' ? (
            diagnostics.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#71717A]">
                No errors or warnings reported.
              </div>
            ) : (
              <div className="divide-y divide-[#18181B]">
                {diagnostics.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => void jumpToSource(d.file, d.line)}
                    className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[#18181B]"
                  >
                    {d.severity === 'error' ? (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-medium text-[#FAFAFA] truncate">{d.message}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#71717A]">
                        {d.file}:{d.line}
                        {d.excerpt ? ` · ${d.excerpt}` : ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : (
            <pre className="whitespace-pre-wrap p-3 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
              {compileResult?.rawLog || 'Run Compile to inspect TeX output.'}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
