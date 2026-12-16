import type { SemanticToken, SemanticTokenType, Snapshot, Span } from '../contracts.js';
import type { Inline } from 'remark-dramark/v1';
import { clampSpan, splitSpanAtLineBreaks } from './ranges.js';

interface Candidate extends Span {
  readonly type: SemanticTokenType;
  readonly priority: number;
}

interface WalkContext {
  readonly source: string;
  readonly candidates: Candidate[];
  readonly protectedRanges: Span[];
}

const DEFAULT_PRIORITY = 10;
const INLINE_MODE_PRIORITY = 20;
const ACTION_PRIORITY = 30;
const CHARACTER_PRIORITY = 40;
const MOOD_PRIORITY = 40;
const CUE_PRIORITY = 50;
const COMMENT_PRIORITY = 60;

const TYPE_ORDER: Record<SemanticTokenType, number> = {
  dramarkCharacter: 0,
  dramarkMood: 1,
  dramarkScene: 2,
  dramarkSong: 3,
  dramarkSpoken: 4,
  dramarkAction: 5,
  dramarkCue: 6,
  dramarkReference: 7,
  dramarkComment: 8,
};

function addCandidate(
  context: WalkContext,
  start: number,
  end: number,
  type: SemanticTokenType,
  priority: number,
): void {
  const span = clampSpan({ start, end }, context.source.length);
  if (!span) return;
  context.candidates.push({ ...span, type, priority });
}

function addProtected(context: WalkContext, start: number, end: number): void {
  const span = clampSpan({ start, end }, context.source.length);
  if (!span) return;
  context.protectedRanges.push(span);
}

function isEscaped(raw: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && raw[cursor] === '\\'; cursor -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

function protectMarkdownImages(context: WalkContext, start: number, end: number): void {
  const raw = context.source.slice(start, end);
  const pattern = /!\[(?:[^\]\\\r\n]|\\.)*\]\([^)\r\n]*\)/g;
  let match = pattern.exec(raw);
  while (match !== null) {
    if (!isEscaped(raw, match.index)) {
      const imageStart = start + match.index;
      addProtected(context, imageStart, imageStart + match[0].length);
    }
    match = pattern.exec(raw);
  }
}

function protectDelimitedNode(context: WalkContext, node: Span, children: readonly Inline[] | undefined): void {
  if (!children || children.length === 0) {
    addProtected(context, node.start, node.end);
    return;
  }
  const first = children[0]!;
  const last = children[children.length - 1]!;
  addProtected(context, node.start, first.start);
  addProtected(context, last.end, node.end);
}

function walkInline(
  context: WalkContext,
  nodes: readonly Inline[] | undefined,
  defaultType: SemanticTokenType | undefined,
  emitText: boolean,
): void {
  if (!nodes) return;
  for (const node of nodes) {
    switch (node.type) {
      case 'text': {
        protectMarkdownImages(context, node.start, node.end);
        if (emitText && defaultType !== undefined) {
          addCandidate(context, node.start, node.end, defaultType, DEFAULT_PRIORITY);
        }
        break;
      }
      case 'song': {
        addCandidate(context, node.start, node.end, 'dramarkSong', INLINE_MODE_PRIORITY);
        walkInline(context, node.children, defaultType, false);
        break;
      }
      case 'spoken': {
        addCandidate(context, node.start, node.end, 'dramarkSpoken', INLINE_MODE_PRIORITY);
        walkInline(context, node.children, defaultType, false);
        break;
      }
      case 'action': {
        addCandidate(context, node.start, node.end, 'dramarkAction', ACTION_PRIORITY);
        walkInline(context, node.children, defaultType, false);
        break;
      }
      case 'cue': {
        addCandidate(context, node.start, node.end, 'dramarkCue', CUE_PRIORITY);
        walkInline(context, node.children, defaultType, false);
        break;
      }
      case 'comment': {
        addCandidate(context, node.start, node.end, 'dramarkComment', COMMENT_PRIORITY);
        break;
      }
      case 'code':
      case 'html':
      case 'image': {
        addProtected(context, node.start, node.end);
        break;
      }
      case 'link': {
        if (context.source.slice(node.start, node.end).startsWith('<')) {
          addProtected(context, node.start, node.end);
          break;
        }
        protectDelimitedNode(context, node, node.children);
        walkInline(context, node.children, defaultType, emitText);
        break;
      }
      case 'emphasis':
      case 'strong': {
        protectDelimitedNode(context, node, node.children);
        walkInline(context, node.children, defaultType, emitText);
        break;
      }
      case 'break': {
        addProtected(context, node.start, node.end);
        break;
      }
      default: {
        addProtected(context, node.start, node.end);
        break;
      }
    }
  }
}

function isBetterCandidate(candidate: Candidate, current: Candidate): boolean {
  if (candidate.start === current.start && candidate.end === current.end) {
    if (candidate.priority !== current.priority) return candidate.priority > current.priority;
    return TYPE_ORDER[candidate.type] < TYPE_ORDER[current.type];
  }
  const candidateContainsCurrent = candidate.start <= current.start && candidate.end >= current.end;
  const currentContainsCandidate = current.start <= candidate.start && current.end >= candidate.end;
  if (currentContainsCandidate && !candidateContainsCurrent) return true;
  if (candidateContainsCurrent && !currentContainsCandidate) return false;
  if (candidate.priority !== current.priority) return candidate.priority > current.priority;
  const candidateLength = candidate.end - candidate.start;
  const currentLength = current.end - current.start;
  if (candidateLength !== currentLength) return candidateLength < currentLength;
  return TYPE_ORDER[candidate.type] < TYPE_ORDER[current.type];
}

function composeTokens(
  source: string,
  candidates: readonly Candidate[],
  protectedRanges: readonly Span[],
): SemanticToken[] {
  if (candidates.length === 0) return [];
  const boundaries = new Set<number>();
  for (const candidate of candidates) {
    boundaries.add(candidate.start);
    boundaries.add(candidate.end);
  }
  for (const range of protectedRanges) {
    boundaries.add(range.start);
    boundaries.add(range.end);
  }
  const sortedBoundaries = [...boundaries].sort((a, b) => a - b);
  const tokens: SemanticToken[] = [];
  for (let index = 0; index + 1 < sortedBoundaries.length; index += 1) {
    const start = sortedBoundaries[index]!;
    const end = sortedBoundaries[index + 1]!;
    if (end <= start) continue;
    if (protectedRanges.some((range) => range.start <= start && end <= range.end)) continue;
    let winner: Candidate | undefined;
    for (const candidate of candidates) {
      if (candidate.start > start || candidate.end < end) continue;
      if (!winner || isBetterCandidate(candidate, winner)) winner = candidate;
    }
    if (!winner) continue;
    const previous = tokens[tokens.length - 1];
    if (previous && previous.end === start && previous.type === winner.type) {
      previous.end = end;
    } else {
      tokens.push({ start, end, type: winner.type });
    }
  }
  const splitTokens: SemanticToken[] = [];
  for (const token of tokens) {
    for (const span of splitSpanAtLineBreaks(source, token)) {
      splitTokens.push({ ...span, type: token.type });
    }
  }
  splitTokens.sort((left, right) => {
    if (left.start !== right.start) return left.start - right.start;
    if (left.end !== right.end) return left.end - right.end;
    return TYPE_ORDER[left.type] - TYPE_ORDER[right.type];
  });
  return splitTokens;
}

export function computeSemanticTokens(snapshot: Snapshot): readonly SemanticToken[] {
  const source = snapshot.source;
  const context: WalkContext = {
    source,
    candidates: [],
    protectedRanges: [],
  };

  for (const declaration of snapshot.model.declarations) {
    const block = snapshot.result.blocks[declaration.blockIndex];
    let searchStart = declaration.contentSpan.start;
    for (const speaker of declaration.speakers) {
      const previousAt = speaker.span.start > declaration.contentSpan.start
        ? source.lastIndexOf('@', speaker.span.start - 1)
        : -1;
      const atIndex = previousAt >= searchStart && previousAt >= declaration.contentSpan.start
        ? previousAt
        : speaker.span.start;
      addCandidate(context, atIndex, speaker.span.end, 'dramarkCharacter', CHARACTER_PRIORITY);
      searchStart = Math.max(searchStart, speaker.span.end);
    }
    if (declaration.mood !== undefined) {
      addCandidate(
        context,
        declaration.mood.span.start,
        declaration.mood.span.end,
        'dramarkMood',
        MOOD_PRIORITY,
      );
    }
    if (block?.type === 'character') {
      walkInline(context, block.children, undefined, false);
    }
  }

  for (const block of snapshot.result.blocks) {
    switch (block.type) {
      case 'character': {
        break;
      }
      case 'cue': {
        addCandidate(context, block.start, block.end, 'dramarkCue', CUE_PRIORITY);
        walkInline(context, block.children, undefined, false);
        break;
      }
      case 'comment': {
        addCandidate(context, block.start, block.end, 'dramarkComment', COMMENT_PRIORITY);
        break;
      }
      case 'dialogue':
      case 'primary': {
        const type: SemanticTokenType = block.mode === 'song' ? 'dramarkSong' : 'dramarkSpoken';
        walkInline(context, block.children, type, true);
        break;
      }
      case 'list':
      case 'blockquote': {
        let type: SemanticTokenType;
        if (block.speakers.length > 0) {
          type = block.mode === 'song' ? 'dramarkSong' : 'dramarkSpoken';
        } else {
          type = 'dramarkScene';
        }
        walkInline(context, block.children, type, true);
        break;
      }
      case 'scene': {
        walkInline(context, block.children, 'dramarkScene', true);
        break;
      }
      case 'reference': {
        walkInline(context, block.children, 'dramarkReference', true);
        break;
      }
      case 'character-end':
      case 'song-start':
      case 'song-end':
      case 'spoken-start':
      case 'spoken-end':
      case 'translation-end': {
        walkInline(context, block.children, undefined, false);
        break;
      }
      case 'frontmatter':
      case 'heading':
      case 'thematic-break':
      case 'code':
      case 'html':
      case 'blank': {
        break;
      }
      default: {
        break;
      }
    }
  }

  return composeTokens(source, context.candidates, context.protectedRanges);
}
