import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CompileFilePayload, CompileResponse, Diagnostic, TexEngine } from '../../src/shared/types.ts';
import { saveSyncTexJob } from './synctexStore.ts';
import { compileWithBuiltinLatex } from './tsTexCompiler.ts';

const execFileAsync = promisify(execFile);

function sanitizeRelativePath(rawPath: string): string {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\') || rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    throw new Error(`Unsafe file path rejected: ${rawPath}`);
  }
  const parts = rawPath.split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) {
    throw new Error(`Path traversal rejected: ${rawPath}`);
  }
  return parts.join('/');
}

function parseLatexLog(rawLog: string, fallbackFile: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const lines = rawLog.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('! ')) {
      const nextLine = lines[i + 1] ?? '';
      const lm = /^l\.(\d+)\s*(.*)$/.exec(nextLine);
      diagnostics.push({
        id: `log-err-${i}`,
        file: fallbackFile,
        line: lm ? Number(lm[1]) : 1,
        severity: 'error',
        message: line.slice(2).trim(),
        excerpt: lm ? lm[2].trim() : undefined,
      });
    } else if (line.startsWith('LaTeX Warning:')) {
      const lm = /input line (\d+)/.exec(line);
      diagnostics.push({
        id: `log-warn-${i}`,
        file: fallbackFile,
        line: lm ? Number(lm[1]) : 1,
        severity: 'warning',
        message: line.replace('LaTeX Warning:', '').trim(),
      });
    }
  }
  return diagnostics;
}

async function isDockerTexAvailable(): Promise<boolean> {
  if (process.env.PAPERBUILD_TEX_DOCKER !== 'true') return false;
  try {
    await execFileAsync('docker', ['info'], { timeout: 2500 });
    return true;
  } catch {
    return false;
  }
}

export async function runCompilePipeline(
  files: CompileFilePayload[],
  rootFile: string,
  engine: TexEngine
): Promise<CompileResponse> {
  const startedAt = Date.now();
  const jobId = randomUUID();

  // Validate all file paths upfront
  const cleanFiles: CompileFilePayload[] = files.map((f) => ({
    ...f,
    path: sanitizeRelativePath(f.path),
  }));
  const cleanRoot = sanitizeRelativePath(rootFile);

  if (await isDockerTexAvailable()) {
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperbuild-tex-'));
    try {
      for (const f of cleanFiles) {
        const resolved = path.resolve(workDir, f.path);
        if (!resolved.startsWith(workDir + path.sep)) {
          throw new Error(`Path confinement violation: ${f.path}`);
        }
        await fs.mkdir(path.dirname(resolved), { recursive: true });
        if (f.kind === 'binary') {
          await fs.writeFile(resolved, Buffer.from(f.content, 'base64'));
        } else {
          await fs.writeFile(resolved, f.content, 'utf8');
        }
      }

      const engineFlag = engine === 'xelatex' ? '-xelatex' : engine === 'lualatex' ? '-lualatex' : '-pdf';
      const { stdout, stderr } = await execFileAsync(
        'docker',
        [
          'run',
          '--rm',
          '--network',
          'none',
          '--read-only',
          '--tmpfs',
          '/tmp:rw,noexec,nosuid,size=128m',
          '--cap-drop=ALL',
          '--pids-limit=64',
          '--memory=512m',
          '--cpus=1',
          '-v',
          `${workDir}:/workspace`,
          'paperbuild-tex:latest',
          engineFlag,
          '-synctex=1',
          '-no-shell-escape',
          '-interaction=nonstopmode',
          '-halt-on-error',
          cleanRoot,
        ],
        { timeout: 45000, maxBuffer: 8 * 1024 * 1024 }
      );

      const pdfPath = path.resolve(workDir, cleanRoot.replace(/\.tex$/, '.pdf'));
      const logPath = path.resolve(workDir, cleanRoot.replace(/\.tex$/, '.log'));
      const rawLog = await fs.readFile(logPath, 'utf8').catch(() => `${stdout}\n${stderr}`);
      const pdfBytes = await fs.readFile(pdfPath).catch(() => null);
      const diagnostics = parseLatexLog(rawLog, cleanRoot);
      return {
        jobId,
        success: Boolean(pdfBytes) && !diagnostics.some((d) => d.severity === 'error'),
        engine,
        compilerBackend: 'docker-texlive',
        pdfBase64: pdfBytes ? pdfBytes.toString('base64') : undefined,
        diagnostics,
        rawLog,
        durationMs: Date.now() - startedAt,
        pageCount: 1,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Docker TeX execution error';
      // Fall back if Docker worker image isn't built locally
      if (!message.includes('Unable to find image')) {
        return {
          jobId,
          success: false,
          engine,
          compilerBackend: 'docker-texlive',
          diagnostics: [{ id: 'docker-err', file: cleanRoot, line: 1, severity: 'error', message }],
          rawLog: message,
          durationMs: Date.now() - startedAt,
          pageCount: 0,
        };
      }
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // Built-in pure-TypeScript LaTeX-to-PDF compiler
  const built = await compileWithBuiltinLatex(cleanFiles, cleanRoot, engine);
  if (built.syncTexRecords.length > 0) {
    saveSyncTexJob(jobId, built.syncTexRecords);
  }

  return {
    jobId,
    success: built.success,
    engine,
    compilerBackend: 'builtin-latex',
    pdfBase64: built.pdfBase64,
    diagnostics: built.diagnostics,
    rawLog: built.rawLog,
    durationMs: Date.now() - startedAt,
    pageCount: built.pageCount,
  };
}
