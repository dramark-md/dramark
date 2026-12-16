import type { Span } from '../contracts.js';

export function clampSpan(span: Span, limit: number): Span | undefined {
  const start = Math.max(0, Math.min(limit, span.start));
  const end = Math.max(0, Math.min(limit, span.end));
  if (end <= start) return undefined;
  return { start, end };
}

export function clampContainedSpan(span: Span, outer: Span): Span {
  const rawStart = Math.max(outer.start, Math.min(outer.end, span.start));
  const rawEnd = Math.max(outer.start, Math.min(outer.end, span.end));
  if (rawEnd < rawStart) return { start: rawStart, end: rawStart };
  return { start: rawStart, end: rawEnd };
}

export function splitSpanAtLineBreaks(source: string, span: Span): Span[] {
  const output: Span[] = [];
  let start = span.start;
  for (let index = span.start; index < span.end; index += 1) {
    const character = source[index];
    if (character !== '\r' && character !== '\n') continue;
    if (index > start) output.push({ start, end: index });
    if (character === '\r' && source[index + 1] === '\n' && index + 1 < span.end) index += 1;
    start = index + 1;
  }
  if (start < span.end) output.push({ start, end: span.end });
  return output;
}
