import { parseDraMark, type Block, type Diagnostic, type Inline, type ParseResult } from 'remark-dramark/v1';

export type BlockMarker = '$$' | '++' | '^^' | '%%';

interface SignatureOptions {
  includeValue?: boolean;
  shiftBoundary?: boolean;
}

function lineContentEnd(source: string, lineStart: number): number {
  let end = lineStart;
  while (end < source.length && source[end] !== '\r' && source[end] !== '\n') end += 1;
  return end;
}

function lineEnd(source: string, lineStart: number): number {
  const end = lineContentEnd(source, lineStart);
  if (source[end] === '\r' && source[end + 1] === '\n') return end + 2;
  if (source[end] === '\r' || source[end] === '\n') return end + 1;
  return end;
}

function shiftOffset(offset: number, lineStart: number, delta: number, shiftBoundary: boolean): number {
  return offset > lineStart || shiftBoundary && offset === lineStart ? offset + delta : offset;
}

function inlineSignature(node: Inline, lineStart: number, delta: number, shiftBoundary: boolean): unknown[] {
  return [
    node.type,
    shiftOffset(node.start, lineStart, delta, shiftBoundary),
    shiftOffset(node.end, lineStart, delta, shiftBoundary),
    node.value ?? null,
    node.url ?? null,
    node.title ?? null,
    node.children === undefined
      ? null
      : node.children.map((child) => inlineSignature(child, lineStart, delta, shiftBoundary)),
  ];
}

function blockSignature(block: Block, lineStart: number, delta: number, options: SignatureOptions = {}): string {
  const shiftBoundary = options.shiftBoundary ?? false;
  const fields: unknown[] = [
    block.type,
    shiftOffset(block.start, lineStart, delta, shiftBoundary),
    shiftOffset(block.end, lineStart, delta, shiftBoundary),
    block.speakers,
    block.mode,
    block.mood ?? null,
    block.song === undefined ? null : shiftOffset(block.song, lineStart, delta, shiftBoundary),
    block.pair === undefined ? null : shiftOffset(block.pair, lineStart, delta, shiftBoundary),
  ];
  if (options.includeValue !== false) {
    fields.push(block.value ?? null);
    fields.push(
      block.children === undefined
        ? null
        : block.children.map((child) => inlineSignature(child, lineStart, delta, shiftBoundary)),
    );
  }
  return JSON.stringify(fields);
}

function diagnosticSignature(diagnostic: Diagnostic, lineStart: number, delta: number, shiftBoundary: boolean): string {
  return JSON.stringify([
    diagnostic.code,
    diagnostic.severity,
    diagnostic.context ?? null,
    shiftOffset(diagnostic.start, lineStart, delta, shiftBoundary),
    shiftOffset(diagnostic.end, lineStart, delta, shiftBoundary),
  ]);
}

function addCount(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function consumeCount(counts: Map<string, number>, key: string): boolean {
  const count = counts.get(key) ?? 0;
  if (count === 0) return false;
  if (count === 1) counts.delete(key);
  else counts.set(key, count - 1);
  return true;
}

function addCueKeys(keys: string[], block: Block, lineStart: number, delta: number): void {
  keys.push(blockSignature(block, lineStart, delta, { includeValue: false }));
  for (const child of block.children ?? []) {
    if (child.type === 'comment' || child.type === 'cue') {
      keys.push(JSON.stringify(inlineSignature(child, lineStart, delta, false)));
    }
  }
}

function opensNewBlock(
  marker: BlockMarker,
  result: ParseResult,
  lineStart: number,
  closerStart: number,
  closerEnd: number,
): boolean {
  const { blocks } = result;
  if (marker === '$$') {
    return blocks.some((block) => block.type === 'song-start' && block.start === lineStart && block.song === lineStart) &&
      blocks.some((block) => block.type === 'song-end' && block.start === closerStart && block.song === lineStart);
  }
  if (marker === '++') {
    const opening = blocks.findIndex((block) => block.type === 'spoken-start' && block.start === lineStart);
    return opening >= 0 &&
      blocks.find((block, index) => index > opening && block.type === 'spoken-end')?.start === closerStart;
  }
  if (marker === '^^') {
    return blocks.some((block) => block.type === 'cue' && block.start === lineStart && block.end === closerEnd);
  }
  return blocks.some((block) => block.type === 'comment' && block.start === lineStart && block.end === closerEnd) ||
    blocks.some((block) => block.type === 'cue' && block.start <= lineStart && block.end > lineStart &&
      (block.children ?? []).some((child) =>
        child.type === 'comment' && child.start === lineStart && child.end === closerEnd,
      ));
}

function preservesExistingBlocks(
  beforeSource: string,
  before: ParseResult,
  candidate: ParseResult,
  lineStart: number,
  delta: number,
): boolean {
  const remaining = new Map<string, number>();
  for (const block of candidate.blocks) {
    if (block.type === 'cue' && block.start < lineStart && block.end > lineStart) {
      const keys: string[] = [];
      addCueKeys(keys, block, lineStart, 0);
      for (const key of keys) addCount(remaining, key);
    } else {
      addCount(remaining, blockSignature(block, lineStart, 0));
    }
  }

  for (const block of before.blocks) {
    if (block.type === 'blank' && block.start === lineStart && block.end === lineEnd(beforeSource, lineStart)) {
      continue;
    }
    if (block.type === 'cue' && block.start < lineStart && block.end > lineStart) {
      const keys: string[] = [];
      addCueKeys(keys, block, lineStart, delta);
      if (keys.some((key) => !consumeCount(remaining, key))) return false;
      continue;
    }
    const mapped = blockSignature(block, lineStart, delta);
    if (consumeCount(remaining, mapped)) continue;
    if (block.type === 'character-end' && block.start === block.end &&
        block.start === lineEnd(beforeSource, lineStart)) {
      const atOpening = { ...block, start: lineStart, end: lineStart };
      if (consumeCount(remaining, blockSignature(atOpening, lineStart, 0))) continue;
    }
    if (block.start === lineStart && block.end === lineStart) {
      const shifted = blockSignature(block, lineStart, delta, { shiftBoundary: true });
      if (consumeCount(remaining, shifted)) continue;
    }
    return false;
  }
  return true;
}

function preservesDiagnostics(
  before: ParseResult,
  candidate: ParseResult,
  lineStart: number,
  delta: number,
): boolean {
  const remaining = new Map<string, number>();
  for (const diagnostic of candidate.diagnostics) {
    addCount(remaining, diagnosticSignature(diagnostic, lineStart, 0, false));
  }
  for (const diagnostic of before.diagnostics) {
    const mapped = diagnosticSignature(diagnostic, lineStart, delta, false);
    if (consumeCount(remaining, mapped)) continue;
    if (diagnostic.start === lineStart && diagnostic.end === lineStart) {
      const shifted = diagnosticSignature(diagnostic, lineStart, delta, true);
      if (consumeCount(remaining, shifted)) continue;
    }
    return false;
  }
  return remaining.size === 0;
}

export function openingMarkerPrefix(lineText: string): BlockMarker | undefined {
  if (lineText === '$' || /^\$\$(?:[ \t]|$)/.test(lineText)) return '$$';
  if (lineText === '+' || /^\+\+(?:[ \t]|$)/.test(lineText)) return '++';
  if (lineText === '^' || /^\^\^[ \t]*$/.test(lineText)) return '^^';
  if (lineText === '%' || /^%%[ \t]*$/.test(lineText)) return '%%';
  return undefined;
}

export function isBlankLineAt(source: string, lineStart: number): boolean {
  if (!Number.isInteger(lineStart) || lineStart < 0 || lineStart > source.length) return false;
  if (lineStart > 0) {
    const previous = source[lineStart - 1];
    if (previous !== '\r' && previous !== '\n') return false;
    if (previous === '\r' && source[lineStart] === '\n') return false;
  }
  return lineStart === source.length || source[lineStart] === '\r' || source[lineStart] === '\n';
}

export function newOpeningMarker(lineText: string, inserted: string, column: number): BlockMarker | undefined {
  if (column !== 0 || lineText !== inserted || inserted.length > 2) return undefined;
  return openingMarkerPrefix(inserted);
}

export function isMarkerOvertype(
  marker: BlockMarker,
  lineText: string,
  column: number,
  replaced: number,
  inserted: string,
): boolean {
  return column === 1 && replaced === 1 && inserted === marker[1] && lineText === marker;
}

export interface GeneratedCloser {
  readonly marker: BlockMarker;
  readonly opening: number;
  readonly body: number;
  readonly boundary: number;
  readonly version: number;
}

export function mapGeneratedCloser(
  closer: GeneratedCloser,
  version: number,
  change: { rangeOffset: number; rangeLength: number; text: string },
): GeneratedCloser | undefined {
  const { rangeOffset, rangeLength, text } = change;
  if (version !== closer.version + 1 || rangeOffset < closer.body ||
      rangeOffset + rangeLength > closer.boundary) return undefined;
  return { ...closer, version, boundary: closer.boundary + text.length - rangeLength };
}

export function replacesGeneratedCloser(
  source: string,
  closer: GeneratedCloser,
  lineStart: number,
  eol: '\n' | '\r\n',
): boolean {
  const { marker, opening, body, boundary } = closer;
  if (lineStart < body || source.slice(lineStart, boundary) !== marker + eol ||
      !source.startsWith(eol + marker, boundary)) return false;
  const end = boundary + eol.length + marker.length;
  if (end !== source.length && !source.startsWith(eol, end)) return false;
  if (lineStart === body) return true;
  const candidate = source.slice(0, boundary) + source.slice(end);
  return opensNewBlock(marker, parseDraMark(candidate), opening, lineStart, boundary);
}

export function enterBlockCloser(
  beforeSource: string,
  currentSource: string,
  lineStart: number,
  openingText: string,
  eol: '\n' | '\r\n',
): BlockMarker | undefined {
  const marker = openingMarkerPrefix(openingText);
  if (!marker || !isBlankLineAt(beforeSource, lineStart)) return undefined;

  const openingEnd = lineStart + openingText.length;
  const blankLineStart = openingEnd + eol.length;
  const beforeSuffix = beforeSource.slice(lineStart);
  if (currentSource.slice(0, lineStart) !== beforeSource.slice(0, lineStart)) return undefined;
  if (currentSource.slice(lineStart, openingEnd) !== openingText) return undefined;
  if (currentSource.slice(openingEnd, blankLineStart) !== eol) return undefined;
  if (currentSource.slice(blankLineStart) !== beforeSuffix) return undefined;

  const closerStart = blankLineStart + eol.length;
  const candidateSource =
    currentSource.slice(0, blankLineStart) + eol + marker + currentSource.slice(blankLineStart);
  const closerEnd = lineEnd(candidateSource, closerStart);
  const before = parseDraMark(beforeSource);
  const candidate = parseDraMark(candidateSource);
  if (!opensNewBlock(marker, candidate, lineStart, closerStart, closerEnd)) return undefined;

  const delta = openingText.length + 2 * eol.length + marker.length;
  if (!preservesExistingBlocks(beforeSource, before, candidate, lineStart, delta)) return undefined;
  if (!preservesDiagnostics(before, candidate, lineStart, delta)) return undefined;
  return marker;
}
