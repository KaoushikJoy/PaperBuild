import type * as Monaco from 'monaco-editor';

let registered = false;

interface CompletionContextData {
  getBibKeys: () => Array<{ key: string; title: string; author: string; year: string }>;
  getLabels: () => string[];
}

export function registerLatexLanguage(monaco: typeof Monaco, ctx: CompletionContextData): void {
  if (registered) return;
  registered = true;

  monaco.languages.register({ id: 'latex', extensions: ['.tex', '.cls', '.sty'] });
  monaco.languages.register({ id: 'bibtex', extensions: ['.bib'] });

  monaco.languages.setMonarchTokensProvider('latex', {
    tokenizer: {
      root: [
        [/%.*$/, 'comment'],
        [/\\(?:begin|end)\{[a-zA-Z0-9*]+\}/, 'keyword.control'],
        [/\\(?:section|subsection|subsubsection|paragraph|title|author|date|maketitle|input|include|bibliography|bibliographystyle|documentclass|usepackage)\b/, 'keyword'],
        [/\\(?:cite[pt]?|ref|eqref|label)\b/, 'type.identifier'],
        [/\\[a-zA-Z@]+\*?/, 'tag'],
        [/\$\$[\s\S]*?\$\$/, 'string.math'],
        [/\$[^$]*\$/, 'string.math'],
        [/[{}[\]]/, 'delimiter.bracket'],
      ],
    },
  });

  monaco.languages.setMonarchTokensProvider('bibtex', {
    tokenizer: {
      root: [
        [/%.*$/, 'comment'],
        [/@[a-zA-Z]+/, 'keyword'],
        [/[a-zA-Z]+\s*(?==)/, 'attribute.name'],
        [/"[^"]*"/, 'string'],
        [/[{}(),=]/, 'delimiter'],
      ],
    },
  });

  monaco.editor.defineTheme('paperbuild-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '71717A', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'FAFAFA', fontStyle: 'bold' },
      { token: 'keyword.control', foreground: 'E4E4E7', fontStyle: 'bold' },
      { token: 'tag', foreground: 'A1A1AA' },
      { token: 'type.identifier', foreground: '93C5FD' },
      { token: 'string.math', foreground: 'FDE68A' },
      { token: 'string', foreground: '86EFAC' },
      { token: 'attribute.name', foreground: 'D4D4D8' },
      { token: 'delimiter.bracket', foreground: '71717A' },
    ],
    colors: {
      'editor.background': '#09090B',
      'editor.foreground': '#FAFAFA',
      'editor.lineHighlightBackground': '#18181B',
      'editorLineNumber.foreground': '#52525B',
      'editorLineNumber.activeForeground': '#A1A1AA',
      'editorCursor.foreground': '#FAFAFA',
      'editor.selectionBackground': '#27272A',
      'editorWidget.background': '#111113',
      'editorWidget.border': '#27272A',
      'diffEditor.insertedTextBackground': '#16A34A26',
      'diffEditor.removedTextBackground': '#DC262626',
    },
  });

  monaco.languages.registerCompletionItemProvider('latex', {
    triggerCharacters: ['{', ','],
    provideCompletionItems(model, position) {
      const textUntilPos = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      // \cite{...} autocomplete from .bib files
      if (/\\cite[pt]?\{[^}]*$/.test(textUntilPos)) {
        return {
          suggestions: ctx.getBibKeys().map((b) => ({
            label: b.key,
            kind: monaco.languages.CompletionItemKind.Reference,
            detail: `${b.author} (${b.year})`,
            documentation: b.title,
            insertText: b.key,
            range,
          })),
        };
      }

      // \ref{...} and \eqref{...} autocomplete from \label{...}
      if (/\\(?:eq)?ref\{[^}]*$/.test(textUntilPos)) {
        return {
          suggestions: ctx.getLabels().map((lbl) => ({
            label: lbl,
            kind: monaco.languages.CompletionItemKind.Variable,
            detail: 'LaTeX label',
            insertText: lbl,
            range,
          })),
        };
      }

      return { suggestions: [] };
    },
  });
}
