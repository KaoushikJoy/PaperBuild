import type { SyncTexRecord } from '../../src/shared/types.ts';

interface JobSyncTexEntry {
  records: SyncTexRecord[];
  createdAt: number;
}

const SYNCTEX_TTL_MS = 30 * 60 * 1000; // 30 minutes
const store = new Map<string, JobSyncTexEntry>();

export function saveSyncTexJob(jobId: string, records: SyncTexRecord[]): void {
  purgeExpiredSyncTex();
  store.set(jobId, { records, createdAt: Date.now() });
}

function purgeExpiredSyncTex(): void {
  const cutoff = Date.now() - SYNCTEX_TTL_MS;
  for (const [id, entry] of store.entries()) {
    if (entry.createdAt < cutoff) {
      store.delete(id);
    }
  }
}

export function queryForwardSyncTex(jobId: string, file: string, line: number): SyncTexRecord | null {
  const entry = store.get(jobId);
  if (!entry) return null;
  const cleanFile = file.replace(/^\/+/, '');
  const sameFile = entry.records.filter((r) => r.file === cleanFile);
  if (sameFile.length === 0) return null;

  // Find exact line or closest preceding/following line in that file
  let best: SyncTexRecord | null = null;
  let bestDist = Infinity;
  for (const rec of sameFile) {
    const dist = Math.abs(rec.line - line);
    if (dist < bestDist) {
      bestDist = dist;
      best = rec;
    }
  }
  return best;
}

export function queryInverseSyncTex(jobId: string, page: number, x: number, y: number): SyncTexRecord | null {
  const entry = store.get(jobId);
  if (!entry) return null;
  const onPage = entry.records.filter((r) => r.page === page);
  if (onPage.length === 0) return null;

  // First check bounding boxes
  for (const rec of onPage) {
    if (x >= rec.x - 16 && x <= rec.x + rec.width + 16 && y >= rec.y - 6 && y <= rec.y + rec.height + 6) {
      return rec;
    }
  }

  // Fallback to nearest vertical center on that page
  let best: SyncTexRecord | null = null;
  let bestDist = Infinity;
  for (const rec of onPage) {
    const cy = rec.y + rec.height / 2;
    const cx = rec.x + rec.width / 2;
    const dist = Math.abs(cy - y) * 3 + Math.abs(cx - x) * 0.25;
    if (dist < bestDist) {
      bestDist = dist;
      best = rec;
    }
  }
  return best;
}
