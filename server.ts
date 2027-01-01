import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { CompileRequestSchema } from './src/shared/types.ts';
import { getAgentProvidersInfo, runAgentWorkflow } from './server/services/agentService.ts';
import { runCompilePipeline } from './server/services/compileService.ts';
import { lookupShareByToken, publishOrUpdateShare } from './server/services/shareService.ts';
import { queryForwardSyncTex, queryInverseSyncTex } from './server/services/synctexStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

// Simple sliding-window rate limiter per IP
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number): express.RequestHandler {
  return (req, res, next) => {
    const key = `${req.path}:${req.ip || 'local'}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
    if (hits.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}

const AgentRequestSchema = z.object({
  prompt: z.string().min(1).max(8000),
  mode: z.enum(['review', 'auto-accept', 'autopilot']).default('review'),
  provider: z.enum(['gemini', 'openai-compatible']).default('gemini'),
  model: z.string().trim().min(1).max(120).optional(),
  rootFile: z.string().min(1).default('main.tex'),
  engine: z.enum(['pdflatex', 'xelatex', 'lualatex']).default('pdflatex'),
  files: z.array(
    z.object({
      path: z.string().min(1),
      kind: z.enum(['text', 'binary']),
      content: z.string(),
    })
  ),
  lastCompile: z
    .object({
      success: z.boolean(),
      rawLog: z.string(),
      diagnostics: z.array(
        z.object({
          id: z.string(),
          file: z.string(),
          line: z.number(),
          column: z.number().optional(),
          severity: z.enum(['error', 'warning', 'info']),
          message: z.string(),
          excerpt: z.string().optional(),
        })
      ),
    })
    .optional(),
  gitStatusSummary: z.string().optional(),
  gitUnifiedDiff: z.string().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .optional(),
});

const ForwardSyncTexSchema = z.object({
  jobId: z.string().min(1),
  file: z.string().min(1),
  line: z.number().int().min(1),
});

const InverseSyncTexSchema = z.object({
  jobId: z.string().min(1),
  page: z.number().int().min(1),
  x: z.number(),
  y: z.number(),
});

const PublishShareSchema = z.object({
  projectId: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(200),
  rootFile: z.string().min(1).max(260).default('main.tex'),
  engine: z.enum(['pdflatex', 'xelatex', 'lualatex']).default('pdflatex'),
  enabled: z.boolean(),
  shareAccess: z.enum(['public', 'authenticated']).default('public'),
  allowDownload: z.boolean().default(true),
  ownerLabel: z.string().max(160).optional(),
  shareToken: z.string().max(120).optional(),
  manageSecret: z.string().max(120).optional(),
  rotateToken: z.boolean().optional(),
  files: z.array(
    z.object({
      path: z.string().min(1).max(300),
      kind: z.enum(['text', 'binary']),
      content: z.string(),
      size: z.number().int().min(0).default(0),
      updatedAt: z.number().default(() => Date.now()),
    })
  ),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'paperbuild-api', timestamp: Date.now() });
  });

  app.get('/api/agent/providers', (_req, res) => {
    res.json({ providers: getAgentProvidersInfo() });
  });

  // Compile TeX project
  app.post('/api/compile', rateLimit(40, 60_000), async (req, res) => {
    const parsed = CompileRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid compile payload', issues: parsed.error.issues });
      return;
    }
    try {
      const result = await runCompilePipeline(parsed.data.files, parsed.data.rootFile, parsed.data.engine);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Compilation failed';
      res.status(500).json({ error: message });
    }
  });

  // Forward SyncTeX: source file:line -> PDF page + rect
  app.post('/api/synctex/forward', (req, res) => {
    const parsed = ForwardSyncTexSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid SyncTeX forward request' });
      return;
    }
    const rec = queryForwardSyncTex(parsed.data.jobId, parsed.data.file, parsed.data.line);
    if (!rec) {
      res.json({ found: false, page: 1, x: 0, y: 0, width: 0, height: 0 });
      return;
    }
    res.json({ found: true, page: rec.page, x: rec.x, y: rec.y, width: rec.width, height: rec.height });
  });

  // Inverse SyncTeX: PDF page + (x, y) -> source file:line
  app.post('/api/synctex/inverse', (req, res) => {
    const parsed = InverseSyncTexSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid SyncTeX inverse request' });
      return;
    }
    const rec = queryInverseSyncTex(parsed.data.jobId, parsed.data.page, parsed.data.x, parsed.data.y);
    if (!rec) {
      res.json({ found: false, file: '', line: 1 });
      return;
    }
    res.json({ found: true, file: rec.file, line: rec.line });
  });

  // Publish or update shared project snapshot & settings
  app.post('/api/shares', rateLimit(60, 60_000), async (req, res) => {
    const parsed = PublishShareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid share payload', issues: parsed.error.issues });
      return;
    }
    try {
      const result = await publishOrUpdateShare(parsed.data);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update share settings';
      const status = message.toLowerCase().includes('unauthorized') ? 403 : 400;
      res.status(status).json({ error: message });
    }
  });

  // Fetch public/shared project by token (enforcing account-required gate if configured)
  app.get('/api/shares/:token', rateLimit(90, 60_000), async (req, res) => {
    const token = req.params.token;
    const authHeader = req.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    try {
      const result = await lookupShareByToken(token, bearer);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load shared project';
      res.status(500).json({ status: 'not_found', message });
    }
  });

  // Streaming SSE AI Agent endpoint
  app.post('/api/agent/step', rateLimit(20, 60_000), async (req, res) => {
    const parsed = AgentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid agent payload', issues: parsed.error.issues });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    const abortController = new AbortController();
    const keepalive = setInterval(() => {
      if (!closed) {
        res.write(': ping\n\n');
      }
    }, 10_000);

    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
        clearInterval(keepalive);
        abortController.abort();
      }
    });

    const emit = (event: string, data: unknown) => {
      if (closed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await runAgentWorkflow(parsed.data, emit, abortController.signal);
    } catch (err) {
      if (!closed && !abortController.signal.aborted) {
        const message = err instanceof Error ? err.message : 'Agent execution error';
        emit('error', { error: message });
      }
    } finally {
      clearInterval(keepalive);
      if (!closed) {
        res.end();
      }
    }
  });

  // Mount Vite in dev or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PaperBuild server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PaperBuild server:', err);
  process.exit(1);
});
