class InvalidPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPathError';
  }
}

export function normalizeVfsPath(rawPath: string): string {
  if (typeof rawPath !== 'string') {
    throw new InvalidPathError('Path must be a string.');
  }
  if (rawPath.includes('\0')) {
    throw new InvalidPathError('Path cannot contain null bytes.');
  }
  if (rawPath.includes('\\')) {
    throw new InvalidPathError('Path cannot contain backslashes.');
  }
  if (/^[a-zA-Z]:/.test(rawPath)) {
    throw new InvalidPathError('Drive prefixes are not allowed.');
  }
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new InvalidPathError('Path cannot be empty.');
  }
  if (trimmed.startsWith('/')) {
    throw new InvalidPathError('Leading slashes are not allowed.');
  }

  const segments = trimmed.split('/').filter((seg) => seg.length > 0);
  if (segments.length === 0) {
    throw new InvalidPathError('Path resolved to empty.');
  }
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new InvalidPathError(`Relative segment "${seg}" is not allowed.`);
    }
  }
  return segments.join('/');
}

export function isBinaryExtension(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.pdf') ||
    lower.endsWith('.eps') ||
    lower.endsWith('.woff') ||
    lower.endsWith('.woff2') ||
    lower.endsWith('.ttf') ||
    lower.endsWith('.otf') ||
    lower.endsWith('.pack') ||
    lower.endsWith('.idx')
  );
}

export function dirnameVfs(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

export function basenameVfs(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

export function slugifyProjectName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'paper-project';
}
