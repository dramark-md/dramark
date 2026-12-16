import type {
  DocumentSymbolNode,
  HeadingInfo,
  Snapshot,
  SongInfo,
  Span,
  SymbolNodeKind,
} from '../contracts.js';
import { lineInfoAtOffset } from '../libdramark/index.js';
import { clampContainedSpan } from './ranges.js';

interface MutableSymbolNode {
  readonly name: string;
  readonly kind: SymbolNodeKind;
  readonly span: Span;
  readonly selectionSpan: Span;
  readonly children: MutableSymbolNode[];
}

type SymbolEvent =
  | { readonly kind: 'heading'; readonly start: number; readonly level: number; readonly node: MutableSymbolNode }
  | { readonly kind: 'song'; readonly start: number; readonly node: MutableSymbolNode };

const UNTITLED_HEADING = '未命名标题';
const UNTITLED_SONG = '未命名歌曲';

function clipSpan(start: number, end: number, limit: number): Span {
  const clippedStart = Math.max(0, Math.min(limit, start));
  const clippedEnd = Math.max(clippedStart, Math.min(limit, end));
  return { start: clippedStart, end: clippedEnd };
}

function headingNode(heading: HeadingInfo, span: Span): MutableSymbolNode {
  return {
    name: heading.title === '' ? UNTITLED_HEADING : heading.title,
    kind: 'heading',
    span,
    selectionSpan: clampContainedSpan(heading.titleSpan, span),
    children: [],
  };
}

function songNode(snapshot: Snapshot, song: SongInfo, span: Span): MutableSymbolNode {
  let selectionSpan: Span;
  if (song.titleSpan !== undefined) {
    selectionSpan = clampContainedSpan(song.titleSpan, span);
  } else {
    const info = lineInfoAtOffset(snapshot.source, snapshot.model.lineStarts, span.start);
    const start = Math.max(span.start, Math.min(span.end, info.start));
    const end = Math.max(start, Math.min(span.end, info.contentEnd));
    selectionSpan = { start, end };
  }
  return {
    name: song.title === '' ? UNTITLED_SONG : song.title,
    kind: 'song',
    span,
    selectionSpan,
    children: [],
  };
}

function toDocumentSymbol(node: MutableSymbolNode): DocumentSymbolNode {
  return {
    name: node.name,
    kind: node.kind,
    span: node.span,
    selectionSpan: node.selectionSpan,
    children: node.children.map(toDocumentSymbol),
  };
}

export function computeDocumentSymbols(snapshot: Snapshot): readonly DocumentSymbolNode[] {
  const sourceLength = snapshot.source.length;
  const headings = snapshot.model.headings;
  const events: SymbolEvent[] = [];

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
    const span = clipSpan(heading.span.start, end, sourceLength);
    events.push({
      kind: 'heading',
      start: span.start,
      level: heading.level,
      node: headingNode(heading, span),
    });
  }

  for (const song of snapshot.model.songs) {
    const span = clipSpan(song.span.start, song.span.end, sourceLength);
    const node = songNode(snapshot, song, span);
    events.push({ kind: 'song', start: span.start, node });
  }

  events.sort((left, right) => {
    if (left.start !== right.start) return left.start - right.start;
    if (left.kind === right.kind) return 0;
    return left.kind === 'heading' ? -1 : 1;
  });

  const roots: MutableSymbolNode[] = [];
  const headingStack: { level: number; node: MutableSymbolNode }[] = [];
  for (const event of events) {
    if (event.kind === 'heading') {
      while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= event.level) {
        headingStack.pop();
      }
      const parent = headingStack[headingStack.length - 1];
      if (parent) parent.node.children.push(event.node);
      else roots.push(event.node);
      headingStack.push({ level: event.level, node: event.node });
    } else {
      const parent = headingStack[headingStack.length - 1];
      if (parent) parent.node.children.push(event.node);
      else roots.push(event.node);
    }
  }

  return roots.map(toDocumentSymbol);
}
