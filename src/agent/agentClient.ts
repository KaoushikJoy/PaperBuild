import type {
  AgentMode,
  AgentProviderId,
  AgentProviderInfo,
  CompileFilePayload,
  CompileResponse,
  Diagnostic,
  ProposedFileOp,
  TexEngine,
} from '../shared/types.ts';

export async function fetchAgentProviders(): Promise<AgentProviderInfo[]> {
  const res = await fetch('/api/agent/providers');
  if (!res.ok) return [];
  const data = (await res.json()) as { providers?: AgentProviderInfo[] };
  return data.providers ?? [];
}

interface StreamAgentHandlers {
  onStatus: (message: string) => void;
  onDelta: (text: string) => void;
  onToolCall: (call: { id: string; name: string; args: Record<string, unknown> }) => void;
  onToolResult: (res: { id: string; name: string; summary: string }) => void;
  onPatchOp: (op: ProposedFileOp) => void;
  onCompileResult: (compiled: CompileResponse) => void;
  onDone: (summary: string) => void;
  onError: (error: string) => void;
}

export async function streamAgentStep(
  payload: {
    prompt: string;
    mode: AgentMode;
    provider?: AgentProviderId;
    model?: string;
    rootFile: string;
    engine: TexEngine;
    files: CompileFilePayload[];
    lastCompile?: {
      success: boolean;
      rawLog: string;
      diagnostics: Diagnostic[];
    };
    gitStatusSummary?: string;
    gitUnifiedDiff?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  handlers: StreamAgentHandlers,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/agent/step', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Agent request failed (${res.status})`);
  }

  if (!res.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'status') {
      handlers.onStatus(String(data.message ?? ''));
    } else if (eventName === 'delta') {
      handlers.onDelta(String(data.text ?? ''));
    } else if (eventName === 'tool_call') {
      handlers.onToolCall({
        id: String(data.id ?? ''),
        name: String(data.name ?? ''),
        args: (data.args as Record<string, unknown>) ?? {},
      });
    } else if (eventName === 'tool_result') {
      handlers.onToolResult({
        id: String(data.id ?? ''),
        name: String(data.name ?? ''),
        summary: String(data.summary ?? ''),
      });
    } else if (eventName === 'patch_op' && data.op) {
      handlers.onPatchOp(data.op as ProposedFileOp);
    } else if (eventName === 'compile_result') {
      handlers.onCompileResult(data as unknown as CompileResponse);
    } else if (eventName === 'done') {
      handlers.onDone(String(data.summary ?? ''));
    } else if (eventName === 'error') {
      handlers.onError(String(data.error ?? 'Unknown error'));
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      if (block.trim()) dispatchBlock(block);
    }
  }
  if (buffer.trim()) {
    dispatchBlock(buffer);
  }
}
