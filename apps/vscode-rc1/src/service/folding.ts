import type { FoldKind, FoldRange, Snapshot, Span } from '../contracts.js';
import { lineInfoAtOffset } from '../libdramark/index.js';
import { clampSpan } from './ranges.js';

function hasMultiplePhysicalLines(snapshot: Snapshot, span: Span): boolean {
  if (span.end <= span.start) return false;
  const startLine = lineInfoAtOffset(snapshot.source, snapshot.model.lineStarts, span.start).line;
  const endLine = lineInfoAtOffset(snapshot.source, snapshot.model.lineStarts, span.end - 1).line;
  return endLine > startLine;
}

export function computeFoldingRanges(snapshot: Snapshot): readonly FoldRange[] {
  const sourceLength = snapshot.source.length;
  const folds = new Map<string, FoldRange>();

  const addFold = (start: number, end: number, kind: FoldKind): void => {
    const span = clampSpan({ start, end }, sourceLength);
    if (!span) return;
    if (!hasMultiplePhysicalLines(snapshot, span)) return;
    const key = `${span.start}:${span.end}`;
    const existing = folds.get(key);
    if (existing) {
      if (existing.kind !== 'comment' && kind === 'comment') existing.kind = 'comment';
      return;
    }
    folds.set(key, { start: span.start, end: span.end, kind });
  };

  const headings = snapshot.model.headings;
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index]!;
    let end = sourceLength;
    for (let nextIndex = index + 1; nextIndex < headings.length; nextIndex += 1) {
      const candidate = headings[nextIndex]!;
      if (candidate.level <= heading.level) {
        end = candidate.span.start;
        break;
      }
    }
    addFold(heading.span.start, end, 'region');
  }

  for (const song of snapshot.model.songs) {
    addFold(song.span.start, song.span.end, 'region');
  }

  for (const block of snapshot.result.blocks) {
    if (block.type !== 'cue' && block.type !== 'comment') continue;
    addFold(block.start, block.end, block.type === 'comment' ? 'comment' : 'region');
  }

  return [...folds.values()].sort((left, right) => {
    if (left.start !== right.start) return left.start - right.start;
    if (left.end !== right.end) return right.end - left.end;
    return (left.kind ?? '').localeCompare(right.kind ?? '');
  });
}
