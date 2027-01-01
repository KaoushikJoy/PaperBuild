import { diffLines } from 'diff';

interface InlineDiffHunk {
  id: string;
  index: number;
  originalLines: string[];
  proposedLines: string[];
  viewStartLine: number;
  removedStartLine: number | null;
  removedEndLine: number | null;
  addedStartLine: number | null;
  addedEndLine: number | null;
  viewEndLine: number;
}

export interface InlineDiffResult {
  hasChanges: boolean;
  combinedText: string;
  hunks: InlineDiffHunk[];
  removedRanges: Array<{ startLine: number; endLine: number }>;
  addedRanges: Array<{ startLine: number; endLine: number }>;
}

interface RawSegment {
  kind: 'equal' | 'hunk';
  equalLines?: string[];
  removedLines?: string[];
  addedLines?: string[];
}

function splitChangeValue(value: string): string[] {
  if (!value) return [];
  const normalized = value.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  // diffLines includes a trailing '\n' on complete lines; drop the trailing empty element
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function buildSegments(original: string, proposed: string): RawSegment[] {
  const normOrig = original.replace(/\r\n/g, '\n');
  const normProp = proposed.replace(/\r\n/g, '\n');
  const changes = diffLines(normOrig, normProp);

  const segments: RawSegment[] = [];
  let pendingRemoved: string[] = [];
  let pendingAdded: string[] = [];

  const flushHunk = () => {
    if (pendingRemoved.length > 0 || pendingAdded.length > 0) {
      segments.push({
        kind: 'hunk',
        removedLines: pendingRemoved,
        addedLines: pendingAdded,
      });
      pendingRemoved = [];
      pendingAdded = [];
    }
  };

  for (const part of changes) {
    const lines = splitChangeValue(part.value);
    if (part.removed) {
      pendingRemoved.push(...lines);
    } else if (part.added) {
      pendingAdded.push(...lines);
    } else {
      flushHunk();
      if (lines.length > 0) {
        segments.push({ kind: 'equal', equalLines: lines });
      }
    }
  }
  flushHunk();

  return segments;
}

export function computeInlineDiff(original: string, proposed: string): InlineDiffResult {
  const segments = buildSegments(original, proposed);
  const viewLines: string[] = [];
  const hunks: InlineDiffHunk[] = [];
  const removedRanges: Array<{ startLine: number; endLine: number }> = [];
  const addedRanges: Array<{ startLine: number; endLine: number }> = [];

  let hunkIndex = 0;

  for (const seg of segments) {
    if (seg.kind === 'equal') {
      viewLines.push(...(seg.equalLines ?? []));
      continue;
    }

    const removed = seg.removedLines ?? [];
    const added = seg.addedLines ?? [];
    const viewStartLine = viewLines.length + 1;

    let removedStartLine: number | null = null;
    let removedEndLine: number | null = null;
    if (removed.length > 0) {
      removedStartLine = viewLines.length + 1;
      viewLines.push(...removed);
      removedEndLine = viewLines.length;
      removedRanges.push({ startLine: removedStartLine, endLine: removedEndLine });
    }

    let addedStartLine: number | null = null;
    let addedEndLine: number | null = null;
    if (added.length > 0) {
      addedStartLine = viewLines.length + 1;
      viewLines.push(...added);
      addedEndLine = viewLines.length;
      addedRanges.push({ startLine: addedStartLine, endLine: addedEndLine });
    }

    const viewEndLine = Math.max(viewStartLine, viewLines.length);
    hunks.push({
      id: `hunk-${hunkIndex}`,
      index: hunkIndex,
      originalLines: removed,
      proposedLines: added,
      viewStartLine,
      removedStartLine,
      removedEndLine,
      addedStartLine,
      addedEndLine,
      viewEndLine,
    });
    hunkIndex++;
  }

  return {
    hasChanges: hunks.length > 0,
    combinedText: viewLines.join('\n'),
    hunks,
    removedRanges,
    addedRanges,
  };
}

export function applyInlineHunkDecision(
  original: string,
  proposed: string,
  hunkIndex: number,
  decision: 'accept' | 'reject'
): { nextOriginal: string; nextProposed: string; remainingHunks: number } {
  const segments = buildSegments(original, proposed);
  const nextOrigLines: string[] = [];
  const nextPropLines: string[] = [];

  let currentHunk = 0;
  let remainingHunks = 0;

  for (const seg of segments) {
    if (seg.kind === 'equal') {
      const eq = seg.equalLines ?? [];
      nextOrigLines.push(...eq);
      nextPropLines.push(...eq);
      continue;
    }

    const removed = seg.removedLines ?? [];
    const added = seg.addedLines ?? [];

    if (currentHunk === hunkIndex) {
      if (decision === 'accept') {
        // Apply proposed lines into the accepted original file
        nextOrigLines.push(...added);
        nextPropLines.push(...added);
      } else {
        // Revert proposed lines back to original
        nextOrigLines.push(...removed);
        nextPropLines.push(...removed);
      }
    } else {
      nextOrigLines.push(...removed);
      nextPropLines.push(...added);
      remainingHunks++;
    }
    currentHunk++;
  }

  const origTrailingNl = original.endsWith('\n') || proposed.endsWith('\n');
  const format = (lines: string[]) =>
    lines.length === 0 ? '' : origTrailingNl ? `${lines.join('\n')}\n` : lines.join('\n');

  return {
    nextOriginal: format(nextOrigLines),
    nextProposed: format(nextPropLines),
    remainingHunks,
  };
}
