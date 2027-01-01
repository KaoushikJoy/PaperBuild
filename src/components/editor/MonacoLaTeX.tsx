import Editor, { loader } from '@monaco-editor/react';
import { Check, ChevronDown, ChevronUp, Columns2, FileImage, X } from 'lucide-react';
import * as monaco from 'monaco-editor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { computeInlineDiff, type InlineDiffResult } from '../../lib/inlineDiff.ts';
import { registerLatexLanguage } from '../../lib/latexLanguage.ts';
import type { ProposedFileOp } from '../../shared/types.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

// Bundle Monaco locally without external CDN
if (typeof self !== 'undefined') {
  (self as unknown as { MonacoEnvironment?: { getWorker: () => Worker } }).MonacoEnvironment = {
    getWorker() {
      return new Worker(new URL('monaco-editor/editor/editor.worker.js', import.meta.url), {
        type: 'module',
      });
    },
  };
}
loader.config({ monaco });

export function MonacoLaTeX() {
  const activeProject = useIdeStore((s) => s.activeProject);
  const activeTabPath = useIdeStore((s) => s.activeTabPath);
  const entries = useIdeStore((s) => s.entries);
  const changeSets = useIdeStore((s) => s.changeSets);
  const compileResult = useIdeStore((s) => s.compileResult);
  const cursorJump = useIdeStore((s) => s.cursorJump);
  const updateFileInMemory = useIdeStore((s) => s.updateFileInMemory);
  const saveAndCompile = useIdeStore((s) => s.saveAndCompile);
  const forwardSyncTex = useIdeStore((s) => s.forwardSyncTex);
  const acceptChangeSetOp = useIdeStore((s) => s.acceptChangeSetOp);
  const rejectChangeSetOp = useIdeStore((s) => s.rejectChangeSetOp);
  const resolveChangeSetHunk = useIdeStore((s) => s.resolveChangeSetHunk);
  const openOpDiff = useIdeStore((s) => s.openOpDiff);

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const codeLensEmitterRef = useRef<monaco.Emitter<monaco.languages.CodeLensProvider> | null>(null);
  const codeLensProviderRef = useRef<monaco.languages.CodeLensProvider | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const [focusedHunkIdx, setFocusedHunkIdx] = useState(0);
  const lastRevealedOpRef = useRef<string | null>(null);

  const activeEntry = useMemo(
    () => entries.find((e) => e.path === activeTabPath && e.type === 'file') ?? null,
    [entries, activeTabPath]
  );

  // Latest pending AI edit for the active tab (supports modify, create, and delete)
  const pendingChange = useMemo<{ changeSetId: string; op: ProposedFileOp } | null>(() => {
    if (!activeTabPath) return null;
    for (const cs of changeSets) {
      const op = cs.operations.find((o) => o.path === activeTabPath && o.status === 'pending');
      if (op) return { changeSetId: cs.id, op };
    }
    return null;
  }, [changeSets, activeTabPath]);

  const inlineDiff = useMemo<InlineDiffResult | null>(() => {
    if (!pendingChange) return null;
    return computeInlineDiff(
      pendingChange.op.originalContent ?? '',
      pendingChange.op.proposedContent ?? ''
    );
  }, [pendingChange]);

  const inlineStateRef = useRef<{
    pendingChange: { changeSetId: string; op: ProposedFileOp } | null;
    inlineDiff: InlineDiffResult | null;
  }>({ pendingChange: null, inlineDiff: null });
  inlineStateRef.current = { pendingChange, inlineDiff };

  // Register LaTeX/BibTeX language and autocomplete once
  useMemo(() => {
    registerLatexLanguage(monaco, {
      getBibKeys: () => {
        const bibKeys: Array<{ key: string; title: string; author: string; year: string }> = [];
        for (const e of entriesRef.current) {
          if (e.kind !== 'text' || !e.path.endsWith('.bib') || !e.textContent) continue;
          const regex = /@[a-zA-Z]+\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g;
          let m: RegExpExecArray | null;
          while ((m = regex.exec(e.textContent)) !== null) {
            const key = m[1].trim();
            const body = m[2];
            const title = /title\s*=\s*\{([^}]+)\}/i.exec(body)?.[1] ?? key;
            const author = /author\s*=\s*\{([^}]+)\}/i.exec(body)?.[1] ?? '';
            const year = /year\s*=\s*\{?(\d{4})\}?/i.exec(body)?.[1] ?? '';
            bibKeys.push({ key, title, author, year });
          }
        }
        return bibKeys;
      },
      getLabels: () => {
        const labels = new Set<string>();
        for (const e of entriesRef.current) {
          if (e.kind !== 'text' || !e.path.endsWith('.tex') || !e.textContent) continue;
          const regex = /\\label\{([^}]+)\}/g;
          let m: RegExpExecArray | null;
          while ((m = regex.exec(e.textContent)) !== null) {
            labels.add(m[1].trim());
          }
        }
        return Array.from(labels);
      },
    });
  }, []);

  // Register VS Code-style CodeLens inline Accept / Reject actions per hunk
  useEffect(() => {
    const emitter = new monaco.Emitter<monaco.languages.CodeLensProvider>();
    codeLensEmitterRef.current = emitter;

    const acceptCmd = monaco.editor.registerCommand(
      'paperbuild.acceptInlineHunk',
      (_accessor, changeSetId: string, opId: string, hunkIndex: number) => {
        void resolveChangeSetHunk(changeSetId, opId, hunkIndex, 'accept');
      }
    );

    const rejectCmd = monaco.editor.registerCommand(
      'paperbuild.rejectInlineHunk',
      (_accessor, changeSetId: string, opId: string, hunkIndex: number) => {
        void resolveChangeSetHunk(changeSetId, opId, hunkIndex, 'reject');
      }
    );

    const provider: monaco.languages.CodeLensProvider = {
      onDidChange: emitter.event,
      provideCodeLenses(model) {
        const editor = editorRef.current;
        if (!editor || model !== editor.getModel()) {
          return { lenses: [], dispose: () => {} };
        }
        const { pendingChange: pending, inlineDiff: diff } = inlineStateRef.current;
        if (!pending || !diff?.hasChanges) {
          return { lenses: [], dispose: () => {} };
        }

        const lenses: monaco.languages.CodeLens[] = [];
        for (const hunk of diff.hunks) {
          const range = {
            startLineNumber: hunk.viewStartLine,
            startColumn: 1,
            endLineNumber: hunk.viewStartLine,
            endColumn: 1,
          };
          lenses.push({
            range,
            id: `pb-accept-${hunk.index}`,
            command: {
              id: 'paperbuild.acceptInlineHunk',
              title: '✓ Accept Change',
              arguments: [pending.changeSetId, pending.op.id, hunk.index],
            },
          });
          lenses.push({
            range,
            id: `pb-reject-${hunk.index}`,
            command: {
              id: 'paperbuild.rejectInlineHunk',
              title: '✕ Reject Change',
              arguments: [pending.changeSetId, pending.op.id, hunk.index],
            },
          });
        }
        return { lenses, dispose: () => {} };
      },
    };
    codeLensProviderRef.current = provider;

    const reg = monaco.languages.registerCodeLensProvider(
      ['latex', 'bibtex', 'markdown', 'json', 'plaintext'],
      provider
    );

    return () => {
      reg.dispose();
      acceptCmd.dispose();
      rejectCmd.dispose();
      emitter.dispose();
      codeLensEmitterRef.current = null;
      codeLensProviderRef.current = null;
    };
  }, [resolveChangeSetHunk]);

  // Apply red/green line decorations and refresh CodeLens whenever pending diff updates
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (!decorationsRef.current) {
      decorationsRef.current = editor.createDecorationsCollection([]);
    }

    if (pendingChange && inlineDiff?.hasChanges) {
      const nextDecorations: monaco.editor.IModelDeltaDecoration[] = [
        ...inlineDiff.removedRanges.map((r) => ({
          range: new monaco.Range(r.startLine, 1, r.endLine, 1),
          options: {
            isWholeLine: true,
            className: 'pb-diff-removed-line',
            linesDecorationsClassName: 'pb-diff-removed-gutter',
          },
        })),
        ...inlineDiff.addedRanges.map((r) => ({
          range: new monaco.Range(r.startLine, 1, r.endLine, 1),
          options: {
            isWholeLine: true,
            className: 'pb-diff-added-line',
            linesDecorationsClassName: 'pb-diff-added-gutter',
          },
        })),
      ];
      decorationsRef.current.set(nextDecorations);

      if (lastRevealedOpRef.current !== pendingChange.op.id && inlineDiff.hunks.length > 0) {
        lastRevealedOpRef.current = pendingChange.op.id;
        setFocusedHunkIdx(0);
        editor.revealLineInCenter(inlineDiff.hunks[0].viewStartLine);
      } else if (focusedHunkIdx >= inlineDiff.hunks.length) {
        setFocusedHunkIdx(Math.max(0, inlineDiff.hunks.length - 1));
      }
    } else {
      decorationsRef.current.set([]);
      lastRevealedOpRef.current = null;
    }

    if (codeLensEmitterRef.current && codeLensProviderRef.current) {
      codeLensEmitterRef.current.fire(codeLensProviderRef.current);
    }
  }, [pendingChange, inlineDiff, activeTabPath, focusedHunkIdx]);

  // Sync compiler diagnostics to Monaco markers (suppressed while inline diff view is active)
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !activeTabPath) return;
    const model = editor.getModel();
    if (!model) return;

    if (pendingChange && inlineDiff?.hasChanges) {
      monaco.editor.setModelMarkers(model, 'paperbuild-tex', []);
      return;
    }

    const diags = (compileResult?.diagnostics ?? []).filter((d) => d.file === activeTabPath);
    const markers: monaco.editor.IMarkerData[] = diags.map((d) => ({
      severity:
        d.severity === 'error'
          ? monaco.MarkerSeverity.Error
          : d.severity === 'warning'
            ? monaco.MarkerSeverity.Warning
            : monaco.MarkerSeverity.Info,
      message: d.message,
      startLineNumber: Math.max(1, d.line),
      startColumn: 1,
      endLineNumber: Math.max(1, d.line),
      endColumn: model.getLineMaxColumn(Math.min(model.getLineCount(), Math.max(1, d.line))),
    }));
    monaco.editor.setModelMarkers(model, 'paperbuild-tex', markers);
  }, [compileResult, activeTabPath, pendingChange, inlineDiff]);

  // Handle jump-to-source from diagnostics or inverse SyncTeX
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !cursorJump || cursorJump.file !== activeTabPath) return;
    const line = Math.max(1, cursorJump.line);
    editor.revealLineInCenter(line);
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.focus();
  }, [cursorJump, activeTabPath]);

  const binaryImageUrl = useMemo(() => {
    if (!activeEntry || activeEntry.kind !== 'binary' || !activeEntry.binaryContent) return null;
    const lower = activeEntry.path.toLowerCase();
    if (!/\.(png|jpe?g|gif|webp)$/.test(lower)) return null;
    const mime = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.gif')
        ? 'image/gif'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
    const copy = new Uint8Array(activeEntry.binaryContent.byteLength);
    copy.set(activeEntry.binaryContent);
    const blob = new Blob([copy.buffer], { type: mime });
    return URL.createObjectURL(blob);
  }, [activeEntry]);

  useEffect(() => {
    return () => {
      if (binaryImageUrl) URL.revokeObjectURL(binaryImageUrl);
    };
  }, [binaryImageUrl]);

  const isInlineDiffActive = Boolean(pendingChange && inlineDiff?.hasChanges);

  const jumpToHunk = (idx: number) => {
    if (!inlineDiff || inlineDiff.hunks.length === 0 || !editorRef.current) return;
    const wrapped = (idx + inlineDiff.hunks.length) % inlineDiff.hunks.length;
    setFocusedHunkIdx(wrapped);
    editorRef.current.revealLineInCenter(inlineDiff.hunks[wrapped].viewStartLine);
  };

  if (!activeEntry && !isInlineDiffActive) {
    return (
      <div className="flex h-full items-center justify-center bg-[#09090B] p-6 text-xs text-[#A1A1AA]">
        Select a file from the Explorer to start editing.
      </div>
    );
  }

  if (activeEntry?.kind === 'binary' && !isInlineDiffActive) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#09090B] p-6">
        {binaryImageUrl ? (
          <div className="flex max-h-full max-w-full flex-col items-center gap-3">
            <img
              src={binaryImageUrl}
              alt={activeEntry.path}
              className="max-h-[65vh] max-w-full rounded border border-[#27272A] object-contain"
            />
            <span className="font-mono text-xs text-[#A1A1AA]">
              {activeEntry.path} · {(activeEntry.size / 1024).toFixed(1)} KB
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-xs text-[#A1A1AA]">
            <FileImage className="h-8 w-8 text-[#52525B]" />
            <span>Binary asset: {activeEntry.path}</span>
            <span className="font-mono text-[11px]">{activeEntry.size} bytes</span>
          </div>
        )}
      </div>
    );
  }

  const targetPath = activeTabPath || activeEntry?.path || 'main.tex';
  const language = targetPath.endsWith('.bib')
    ? 'bibtex'
    : targetPath.endsWith('.json')
      ? 'json'
      : targetPath.endsWith('.md')
        ? 'markdown'
        : 'latex';

  const editorValue = isInlineDiffActive
    ? inlineDiff!.combinedText
    : (activeEntry?.textContent ?? '');

  return (
    <div className="flex h-full w-full flex-col bg-[#09090B]">
      {isInlineDiffActive && pendingChange && inlineDiff && (
        <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-[#27272A] bg-[#111113] px-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-semibold text-[#FAFAFA] whitespace-nowrap">
              AI Proposed Changes
            </span>
            <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums whitespace-nowrap">
              {focusedHunkIdx + 1} / {inlineDiff.hunks.length}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => jumpToHunk(focusedHunkIdx - 1)}
                title="Previous change"
                className="rounded p-1 text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => jumpToHunk(focusedHunkIdx + 1)}
                title="Next change"
                className="rounded p-1 text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="hidden md:inline truncate text-[11px] text-[#71717A]">
              {pendingChange.op.reason}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openOpDiff(pendingChange.changeSetId, pendingChange.op)}
              title="Open side-by-side comparison"
              className="flex items-center gap-1 rounded border border-[#27272A] bg-[#09090B] px-2 py-1 text-[11px] text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA] whitespace-nowrap"
            >
              <Columns2 className="h-3 w-3" />
              <span className="hidden sm:inline">Side-by-Side</span>
            </button>
            <button
              type="button"
              onClick={() => rejectChangeSetOp(pendingChange.changeSetId, pendingChange.op.id)}
              className="flex items-center gap-1 rounded border border-[#27272A] bg-[#18181B] px-2.5 py-1 text-[11px] font-medium text-[#A1A1AA] hover:bg-[#27272A] hover:text-[#FAFAFA] whitespace-nowrap"
            >
              <X className="h-3 w-3 text-[#EF4444]" />
              <span>Reject File</span>
            </button>
            <button
              type="button"
              onClick={() => void acceptChangeSetOp(pendingChange.changeSetId, pendingChange.op.id)}
              className="flex items-center gap-1 rounded bg-[#FAFAFA] px-2.5 py-1 text-[11px] font-semibold text-[#09090B] hover:bg-[#E4E4E7] whitespace-nowrap"
            >
              <Check className="h-3 w-3" />
              <span>Accept File</span>
            </button>
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1">
        <Editor
          path={targetPath}
          language={language}
          theme="paperbuild-dark"
          value={editorValue}
          onChange={(val) => {
            if (isInlineDiffActive) return;
            if (val !== undefined && activeEntry && val !== (activeEntry.textContent ?? '')) {
              void updateFileInMemory(activeEntry.path, val);
            }
          }}
          onMount={(editor) => {
            editorRef.current = editor;
            decorationsRef.current = editor.createDecorationsCollection([]);
            // Ctrl/Cmd+S -> save & compile
            editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
              void saveAndCompile();
            });
            // Ctrl/Cmd+Alt+J -> forward SyncTeX
            editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyJ, () => {
              const pos = editor.getPosition();
              const currentPath = useIdeStore.getState().activeTabPath;
              if (pos && currentPath) {
                void forwardSyncTex(currentPath, pos.lineNumber);
              }
            });
          }}
          options={{
            readOnly: isInlineDiffActive || activeProject?.shareRole === 'viewer',
            codeLens: true,
            fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 13,
            lineHeight: 20,
            minimap: { enabled: false },
            wordWrap: 'on',
            scrollBeyondLastLine: false,
            padding: { top: 12, bottom: 140 },
            renderLineHighlight: 'line',
            tabSize: 2,
            automaticLayout: true,
            smoothScrolling: true,
            cursorBlinking: 'smooth',
          }}
        />
      </div>
    </div>
  );
}
