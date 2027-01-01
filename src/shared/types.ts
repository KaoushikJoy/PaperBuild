import { z } from 'zod';

export type TexEngine = 'pdflatex' | 'xelatex' | 'lualatex';

export type SyncState = 'IDLE' | 'SYNCING' | 'CONFLICT' | 'OFFLINE' | 'ERROR';

export type AgentMode = 'review' | 'auto-accept' | 'autopilot';

export type AgentProviderId = 'gemini' | 'openai-compatible';

export interface AgentProviderInfo {
  id: AgentProviderId;
  label: string;
  configured: boolean;
  defaultModel: string;
  endpointHost?: string | null;
}

export type FileKind = 'text' | 'binary';

export interface Diagnostic {
  id: string;
  file: string;
  line: number;
  column?: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
  excerpt?: string;
}

export interface SyncTexRecord {
  file: string;
  line: number;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CompileFilePayload {
  path: string;
  kind: FileKind;
  content: string; // UTF-8 for text, base64 for binary
}

export const CompileRequestSchema = z.object({
  projectId: z.string().min(1),
  rootFile: z.string().min(1).default('main.tex'),
  engine: z.enum(['pdflatex', 'xelatex', 'lualatex']).default('pdflatex'),
  files: z.array(
    z.object({
      path: z.string().min(1),
      kind: z.enum(['text', 'binary']),
      content: z.string(),
    })
  ),
});

export interface CompileResponse {
  jobId: string;
  success: boolean;
  engine: TexEngine;
  compilerBackend: 'docker-texlive' | 'local-texlive' | 'builtin-latex';
  pdfBase64?: string;
  diagnostics: Diagnostic[];
  rawLog: string;
  durationMs: number;
  pageCount: number;
}

type PatchOperationType = 'modify' | 'create' | 'delete';

export interface ProposedFileOp {
  id: string;
  type: PatchOperationType;
  path: string;
  reason: string;
  originalContent?: string;
  proposedContent?: string;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface ChangeSet {
  id: string;
  prompt: string;
  mode: AgentMode;
  createdAt: number;
  summary: string;
  operations: ProposedFileOp[];
  preAgentCommitOid?: string;
}

export interface AgentToolTraceItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
  resultSummary: string;
  status: 'running' | 'completed' | 'error';
  timestamp: number;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  mode: AgentMode;
  toolTrace?: AgentToolTraceItem[];
  changeSetId?: string;
}

export interface GitCommitInfo {
  oid: string;
  message: string;
  author: string;
  timestamp: number;
}

export interface GitFileStatus {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'unmodified';
}

export type ShareAccessLevel = 'public' | 'authenticated';

export interface SharedProjectFile {
  path: string;
  kind: FileKind;
  content: string; // UTF-8 for text, base64 for binary
  size: number;
  updatedAt: number;
}

export interface SharedProjectLookupResponse {
  status: 'ok' | 'auth_required' | 'not_found';
  project?: {
    id: string;
    name: string;
    slug: string;
    rootFile: string;
    engine: TexEngine;
    shareAccess: ShareAccessLevel;
    allowDownload: boolean;
    updatedAt: number;
    ownerLabel?: string;
  };
  files?: SharedProjectFile[];
  message?: string;
}

export interface ProjectMeta {
  id: string;
  name: string;
  slug: string;
  rootFile: string;
  engine: TexEngine;
  ownerId?: string;
  ownerEmail?: string;
  ownerName?: string;
  shareRole?: 'owner' | 'editor' | 'viewer';
  driveFolderId?: string;
  lastSyncedAt?: number;
  shareEnabled?: boolean;
  shareToken?: string;
  shareAccess?: ShareAccessLevel;
  shareAllowDownload?: boolean;
  shareManageSecret?: string;
  cloudSyncIssue?: 'project-id-conflict' | 'cloud-sync-failed';
  createdAt: number;
  updatedAt: number;
}

export interface DriveFileMeta {
  path: string;
  driveFileId: string;
  driveModifiedTime?: string;
  sha256: string;
  kind: FileKind;
}
