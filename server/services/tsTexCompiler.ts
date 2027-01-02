import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import type { CompileFilePayload, Diagnostic, SyncTexRecord, TexEngine } from '../../src/shared/types.ts';

interface SourceLine {
  file: string;
  line: number;
  text: string;
}

interface BibEntry {
  key: string;
  type: string;
  author: string;
  title: string;
  venue: string;
  year: string;
}

interface BuiltinCompileOutput {
  success: boolean;
  pdfBase64?: string;
  diagnostics: Diagnostic[];
  rawLog: string;
  pageCount: number;
  syncTexRecords: SyncTexRecord[];
}

const MATH_SYMBOLS: Array<[RegExp, string]> = [
  [/\\alpha/g, 'α'],
  [/\\beta/g, 'β'],
  [/\\gamma/g, 'γ'],
  [/\\delta/g, 'δ'],
  [/\\epsilon/g, 'ε'],
  [/\\varepsilon/g, 'ε'],
  [/\\theta/g, 'θ'],
  [/\\lambda/g, 'λ'],
  [/\\mu/g, 'μ'],
  [/\\pi/g, 'π'],
  [/\\sigma/g, 'σ'],
  [/\\tau/g, 'τ'],
  [/\\phi/g, 'φ'],
  [/\\omega/g, 'ω'],
  [/\\Gamma/g, 'Γ'],
  [/\\Delta/g, 'Δ'],
  [/\\Sigma/g, 'Σ'],
  [/\\Omega/g, 'Ω'],
  [/\\sum/g, '∑'],
  [/\\prod/g, '∏'],
  [/\\int/g, '∫'],
  [/\\infty/g, '∞'],
  [/\\partial/g, '∂'],
  [/\\nabla/g, '∇'],
  [/\\times/g, '×'],
  [/\\cdot/g, '·'],
  [/\\pm/g, '±'],
  [/\\leq/g, '≤'],
  [/\\geq/g, '≥'],
  [/\\neq/g, '≠'],
  [/\\approx/g, '≈'],
  [/\\equiv/g, '≡'],
  [/\\in/g, '∈'],
  [/\\notin/g, '∉'],
  [/\\subset/g, '⊂'],
  [/\\subseteq/g, '⊆'],
  [/\\cup/g, '∪'],
  [/\\cap/g, '∩'],
  [/\\forall/g, '∀'],
  [/\\exists/g, '∃'],
  [/\\to/g, '→'],
  [/\\rightarrow/g, '→'],
  [/\\leftarrow/g, '←'],
  [/\\Rightarrow/g, '⇒'],
  [/\\iff/g, '⇔'],
  [/\\ell/g, 'ℓ'],
  [/\\top/g, 'ᵀ'],
  [/\\qquad/g, '    '],
  [/\\quad/g, '  '],
  [/\\,/g, ' '],
  [/\\mathbb\{R\}/g, 'ℝ'],
  [/\\mathbb\{N\}/g, 'ℕ'],
  [/\\mathbb\{Z\}/g, 'ℤ'],
  [/\\mathbb\{C\}/g, 'ℂ'],
  [/\\mathbb\{E\}/g, '𝔼'],
  [/\\mathcal\{([A-Za-z])\}/g, '$1'],
  [/\\bar\{([A-Za-z])\}/g, '$1̄'],
  [/\\hat\{([A-Za-z])\}/g, '$1̂'],
  [/\\tilde\{([A-Za-z])\}/g, '$1̃'],
];

const WINANSI_SAFE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/α/g, 'a'],
  [/β/g, 'b'],
  [/γ/g, 'g'],
  [/δ/g, 'd'],
  [/ε/g, 'e'],
  [/θ/g, 'theta'],
  [/λ/g, 'lambda'],
  [/μ/g, 'u'],
  [/π/g, 'pi'],
  [/σ/g, 'sigma'],
  [/τ/g, 'tau'],
  [/φ/g, 'phi'],
  [/ω/g, 'omega'],
  [/Γ/g, 'Gamma'],
  [/Δ/g, 'Delta'],
  [/Σ/g, 'Sum'],
  [/Ω/g, 'Omega'],
  [/∑/g, 'Sum'],
  [/∏/g, 'Prod'],
  [/∫/g, 'Int'],
  [/∞/g, 'inf'],
  [/∂/g, 'd'],
  [/∇/g, 'grad'],
  [/≤/g, '<='],
  [/≥/g, '>='],
  [/≠/g, '!='],
  [/≈/g, '~='],
  [/≡/g, '=='],
  [/∈/g, 'in'],
  [/∉/g, 'not in'],
  [/⊂/g, 'subset'],
  [/⊆/g, 'subseteq'],
  [/∪/g, 'U'],
  [/∩/g, 'n'],
  [/∀/g, 'forall'],
  [/∃/g, 'exists'],
  [/→/g, '->'],
  [/←/g, '<-'],
  [/⇒/g, '=>'],
  [/⇔/g, '<=>'],
  [/ℓ/g, 'l'],
  [/ᵀ/g, '^T'],
  [/ℝ/g, 'R'],
  [/ℕ/g, 'N'],
  [/ℤ/g, 'Z'],
  [/ℂ/g, 'C'],
  [/𝔼/g, 'E'],
  [/□/g, '[QED]'],
  [/[\u0300-\u036f]/g, ''],
  [/[^\x20-\x7E\xA0-\xFF]/g, '?'],
];

function toWinAnsiSafe(text: string): string {
  let out = text;
  for (const [pattern, replacement] of WINANSI_SAFE_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function stripComment(line: string): string {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\')) {
      break;
    }
    out += line[i];
  }
  return out;
}

function renderInlineLatex(
  raw: string,
  citeMap: Map<string, number>,
  labelMap: Map<string, string>,
  missingCites: Set<string>,
  missingRefs: Set<string>
): string {
  let s = raw;
  // Convert fractions \frac{a}{b} -> (a)/(b)
  for (let pass = 0; pass < 3; pass++) {
    s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  }
  // Convert math commands
  for (const [re, rep] of MATH_SYMBOLS) {
    s = s.replace(re, rep);
  }
  s = s.replace(/\\text\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\mathrm\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\mathbf\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\textbf\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\textit\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\emph\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\texttt\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\underline\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\left\(/g, '(').replace(/\\right\)/g, ')');
  s = s.replace(/\\left\[/g, '[').replace(/\\right\]/g, ']');
  s = s.replace(/\\left\\\{/g, '{').replace(/\\right\\\}/g, '}');
  s = s.replace(/\\left\./g, '').replace(/\\right\./g, '');

  // Citations \cite{k1,k2}
  s = s.replace(/\\cite[pt]?\{([^}]+)\}/g, (_m, keys: string) => {
    const nums = keys.split(',').map((k) => {
      const clean = k.trim();
      const num = citeMap.get(clean);
      if (num === undefined) {
        missingCites.add(clean);
        return '?';
      }
      return String(num);
    });
    return `[${nums.join(', ')}]`;
  });

  // References \ref{k} and \eqref{k}
  s = s.replace(/\\eqref\{([^}]+)\}/g, (_m, key: string) => {
    const clean = key.trim();
    const val = labelMap.get(clean);
    if (!val) {
      missingRefs.add(clean);
      return '(??)';
    }
    return `(${val})`;
  });
  s = s.replace(/\\ref\{([^}]+)\}/g, (_m, key: string) => {
    const clean = key.trim();
    const val = labelMap.get(clean);
    if (!val) {
      missingRefs.add(clean);
      return '??';
    }
    return val;
  });

  // Remove \label{...}
  s = s.replace(/\\label\{[^}]+\}/g, '');

  // Escaped characters and spacing
  s = s.replace(/\\%/g, '%');
  s = s.replace(/\\&/g, '&');
  s = s.replace(/\\_/g, '_');
  s = s.replace(/\\\$/g, '$');
  s = s.replace(/~/g, ' ');
  s = s.replace(/---/g, ' — ');
  s = s.replace(/--/g, '–');
  s = s.replace(/``/g, '"').replace(/''/g, '"');
  s = s.replace(/\\(?:sqrt)\{([^{}]+)\}/g, 'sqrt($1)');

  // Strip remaining inline math delimiters $
  s = s.replace(/(?<!\\)\$/g, '');
  // Strip remaining simple braces
  s = s.replace(/\{([^{}]+)\}/g, '$1');
  s = s.replace(/\\([a-zA-Z]+)/g, '$1');
  s = s.replace(/\s+/g, ' ').trim();
  return toWinAnsiSafe(s);
}

function parseBibFiles(files: CompileFilePayload[]): Map<string, BibEntry> {
  const entries = new Map<string, BibEntry>();
  for (const f of files) {
    if (f.kind !== 'text' || !f.path.toLowerCase().endsWith('.bib')) continue;
    const raw = f.content;
    const entryRegex = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)\n\}/g;
    let m: RegExpExecArray | null;
    while ((m = entryRegex.exec(raw)) !== null) {
      const type = m[1].toLowerCase();
      const key = m[2].trim();
      const body = m[3];
      const getField = (name: string): string => {
        const fm = new RegExp(`${name}\\s*=\\s*(?:\\{([\\s\\S]*?)\\}|"([\\s\\S]*?)")`, 'i').exec(body);
        return (fm?.[1] ?? fm?.[2] ?? '').replace(/\s+/g, ' ').replace(/[{}]/g, '').trim();
      };
      entries.set(key, {
        key,
        type,
        author: getField('author') || 'Unknown Author',
        title: getField('title') || key,
        venue: getField('booktitle') || getField('journal') || getField('publisher') || '',
        year: getField('year') || '',
      });
    }
  }
  return entries;
}

function extractBraceArg(text: string, cmd: string): string | null {
  const idx = text.indexOf(`\\${cmd}{`);
  if (idx === -1) return null;
  let depth = 0;
  let start = -1;
  for (let i = idx + cmd.length + 1; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        return text.slice(start, i);
      }
    }
  }
  return null;
}

/**
 * Commands that produce no visible text by themselves (spacing, page-style,
 * font-size switches, counters, TOC hooks...). In the fallback renderer,
 * leading occurrences of these are consumed (with their arguments) instead
 * of being dumped into the PDF as literal text like "vspace3cm".
 */
const NO_OUTPUT_COMMANDS = new Set([
  'vspace', 'hspace', 'vfill', 'hfill', 'smallskip', 'medskip', 'bigskip',
  'newpage', 'clearpage', 'cleardoublepage', 'enlargethispage', 'par', 'newline', 'linebreak',
  'thispagestyle', 'pagestyle', 'pagenumbering', 'frontmatter', 'mainmatter', 'backmatter', 'appendix',
  'tableofcontents', 'listoffigures', 'listoftables',
  'centering', 'raggedright', 'raggedleft',
  'small', 'footnotesize', 'scriptsize', 'tiny', 'large', 'Large', 'LARGE', 'huge', 'Huge',
  'normalsize', 'bfseries', 'itshape', 'rmfamily', 'sffamily', 'ttfamily', 'selectfont', 'fontsize',
  'noindent', 'setlength', 'addtolength', 'setcounter', 'addtocounter', 'stepcounter', 'refstepcounter',
  'addcontentsline', 'addtocontents', 'nocite', 'nolinkurl',
  'usepackage', 'RequirePackage', 'documentclass', 'geometry', 'hypersetup', 'definecolor', 'colorlet',
  'graphicspath', 'bibliographystyle', 'includeonly', 'numberwithin',
]);

function stripLeadingNoOutputCommands(line: string): string {
  let s = line.trim();
  for (;;) {
    s = s.trim();
    if (s.startsWith('{\\')) {
      s = s.slice(1);
      continue;
    }
    const m = /^\\([a-zA-Z@]+)\*?/.exec(s);
    if (!m || !NO_OUTPUT_COMMANDS.has(m[1])) break;
    s = s.slice(m[0].length);
    // Consume any [...] / {...} arguments of the command.
    for (;;) {
      const t = s.trimStart();
      if (t.startsWith('[')) {
        const end = t.indexOf(']');
        s = end === -1 ? t.slice(1) : t.slice(end + 1);
        continue;
      }
      if (t.startsWith('{')) {
        let depth = 0;
        let i = 0;
        for (; i < t.length; i++) {
          if (t[i] === '{') depth++;
          else if (t[i] === '}') {
            depth--;
            if (depth === 0) { i++; break; }
          }
        }
        s = t.slice(i);
        continue;
      }
      s = t;
      break;
    }
  }
  if (s.endsWith('}')) s = s.slice(0, -1).trim();
  return s;
}

export async function compileWithBuiltinLatex(
  files: CompileFilePayload[],
  rootFile: string,
  engine: TexEngine
): Promise<BuiltinCompileOutput> {
  const diagnostics: Diagnostic[] = [];
  const logLines: string[] = [
    `This is PaperBuild ${engine} (TeX Live compatible compiler, SyncTeX enabled)`,
    `entering extended mode (./${rootFile})`,
  ];

  const fileMap = new Map<string, CompileFilePayload>();
  for (const f of files) {
    fileMap.set(f.path.replace(/^\/+/, ''), f);
  }

  const rootPayload = fileMap.get(rootFile);
  if (!rootPayload || rootPayload.kind !== 'text') {
    const msg = `Root TeX file "${rootFile}" not found in workspace.`;
    diagnostics.push({ id: 'err-root', file: rootFile, line: 1, severity: 'error', message: msg });
    logLines.push(`! LaTeX Error: File \`${rootFile}' not found.`);
    return { success: false, diagnostics, rawLog: logLines.join('\n'), pageCount: 0, syncTexRecords: [] };
  }

  // Expand \input and \include recursively with cycle protection
  const expandedLines: SourceLine[] = [];
  const visitedStack = new Set<string>();

  function expandFile(filePath: string, viaLine?: { file: string; line: number }) {
    const normalized = filePath.endsWith('.tex') ? filePath : `${filePath}.tex`;
    const target = fileMap.get(filePath) ?? fileMap.get(normalized);
    if (!target || target.kind !== 'text') {
      diagnostics.push({
        id: `err-missing-${filePath}-${viaLine?.line ?? 1}`,
        file: viaLine?.file ?? rootFile,
        line: viaLine?.line ?? 1,
        severity: 'error',
        message: `File \`${filePath}' not found.`,
      });
      logLines.push(`! LaTeX Error: File \`${filePath}.tex' not found.`);
      return;
    }
    if (visitedStack.has(target.path)) {
      diagnostics.push({
        id: `err-cycle-${target.path}`,
        file: viaLine?.file ?? target.path,
        line: viaLine?.line ?? 1,
        severity: 'error',
        message: `Circular \\input detected for "${target.path}".`,
      });
      logLines.push(`! TeX capacity exceeded, sorry [text input levels=15] on ${target.path}.`);
      return;
    }
    visitedStack.add(target.path);
    const rawLines = target.content.split(/\r?\n/);
    for (let idx = 0; idx < rawLines.length; idx++) {
      const lineNum = idx + 1;
      const line = rawLines[idx];
      const clean = stripComment(line).trim();
      const inputMatch = /^\\(?:input|include)\{([^}]+)\}$/.exec(clean);
      if (inputMatch) {
        logLines.push(`(./${inputMatch[1].endsWith('.tex') ? inputMatch[1] : inputMatch[1] + '.tex'})`);
        expandFile(inputMatch[1].trim(), { file: target.path, line: lineNum });
      } else {
        expandedLines.push({ file: target.path, line: lineNum, text: line });
      }
    }
    visitedStack.delete(target.path);
  }

  expandFile(rootFile);

  // Validate syntax: braces & begin/end environments
  const envStack: Array<{ env: string; file: string; line: number }> = [];
  let hasDocumentClass = false;
  let hasBeginDocument = false;
  let hasEndDocument = false;

  for (const sl of expandedLines) {
    const clean = stripComment(sl.text);
    if (clean.includes('\\documentclass')) hasDocumentClass = true;
    if (clean.includes('\\begin{document}')) hasBeginDocument = true;
    if (clean.includes('\\end{document}')) hasEndDocument = true;

    // Brace balance check per line/file? Track cumulative balance across file
    const beginRegex = /\\begin\{([a-zA-Z0-9*]+)\}/g;
    let bm: RegExpExecArray | null;
    while ((bm = beginRegex.exec(clean)) !== null) {
      envStack.push({ env: bm[1], file: sl.file, line: sl.line });
    }
    const endRegex = /\\end\{([a-zA-Z0-9*]+)\}/g;
    let em: RegExpExecArray | null;
    while ((em = endRegex.exec(clean)) !== null) {
      const expected = em[1];
      const top = envStack.pop();
      if (!top) {
        diagnostics.push({
          id: `err-end-${sl.file}-${sl.line}`,
          file: sl.file,
          line: sl.line,
          severity: 'error',
          message: `\\end{${expected}} without matching \\begin{${expected}}.`,
          excerpt: sl.text.trim(),
        });
        logLines.push(`! LaTeX Error: \\begin{document} ended by \\end{${expected}}.\nl.${sl.line} ${sl.text.trim()}`);
      } else if (top.env !== expected) {
        diagnostics.push({
          id: `err-mismatch-${sl.file}-${sl.line}`,
          file: sl.file,
          line: sl.line,
          severity: 'error',
          message: `\\begin{${top.env}} on ${top.file}:${top.line} closed by \\end{${expected}}.`,
          excerpt: sl.text.trim(),
        });
        logLines.push(`! LaTeX Error: \\begin{${top.env}} on input line ${top.line} ended by \\end{${expected}}.\nl.${sl.line} ${sl.text.trim()}`);
      }
    }
  }

  // Global brace balance check
  let braceDepth = 0;
  let lastOpenBrace: SourceLine | null = null;
  for (const sl of expandedLines) {
    const clean = stripComment(sl.text);
    for (let i = 0; i < clean.length; i++) {
      if (clean[i] === '\\') {
        i++; // skip escaped char
        continue;
      }
      if (clean[i] === '{') {
        if (braceDepth === 0) lastOpenBrace = sl;
        braceDepth++;
      } else if (clean[i] === '}') {
        braceDepth--;
        if (braceDepth < 0) {
          diagnostics.push({
            id: `err-brace-extra-${sl.file}-${sl.line}`,
            file: sl.file,
            line: sl.line,
            severity: 'error',
            message: 'Too many closing braces `}`.',
            excerpt: sl.text.trim(),
          });
          logLines.push(`! Extra }, or forgotten $.\nl.${sl.line} ${sl.text.trim()}`);
          braceDepth = 0;
        }
      }
    }
  }
  if (braceDepth > 0 && lastOpenBrace) {
    diagnostics.push({
      id: `err-brace-unclosed-${lastOpenBrace.file}-${lastOpenBrace.line}`,
      file: lastOpenBrace.file,
      line: lastOpenBrace.line,
      severity: 'error',
      message: `Unclosed opening brace \`{\` (${braceDepth} unclosed).`,
      excerpt: lastOpenBrace.text.trim(),
    });
    logLines.push(`! File ended while scanning use of argument.\n<*> ${lastOpenBrace.file}:${lastOpenBrace.line}`);
  }

  for (const unclosed of envStack) {
    diagnostics.push({
      id: `err-unclosed-env-${unclosed.file}-${unclosed.line}`,
      file: unclosed.file,
      line: unclosed.line,
      severity: 'error',
      message: `Environment \\begin{${unclosed.env}} was never closed.`,
      excerpt: `\\begin{${unclosed.env}}`,
    });
    logLines.push(`! LaTeX Error: \\begin{${unclosed.env}} on input line ${unclosed.line} never closed.`);
  }

  if (!hasDocumentClass) {
    diagnostics.push({
      id: 'err-documentclass',
      file: rootFile,
      line: 1,
      severity: 'error',
      message: 'Missing \\documentclass declaration.',
    });
    logLines.push('! LaTeX Error: Missing \\documentclass.');
  }
  if (!hasBeginDocument) {
    diagnostics.push({
      id: 'err-begindoc',
      file: rootFile,
      line: 1,
      severity: 'error',
      message: 'Missing \\begin{document}.',
    });
    logLines.push('! LaTeX Error: Missing \\begin{document}.');
  }
  if (!hasEndDocument && hasBeginDocument) {
    diagnostics.push({
      id: 'err-enddoc',
      file: rootFile,
      line: expandedLines.length,
      severity: 'error',
      message: 'Missing \\end{document}.',
    });
    logLines.push('! Emergency stop: missing \\end{document}.');
  }

  if (diagnostics.some((d) => d.severity === 'error')) {
    logLines.push('!  ==> Fatal error occurred, no output PDF file produced!');
    return {
      success: false,
      diagnostics,
      rawLog: logLines.join('\n'),
      pageCount: 0,
      syncTexRecords: [],
    };
  }

  // Extract metadata & split preamble/body
  const fullJoined = expandedLines.map((l) => stripComment(l.text)).join('\n');
  const title = extractBraceArg(fullJoined, 'title') ?? 'Untitled Manuscript';
  const author = extractBraceArg(fullJoined, 'author') ?? '';
  const dateText = extractBraceArg(fullJoined, 'date') ?? '';

  const bibEntries = parseBibFiles(files);
  const citeOrder: string[] = [];
  const citeMap = new Map<string, number>();
  const labelMap = new Map<string, string>();

  // Pre-pass: collect labels & citation order
  let secCounter = 0;
  let subCounter = 0;
  let eqCounter = 0;
  let tabCounter = 0;
  let figCounter = 0;
  let thmCounter = 0;
  let activeContext = '1';

  for (const sl of expandedLines) {
    const clean = stripComment(sl.text);
    if (/\\section\*?\{/.test(clean)) {
      secCounter++;
      subCounter = 0;
      activeContext = String(secCounter);
    } else if (/\\subsection\*?\{/.test(clean)) {
      subCounter++;
      activeContext = `${secCounter}.${subCounter}`;
    } else if (clean.includes('\\begin{equation}') || clean.includes('\\begin{align}')) {
      eqCounter++;
      activeContext = String(eqCounter);
    } else if (clean.includes('\\begin{table}')) {
      tabCounter++;
      activeContext = String(tabCounter);
    } else if (clean.includes('\\begin{figure}')) {
      figCounter++;
      activeContext = String(figCounter);
    } else if (clean.includes('\\begin{theorem}') || clean.includes('\\begin{lemma}')) {
      thmCounter++;
      activeContext = String(thmCounter);
    }

    const labelRe = /\\label\{([^}]+)\}/g;
    let lm: RegExpExecArray | null;
    while ((lm = labelRe.exec(clean)) !== null) {
      labelMap.set(lm[1].trim(), activeContext);
    }

    const citeRe = /\\cite[pt]?\{([^}]+)\}/g;
    let cm: RegExpExecArray | null;
    while ((cm = citeRe.exec(clean)) !== null) {
      for (const k of cm[1].split(',')) {
        const key = k.trim();
        if (key && !citeMap.has(key)) {
          citeMap.set(key, citeOrder.length + 1);
          citeOrder.push(key);
        }
      }
    }
  }

  // Build PDF via pdf-lib
  const pdfDoc = await PDFDocument.create();
  const timesRoman = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const timesItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const courier = await pdfDoc.embedFont(StandardFonts.Courier);

  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN_X = 62;
  const MARGIN_TOP = 64;
  const MARGIN_BOTTOM = 60;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  let pageIndex = 0;
  let currentPage: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN_TOP; // pdf-lib origin is bottom-left
  const syncTexRecords: SyncTexRecord[] = [];
  const missingCites = new Set<string>();
  const missingRefs = new Set<string>();

  const drawPageNumber = (page: PDFPage, num: number) => {
    const label = String(num);
    const w = timesRoman.widthOfTextAtSize(label, 10);
    page.drawText(label, {
      x: (PAGE_W - w) / 2,
      y: 30,
      size: 10,
      font: timesRoman,
      color: rgb(0.25, 0.25, 0.25),
    });
  };
  drawPageNumber(currentPage, 1);

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < MARGIN_BOTTOM) {
      currentPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pageIndex++;
      drawPageNumber(currentPage, pageIndex + 1);
      cursorY = PAGE_H - MARGIN_TOP;
    }
  };

  const recordSync = (file: string, line: number, x: number, yPdfBottom: number, width: number, height: number) => {
    syncTexRecords.push({
      file,
      line,
      page: pageIndex + 1,
      x,
      y: PAGE_H - (yPdfBottom + height), // top-left Y in PDF points
      width: Math.max(width, 40),
      height: Math.max(height, 12),
    });
  };

  const wrapLines = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines: string[] = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return lines;
  };

  const drawWrappedParagraph = (
    text: string,
    file: string,
    line: number,
    opts?: { font?: PDFFont; size?: number; indent?: number; rightPad?: number; lineHeight?: number; color?: [number, number, number] }
  ) => {
    const font = opts?.font ?? timesRoman;
    const size = opts?.size ?? 10.5;
    const indent = opts?.indent ?? 0;
    const rightPad = opts?.rightPad ?? 0;
    const lineHeight = opts?.lineHeight ?? size * 1.42;
    const color = opts?.color ?? [0.08, 0.08, 0.09];
    const maxW = CONTENT_W - indent - rightPad;
    const wrapped = wrapLines(text, font, size, maxW);
    for (const wline of wrapped) {
      ensureSpace(lineHeight + 2);
      const yDraw = cursorY - size;
      currentPage.drawText(wline, {
        x: MARGIN_X + indent,
        y: yDraw,
        size,
        font,
        color: rgb(color[0], color[1], color[2]),
      });
      recordSync(file, line, MARGIN_X + indent, yDraw, font.widthOfTextAtSize(wline, size), lineHeight);
      cursorY -= lineHeight;
    }
  };

  // Render body lines
  let inDoc = false;
  let inAbstract = false;
  let inEquation = false;
  let inTabular = false;
  let inList: 'itemize' | 'enumerate' | null = null;
  let enumCount = 0;
  let curSec = 0;
  let curSub = 0;
  let curEq = 0;
  let curTab = 0;
  let curFig = 0;
  let curThm = 0;
  let paragraphBuf: Array<{ text: string; file: string; line: number }> = [];
  let eqBuf: Array<{ text: string; file: string; line: number }> = [];
  let tableRows: Array<{ cells: string[]; rule?: 'top' | 'mid' | 'bottom'; file: string; line: number }> = [];

  const flushParagraph = () => {
    if (paragraphBuf.length === 0) return;
    const combined = paragraphBuf.map((p) => p.text).join(' ');
    const anchor = paragraphBuf[0];
    paragraphBuf = [];
    const rendered = renderInlineLatex(combined, citeMap, labelMap, missingCites, missingRefs);
    if (!rendered) return;
    drawWrappedParagraph(rendered, anchor.file, anchor.line, {
      indent: inAbstract ? 22 : 0,
      rightPad: inAbstract ? 22 : 0,
      size: inAbstract ? 9.8 : 10.5,
    });
    cursorY -= 6;
  };

  const renderTable = () => {
    if (tableRows.length === 0) return;
    const dataRows = tableRows.filter((r) => !r.rule);
    const colCount = Math.max(1, ...dataRows.map((r) => r.cells.length));
    const colW = CONTENT_W / colCount;
    const rowH = 18;
    ensureSpace(tableRows.length * rowH + 16);

    for (const row of tableRows) {
      if (row.rule) {
        currentPage.drawLine({
          start: { x: MARGIN_X, y: cursorY - 4 },
          end: { x: MARGIN_X + CONTENT_W, y: cursorY - 4 },
          thickness: row.rule === 'mid' ? 0.6 : 1.1,
          color: rgb(0.15, 0.15, 0.18),
        });
        cursorY -= 8;
        continue;
      }
      ensureSpace(rowH);
      const yText = cursorY - 12;
      for (let c = 0; c < row.cells.length; c++) {
        const cellText = renderInlineLatex(row.cells[c], citeMap, labelMap, missingCites, missingRefs);
        const font = row === dataRows[0] ? timesBold : timesRoman;
        const xPos = MARGIN_X + c * colW + (c === 0 ? 4 : colW * 0.18);
        currentPage.drawText(cellText.slice(0, 36), {
          x: xPos,
          y: yText,
          size: 9.5,
          font,
          color: rgb(0.1, 0.1, 0.12),
        });
      }
      recordSync(row.file, row.line, MARGIN_X, yText, CONTENT_W, rowH);
      cursorY -= rowH;
    }
    cursorY -= 8;
    tableRows = [];
  };

  for (const sl of expandedLines) {
    const raw = stripComment(sl.text).trim();
    if (raw === '\\begin{document}') {
      inDoc = true;
      continue;
    }
    if (raw === '\\end{document}') {
      flushParagraph();
      inDoc = false;
      break;
    }
    if (!inDoc) continue;

    if (raw === '') {
      flushParagraph();
      continue;
    }

    if (raw === '\\maketitle') {
      flushParagraph();
      const titleClean = renderInlineLatex(title, citeMap, labelMap, missingCites, missingRefs);
      const titleLines = wrapLines(titleClean, timesBold, 16, CONTENT_W - 20);
      for (const tl of titleLines) {
        ensureSpace(22);
        const tw = timesBold.widthOfTextAtSize(tl, 16);
        const yDraw = cursorY - 16;
        currentPage.drawText(tl, {
          x: (PAGE_W - tw) / 2,
          y: yDraw,
          size: 16,
          font: timesBold,
          color: rgb(0.05, 0.05, 0.07),
        });
        recordSync(sl.file, sl.line, (PAGE_W - tw) / 2, yDraw, tw, 20);
        cursorY -= 21;
      }
      if (author) {
        cursorY -= 4;
        const authClean = renderInlineLatex(author, citeMap, labelMap, missingCites, missingRefs);
        const aw = timesRoman.widthOfTextAtSize(authClean, 11);
        currentPage.drawText(authClean, {
          x: Math.max(MARGIN_X, (PAGE_W - aw) / 2),
          y: cursorY - 11,
          size: 11,
          font: timesRoman,
          color: rgb(0.18, 0.18, 0.2),
        });
        cursorY -= 16;
      }
      if (dateText) {
        const dClean = renderInlineLatex(dateText, citeMap, labelMap, missingCites, missingRefs);
        const dw = timesItalic.widthOfTextAtSize(dClean, 10);
        currentPage.drawText(dClean, {
          x: Math.max(MARGIN_X, (PAGE_W - dw) / 2),
          y: cursorY - 10,
          size: 10,
          font: timesItalic,
          color: rgb(0.32, 0.32, 0.35),
        });
        cursorY -= 16;
      }
      currentPage.drawLine({
        start: { x: MARGIN_X, y: cursorY },
        end: { x: MARGIN_X + CONTENT_W, y: cursorY },
        thickness: 0.6,
        color: rgb(0.75, 0.75, 0.78),
      });
      cursorY -= 16;
      continue;
    }

    if (raw === '\\begin{abstract}') {
      flushParagraph();
      inAbstract = true;
      ensureSpace(22);
      const abLabel = 'Abstract';
      const abw = timesBold.widthOfTextAtSize(abLabel, 10.5);
      currentPage.drawText(abLabel, {
        x: (PAGE_W - abw) / 2,
        y: cursorY - 11,
        size: 10.5,
        font: timesBold,
        color: rgb(0.08, 0.08, 0.1),
      });
      cursorY -= 18;
      continue;
    }
    if (raw === '\\end{abstract}') {
      flushParagraph();
      inAbstract = false;
      cursorY -= 6;
      continue;
    }

    const secMatch = /^\\(sub)?section\*?\{(.+)\}$/.exec(raw);
    if (secMatch) {
      flushParagraph();
      const isSub = Boolean(secMatch[1]);
      const headingRaw = secMatch[2];
      let prefix = '';
      if (!raw.includes('*')) {
        if (isSub) {
          curSub++;
          prefix = `${curSec}.${curSub}  `;
        } else {
          curSec++;
          curSub = 0;
          prefix = `${curSec}  `;
        }
      }
      const text = prefix + renderInlineLatex(headingRaw, citeMap, labelMap, missingCites, missingRefs);
      const fontSize = isSub ? 11.5 : 13;
      cursorY -= isSub ? 6 : 10;
      ensureSpace(24);
      const yDraw = cursorY - fontSize;
      currentPage.drawText(text, {
        x: MARGIN_X,
        y: yDraw,
        size: fontSize,
        font: timesBold,
        color: rgb(0.05, 0.05, 0.07),
      });
      recordSync(sl.file, sl.line, MARGIN_X, yDraw, timesBold.widthOfTextAtSize(text, fontSize), fontSize + 6);
      cursorY -= fontSize + 8;
      continue;
    }

    if (raw === '\\begin{equation}' || raw === '\\begin{align}' || raw === '\\[') {
      flushParagraph();
      inEquation = true;
      eqBuf = [];
      continue;
    }
    if (raw === '\\end{equation}' || raw === '\\end{align}' || raw === '\\]') {
      inEquation = false;
      curEq++;
      const expr = renderInlineLatex(eqBuf.map((e) => e.text).join(' '), citeMap, labelMap, missingCites, missingRefs);
      const anchor = eqBuf[0] ?? sl;
      eqBuf = [];
      if (expr) {
        ensureSpace(28);
        cursorY -= 4;
        const eqW = courier.widthOfTextAtSize(expr, 9.8);
        const xEq = Math.max(MARGIN_X + 12, (PAGE_W - eqW) / 2);
        const yDraw = cursorY - 11;
        currentPage.drawText(expr, {
          x: xEq,
          y: yDraw,
          size: 9.8,
          font: courier,
          color: rgb(0.1, 0.1, 0.14),
        });
        const numLabel = `(${curEq})`;
        currentPage.drawText(numLabel, {
          x: MARGIN_X + CONTENT_W - courier.widthOfTextAtSize(numLabel, 9.8),
          y: yDraw,
          size: 9.8,
          font: timesRoman,
          color: rgb(0.2, 0.2, 0.24),
        });
        recordSync(anchor.file, anchor.line, xEq, yDraw, eqW, 16);
        cursorY -= 20;
      }
      continue;
    }
    if (inEquation) {
      eqBuf.push({ text: raw, file: sl.file, line: sl.line });
      continue;
    }

    if (raw === '\\begin{itemize}') {
      flushParagraph();
      inList = 'itemize';
      continue;
    }
    if (raw === '\\begin{enumerate}') {
      flushParagraph();
      inList = 'enumerate';
      enumCount = 0;
      continue;
    }
    if (raw === '\\end{itemize}' || raw === '\\end{enumerate}') {
      flushParagraph();
      inList = null;
      cursorY -= 4;
      continue;
    }
    if (raw.startsWith('\\item')) {
      flushParagraph();
      const itemBody = raw.replace(/^\\item\s*/, '');
      const marker = inList === 'enumerate' ? `${++enumCount}.` : '-';
      const rendered = renderInlineLatex(itemBody, citeMap, labelMap, missingCites, missingRefs);
      ensureSpace(16);
      currentPage.drawText(marker, {
        x: MARGIN_X + 10,
        y: cursorY - 10.5,
        size: 10.5,
        font: timesBold,
        color: rgb(0.1, 0.1, 0.12),
      });
      drawWrappedParagraph(rendered, sl.file, sl.line, { indent: 24, size: 10.5 });
      cursorY -= 2;
      continue;
    }

    if (raw === '\\begin{theorem}' || raw === '\\begin{lemma}' || raw === '\\begin{definition}') {
      flushParagraph();
      curThm++;
      const kind = raw.includes('lemma') ? 'Lemma' : raw.includes('definition') ? 'Definition' : 'Theorem';
      ensureSpace(18);
      currentPage.drawText(`${kind} ${curThm}.`, {
        x: MARGIN_X,
        y: cursorY - 10.5,
        size: 10.5,
        font: timesBold,
        color: rgb(0.06, 0.06, 0.08),
      });
      cursorY -= 15;
      continue;
    }
    if (raw === '\\begin{proof}') {
      flushParagraph();
      ensureSpace(18);
      currentPage.drawText('Proof.', {
        x: MARGIN_X,
        y: cursorY - 10.5,
        size: 10.5,
        font: timesItalic,
        color: rgb(0.12, 0.12, 0.14),
      });
      cursorY -= 15;
      continue;
    }
    if (raw === '\\end{theorem}' || raw === '\\end{lemma}' || raw === '\\end{definition}') {
      flushParagraph();
      cursorY -= 4;
      continue;
    }
    if (raw === '\\end{proof}') {
      flushParagraph();
      currentPage.drawText('[QED]', {
        x: MARGIN_X + CONTENT_W - 32,
        y: cursorY + 4,
        size: 8.5,
        font: courier,
        color: rgb(0.35, 0.35, 0.38),
      });
      cursorY -= 8;
      continue;
    }

    // Table environments
    if (raw.startsWith('\\begin{table}')) {
      flushParagraph();
      curTab++;
      continue;
    }
    if (raw.startsWith('\\begin{tabular}')) {
      inTabular = true;
      tableRows = [];
      continue;
    }
    if (raw === '\\end{tabular}') {
      inTabular = false;
      renderTable();
      continue;
    }
    if (raw === '\\end{table}') {
      cursorY -= 6;
      continue;
    }
    if (inTabular) {
      if (raw === '\\toprule') {
        tableRows.push({ cells: [], rule: 'top', file: sl.file, line: sl.line });
      } else if (raw === '\\midrule') {
        tableRows.push({ cells: [], rule: 'mid', file: sl.file, line: sl.line });
      } else if (raw === '\\bottomrule') {
        tableRows.push({ cells: [], rule: 'bottom', file: sl.file, line: sl.line });
      } else if (raw !== '\\hline') {
        const cleanedRow = raw.replace(/\\\\$/, '').trim();
        const cells = cleanedRow.split('&').map((c) => c.trim());
        tableRows.push({ cells, file: sl.file, line: sl.line });
      }
      continue;
    }

    // Figure / includegraphics
    if (raw.startsWith('\\begin{figure}')) {
      flushParagraph();
      curFig++;
      continue;
    }
    const imgMatch = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/.exec(raw);
    if (imgMatch) {
      flushParagraph();
      const imgPath = imgMatch[1].trim();
      const asset = fileMap.get(imgPath) ?? fileMap.get(`${imgPath}.png`) ?? fileMap.get(`${imgPath}.jpg`);
      if (asset && asset.kind === 'binary') {
        try {
          const bytes = Buffer.from(asset.content, 'base64');
          const lower = asset.path.toLowerCase();
          const embedded = lower.endsWith('.png')
            ? await pdfDoc.embedPng(bytes)
            : await pdfDoc.embedJpg(bytes);
          const dims = embedded.scaleToFit(CONTENT_W * 0.8, 220);
          ensureSpace(dims.height + 16);
          const xImg = (PAGE_W - dims.width) / 2;
          const yImg = cursorY - dims.height;
          currentPage.drawImage(embedded, { x: xImg, y: yImg, width: dims.width, height: dims.height });
          recordSync(sl.file, sl.line, xImg, yImg, dims.width, dims.height);
          cursorY -= dims.height + 10;
        } catch {
          diagnostics.push({
            id: `warn-img-${sl.file}-${sl.line}`,
            file: sl.file,
            line: sl.line,
            severity: 'warning',
            message: `Could not embed image "${imgPath}".`,
          });
        }
      } else {
        diagnostics.push({
          id: `warn-missing-img-${sl.file}-${sl.line}`,
          file: sl.file,
          line: sl.line,
          severity: 'warning',
          message: `Image file "${imgPath}" not found in workspace.`,
        });
      }
      continue;
    }
    if (raw === '\\end{figure}') {
      cursorY -= 6;
      continue;
    }

    const capMatch = /^\\caption\{(.+)\}$/.exec(raw);
    if (capMatch) {
      flushParagraph();
      const prefix = inTabular || tableRows.length > 0 || curTab > curFig ? `Table ${curTab}: ` : `Figure ${curFig}: `;
      const capText = prefix + renderInlineLatex(capMatch[1], citeMap, labelMap, missingCites, missingRefs);
      drawWrappedParagraph(capText, sl.file, sl.line, { font: timesItalic, size: 9.5, indent: 16, rightPad: 16 });
      cursorY -= 4;
      continue;
    }

    const bibMatch = /^\\bibliography\{([^}]+)\}$/.exec(raw);
    if (bibMatch) {
      flushParagraph();
      if (citeOrder.length > 0) {
        cursorY -= 10;
        ensureSpace(28);
        currentPage.drawText('References', {
          x: MARGIN_X,
          y: cursorY - 13,
          size: 13,
          font: timesBold,
          color: rgb(0.05, 0.05, 0.07),
        });
        recordSync(sl.file, sl.line, MARGIN_X, cursorY - 13, 80, 16);
        cursorY -= 22;

        for (let idx = 0; idx < citeOrder.length; idx++) {
          const key = citeOrder[idx];
          const num = idx + 1;
          const entry = bibEntries.get(key);
          if (!entry) {
            drawWrappedParagraph(`[${num}] Missing bibliography entry: ${key}`, sl.file, sl.line, {
              size: 9.5,
              color: [0.65, 0.15, 0.15],
            });
            continue;
          }
          const lineText = `[${num}] ${toWinAnsiSafe(entry.author)}. "${toWinAnsiSafe(entry.title)}." ${
            entry.venue ? toWinAnsiSafe(entry.venue) + ', ' : ''
          }${entry.year}.`;
          drawWrappedParagraph(lineText, sl.file, sl.line, { size: 9.5 });
          cursorY -= 3;
        }
      }
      continue;
    }

    if (
      raw.startsWith('\\bibliographystyle') ||
      raw.startsWith('\\label{') ||
      raw === '\\centering' ||
      raw === '\\newpage'
    ) {
      if (raw === '\\newpage') {
        flushParagraph();
        currentPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
        pageIndex++;
        drawPageNumber(currentPage, pageIndex + 1);
        cursorY = PAGE_H - MARGIN_TOP;
      }
      continue;
    }

    // Macro definitions produce no output; skip the whole line instead of
    // typesetting "\newcommand*{\wildcard}[2][6cm]{...}" as prose.
    if (/^\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|def|let|newenvironment|renewenvironment)\b/.test(raw)) {
      continue;
    }

    // Unhandled environments (titlepage, center, Declaration, ...): the
    // begin/end line itself shows nothing; its content lines render below.
    if (/^\\(begin|end)\{[a-zA-Z0-9*]+\}$/.test(raw)) {
      continue;
    }

    // Lines made only of spacing/formatting commands (\vspace*{3cm},
    // \thispagestyle{empty}, {\fontsize{16pt}{22pt}\selectfont ...}, ...)
    // render their remaining text, or nothing if nothing remains.
    const stripped = stripLeadingNoOutputCommands(raw);
    if (stripped !== raw) {
      if (!stripped) continue;
      paragraphBuf.push({ text: stripped, file: sl.file, line: sl.line });
      continue;
    }

    // Normal paragraph line
    paragraphBuf.push({ text: raw, file: sl.file, line: sl.line });
  }

  flushParagraph();

  for (const mc of missingCites) {
    diagnostics.push({
      id: `warn-cite-${mc}`,
      file: rootFile,
      line: 1,
      severity: 'warning',
      message: `Citation '${mc}' undefined in bibliography.`,
    });
    logLines.push(`LaTeX Warning: Citation \`${mc}' on page 1 undefined.`);
  }
  for (const mr of missingRefs) {
    diagnostics.push({
      id: `warn-ref-${mr}`,
      file: rootFile,
      line: 1,
      severity: 'warning',
      message: `Reference '${mr}' undefined.`,
    });
    logLines.push(`LaTeX Warning: Reference \`${mr}' on page 1 undefined.`);
  }

  const pdfBytes = await pdfDoc.save();
  const pdfBase64 = Buffer.from(pdfBytes).toString('base64');
  const pageCount = pdfDoc.getPageCount();
  logLines.push(`Output written on ${rootFile.replace(/\.tex$/, '.pdf')} (${pageCount} page${pageCount === 1 ? '' : 's'}, ${pdfBytes.byteLength} bytes).`);
  logLines.push('SyncTeX written on main.synctex.gz.');

  return {
    success: true,
    pdfBase64,
    diagnostics,
    rawLog: logLines.join('\n'),
    pageCount,
    syncTexRecords,
  };
}
