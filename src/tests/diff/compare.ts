import { isDeepStrictEqual } from 'node:util';
import type { Inline, ParseResult, Span } from '../../v1/index.js';

export type Parser = Pick<typeof import('../../v1/index.js'), 'parseDraMark' | 'lintDraMark'>;

export interface Difference {
  signature: string;
  path: string;
  before?: unknown;
  after?: unknown;
}

function invalidSpan(span: Span, parent: Span): boolean {
  return !Number.isInteger(span.start) || !Number.isInteger(span.end)
    || span.start < parent.start || span.end < span.start || span.end > parent.end;
}

function invalidRanges(result: ParseResult, lint: Span[]): boolean {
  const document = { start: 0, end: result.source.length };
  const invalidChild = (node: Inline, block: Span): boolean =>
    invalidSpan(node, block) || (node.children ?? []).some(child => invalidChild(child, block));
  return result.blocks.some((block, i, blocks) =>
    invalidSpan(block, document) || (i > 0 && block.start < blocks[i - 1].start)
    || block.children?.some(child => invalidChild(child, block)))
    || [...result.diagnostics, ...lint].some(span => invalidSpan(span, document));
}

function observe(parser: Parser, source: string) {
  let phase = 'parse';
  try {
    const result = parser.parseDraMark(source);
    if (result.source !== source) return { failure: 'source' };
    const before = structuredClone(result);
    phase = 'lint';
    const lint = parser.lintDraMark(result);
    if (!isDeepStrictEqual(before, result)) return { failure: 'lint-mutation' };
    if (invalidRanges(result, lint)) return { failure: 'range' };
    return { result, lint };
  } catch (error) {
    return { failure: phase + '-threw-' + (error instanceof Error ? error.name : typeof error), error: String(error) };
  }
}

function locate(before: unknown, after: unknown, path: string): Difference {
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const a = Reflect.get(before, key);
      const b = Reflect.get(after, key);
      const next = path + (Array.isArray(before) ? '[' + key + ']' : '.' + key);
      if (Object.hasOwn(before, key) !== Object.hasOwn(after, key)) {
        return { signature: next.replace(/\[\d+\]/g, '[]') + (Object.hasOwn(before, key) ? ' removed' : ' added'), path: next, before: a, after: b };
      }
      if (!isDeepStrictEqual(a, b)) return locate(a, b, next);
    }
  }
  const kind = /\.(type|code|mode)$/.test(path) ? ' ' + before + ' -> ' + after : '';
  return { signature: path.replace(/\[\d+\]/g, '[]') + kind, path, before, after };
}

export function compare(baseline: Parser, candidate: Parser, source: string): Difference | undefined {
  const a = observe(baseline, source);
  const b = observe(candidate, source);
  if (!a.result || !b.result) {
    const reason = (a.failure ?? 'ok') + ' -> ' + (b.failure ?? 'ok');
    return { signature: reason, path: reason, before: a.error, after: b.error };
  }
  if (!isDeepStrictEqual(a.result, b.result)) {
    const diff = locate(a.result, b.result, 'parse');
    const count = (result: ParseResult): number =>
      result.blocks.filter(block => block.type === 'dialogue' || block.type === 'primary').length;
    const delta = count(b.result) - count(a.result);
    if (delta) diff.signature += delta < 0 ? ' fewer lines' : ' more lines';
    return diff;
  }
  if (!isDeepStrictEqual(a.lint, b.lint)) return locate(a.lint, b.lint, 'lint');
  return undefined;
}
