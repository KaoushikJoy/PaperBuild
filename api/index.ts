import type { Request, Response } from 'express';
import { createApp } from '../server.ts';

let appPromise: ReturnType<typeof createApp> | undefined;

export default async function handler(req: Request, res: Response) {
  const route = req.query.path;
  const apiPath = Array.isArray(route) ? route.join('/') : route;
  if (typeof apiPath === 'string' && apiPath) {
    const segments = apiPath.split('/');
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
      res.status(400).json({ error: 'Invalid API route.' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
    url.searchParams.delete('path');
    req.url = `/api/${segments.join('/')}${url.search}`;
  }

  appPromise ??= createApp();
  const app = await appPromise;
  return app(req, res);
}
