import type { Span } from '../contracts.js';

export type LineInfo = {
  line: number;
  start: number;
  contentEnd: number;
  end: number;
};

export function computeLineStarts(source: string): readonly number[] {
  const starts: number[] = [0];
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === '\r') {
      if (source[index + 1] === '\n') index += 1;
      starts.push(index + 1);
    } else if (character === '\n') {
      starts.push(index + 1);
    }
  }
  return starts;
}

export function lineInfoAtOffset(source: string, lineStarts: readonly number[], offset: number): LineInfo {
  const clamped = Math.max(0, Math.min(source.length, offset));
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const start = lineStarts[middle] ?? 0;
    if (start <= clamped) low = middle;
    else high = middle - 1;
  }
  const line = Math.max(0, low);
  const start = lineStarts[line] ?? 0;
  const end = line + 1 < lineStarts.length ? lineStarts[line + 1] ?? source.length : source.length;
  let contentEnd = end;
  if (contentEnd > start && source.charCodeAt(contentEnd - 1) === 10) contentEnd -= 1;
  if (contentEnd > start && source.charCodeAt(contentEnd - 1) === 13) contentEnd -= 1;
  return { line, start, contentEnd, end };
}

export function lineCountFromStarts(lineStarts: readonly number[]): number {
  return lineStarts.length;
}

export function contentSpanForBlock(source: string, lineStarts: readonly number[], blockStart: number): Span {
  const info = lineInfoAtOffset(source, lineStarts, blockStart);
  return { start: blockStart, end: info.contentEnd };
}
