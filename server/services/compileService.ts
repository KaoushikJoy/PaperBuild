import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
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

async function writeCompileFiles(workDir: string, cleanFiles: CompileFilePayload[]): Promise<void> {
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
}

const hostTexCache = new Map<string, Promise<boolean>>();

function isExecutableAvailable(exe: string): Promise<boolean> {
  let cached = hostTexCache.get(exe);
  if (!cached) {
    cached = (async () => {
      try {
        await execFileAsync(exe, ['--version'], { timeout: 3000 });
        return true;
      } catch {
        return false;
      }
    })();
    hostTexCache.set(exe, cached);
  }
  return cached;
}

/**
 * Single-flight compile lock (concurrency = 1). On the memory-capped
 * Railway worker (512 MB) two simultaneous pdflatex/biber processes would
 * OOM the container, so compilations run strictly one at a time; later
 * requests queue behind the current one.
 */
let compileChain: Promise<unknown> = Promise.resolve();
function withCompileLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = compileChain.then(fn, fn);
  compileChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export interface CompilePipelineOptions {
  /** Set when this process received the request via remote forwarding, to prevent loops. */
  skipRemote?: boolean;
}

/**
 * Forward the compile to a dedicated remote worker (Railway) when
 * PAPERBUILD_REMOTE_COMPILE_URL is configured (e.g. on Vercel). Returns
 * null only when no remote URL is configured. When configured but
 * unreachable/failing, returns a clear failure response instead of
 * silently degrading to the built-in pseudo-renderer.
 */
async function runRemoteCompile(
  files: CompileFilePayload[],
  rootFile: string,
  engine: TexEngine,
  jobId: string,
  startedAt: number
): Promise<CompileResponse | null> {
  const base = process.env.PAPERBUILD_REMOTE_COMPILE_URL?.trim().replace(/\/$/, '');
  if (!base) return null;
  const secret = process.env.PAPERBUILD_COMPILE_SECRET?.trim();

  const failure = (message: string): CompileResponse => ({
    jobId,
    success: false,
    engine,
    compilerBackend: 'local-texlive',
    diagnostics: [
      {
        id: 'remote-compile-err',
        file: rootFile,
        line: 1,
        severity: 'error',
        message: `Remote LaTeX compiler failed (${base}): ${message}. Check PAPERBUILD_REMOTE_COMPILE_URL and PAPERBUILD_COMPILE_SECRET on the server.`,
      },
    ],
    rawLog: message,
    durationMs: Date.now() - startedAt,
    pageCount: 0,
  });

  try {
    const res = await fetch(`${base}/api/compile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
        'x-paperbuild-remote-compile': '1',
      },
      body: JSON.stringify({ projectId: jobId, rootFile, engine, files }),
      signal: AbortSignal.timeout(120_000),
    });
    const data = (await res.json().catch(() => null)) as CompileResponse | null;
    if (!res.ok || !data || typeof data.success !== 'boolean') {
      return failure(`Remote compiler responded with HTTP ${res.status} and no valid compile result.`);
    }
    return { ...data, jobId: data.jobId ?? jobId, durationMs: Date.now() - startedAt };
  } catch (err) {
    return failure(err instanceof Error ? err.message : 'Network error contacting the remote compiler.');
  }
}

/**
 * Compile with a TeX installation on the host itself (pdflatex/xelatex/
 * lualatex) using sequential layered passes: engine pass, bibliography
 * pass (bibtex/biber when the aux/bcf calls for it), then up to two more
 * engine passes stopping early once .aux/.toc stop changing. Returns null
 * when no host TeX binary is available so the caller can fall back.
 */
async function runHostTexCompile(
  cleanFiles: CompileFilePayload[],
  cleanRoot: string,
  engine: TexEngine,
  jobId: string,
  startedAt: number
): Promise<CompileResponse | null> {
  const engineExe = engine; // 'pdflatex' | 'xelatex' | 'lualatex'
  if (!(await isExecutableAvailable(engineExe))) return null;

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'paperbuild-tex-'));
  try {
    await writeCompileFiles(workDir, cleanFiles);
    const runOpts = { cwd: workDir, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 };
    const engineArgs = ['-interaction=nonstopmode', '-halt-on-error', '-synctex=1', cleanRoot];
    const baseJob = cleanRoot.replace(/\.tex$/, '');
    const auxPath = path.resolve(workDir, `${baseJob}.aux`);
    const tocPath = path.resolve(workDir, `${baseJob}.toc`);
    const bcfPath = path.resolve(workDir, `${baseJob}.bcf`);

    const runEnginePass = async (): Promise<boolean> => {
      try {
        await execFileAsync(engineExe, engineArgs, runOpts);
        return true;
      } catch {
        return false;
      }
    };
    const runToolPass = async (exe: string, args: string[]): Promise<boolean> => {
      if (!(await isExecutableAvailable(exe))) return false;
      try {
        await execFileAsync(exe, args, runOpts);
        return true;
      } catch {
        return false; // Bibliography failures are non-fatal; later passes still run.
      }
    };
    const hashFile = async (p: string): Promise<string> => {
      try {
        return createHash('sha256').update(await fs.readFile(p)).digest('hex');
      } catch {
        return 'missing';
      }
    };

    // Pass 1: generates .aux/.toc (and .bcf for biblatex).
    let ok = await runEnginePass();

    // Bibliography pass, only when the aux/bcf from pass 1 asks for it.
    if (ok) {
      const auxText = await fs.readFile(auxPath, 'utf8').catch(() => '');
      const hasBcf = await fs
        .stat(bcfPath)
        .then(() => true)
        .catch(() => false);
      if (hasBcf) {
        await runToolPass('biber', [baseJob]);
      } else if (/\\citation|\\bibdata/.test(auxText)) {
        await runToolPass('bibtex', [baseJob]);
      }
    }

    // Passes 2–3: stop early once .aux/.toc stop changing (converged).
    for (let pass = 0; pass < 2 && ok; pass++) {
      const before = `${await hashFile(auxPath)}|${await hashFile(tocPath)}`;
      ok = await runEnginePass();
      if (!ok) break;
      const after = `${await hashFile(auxPath)}|${await hashFile(tocPath)}`;
      if (before === after) break;
    }

    const pdfPath = path.resolve(workDir, cleanRoot.replace(/\.tex$/, '.pdf'));
    const logPath = path.resolve(workDir, cleanRoot.replace(/\.tex$/, '.log'));
    const rawLog = await fs.readFile(logPath, 'utf8').catch(() => '');
    const pdfBytes = await fs.readFile(pdfPath).catch(() => null);
    const diagnostics = parseLatexLog(rawLog, cleanRoot);
    if (!ok && diagnostics.length === 0 && rawLog) {
      diagnostics.push({ id: 'host-tex-err', file: cleanRoot, line: 1, severity: 'error', message: 'TeX compilation failed. See the compile log.' });
    }
    const pagesMatch = /\((\d+) pages?/.exec(rawLog);
    return {
      jobId,
      success: Boolean(pdfBytes) && ok && !diagnostics.some((d) => d.severity === 'error'),
      engine,
      compilerBackend: 'local-texlive',
      pdfBase64: pdfBytes ? pdfBytes.toString('base64') : undefined,
      diagnostics,
      rawLog,
      durationMs: Date.now() - startedAt,
      pageCount: pdfBytes ? (pagesMatch ? Number(pagesMatch[1]) : 1) : 0,
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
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
  engine: TexEngine,
  options?: CompilePipelineOptions
): Promise<CompileResponse> {
  const startedAt = Date.now();
  const jobId = randomUUID();

  // Validate all file paths upfront
  const cleanFiles: CompileFilePayload[] = files.map((f) => ({
    ...f,
    path: sanitizeRelativePath(f.path),
  }));
  const cleanRoot = sanitizeRelativePath(rootFile);

  // Split deployment: when a remote compile worker is configured (e.g.
  // Vercel -> Railway), forward there and return its result verbatim.
  // This happens BEFORE taking the local compile lock: the lock only
  // guards local TeX execution (on the Railway worker, which receives
  // forwarded requests with skipRemote and serializes them itself).
  // The Railway instance has no remote URL set, so this cannot loop.
  if (!options?.skipRemote) {
    const remote = await runRemoteCompile(cleanFiles, cleanRoot, engine, jobId, startedAt);
    if (remote) return remote;
  }

  // One local compile at a time: on the 512 MB Railway worker, parallel
  // pdflatex/biber processes would OOM the container.
  return withCompileLock(() => runCompilePipelineLocked(cleanFiles, cleanRoot, engine, jobId, startedAt));
}

async function runCompilePipelineLocked(
  cleanFiles: CompileFilePayload[],
  cleanRoot: string,
  engine: TexEngine,
  jobId: string,
  startedAt: number
): Promise<CompileResponse> {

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

  // Host TeX Live (pdflatex/xelatex/lualatex) when installed on this machine
  const hostResult = await runHostTexCompile(cleanFiles, cleanRoot, engine, jobId, startedAt);
  if (hostResult) return hostResult;

  // Built-in pure-TypeScript LaTeX-to-PDF compiler (last-resort fallback;
  // only understands a subset of LaTeX)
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
