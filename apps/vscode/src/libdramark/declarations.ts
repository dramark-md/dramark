import type {
  CharacterDeclarationInfo,
  SpeakerNameOccurrence,
  Span,
} from '../contracts.js';
import type { ParseResult } from 'remark-dramark/v1';
import { contentSpanForBlock } from './lines.js';

interface LocatedSpeaker {
  span: Span;
}

interface LocatedDeclaration {
  speakers: LocatedSpeaker[];
  mood?: {
    value: string;
    span: Span;
  };
}

function unescapeReserved(value: string): string {
  return value.replace(/\\([\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])/g, '$1');
}

function stripCharacterComment(value: string): { body: string; commentStart: number } {
  let escaped = false;
  let inMood = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (inMood) {
      if (character === ']') inMood = false;
      continue;
    }
    if (character === '[') {
      inMood = true;
      continue;
    }
    if (character === '^' && value[index + 1] !== '^') {
      const close = value.indexOf('^', index + 1);
      if (close > index + 1 && !/[ \t]/.test(value[index + 1] ?? '') && !/[ \t]/.test(value[close - 1] ?? '')) {
        index = close;
        continue;
      }
    }
    if (character === '%' && (index === 0 || /[\s\p{Zs}]/u.test(value[index - 1] ?? ''))) {
      return { body: value.slice(0, index).replace(/[ \t]+$/, ''), commentStart: index };
    }
  }
  return { body: value, commentStart: -1 };
}

function locateDeclaration(value: string, base: number): LocatedDeclaration | undefined {
  if (!value.startsWith('@') || value === '@@') return undefined;
  const { body, commentStart } = stripCharacterComment(value);
  const cuePositions: number[] = [];
  let inMood = false;
  for (let cursor = 0; cursor < body.length;) {
    if (body[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    if (inMood) {
      if (body[cursor] === ']') inMood = false;
      cursor += 1;
      continue;
    }
    if (body[cursor] === '[') {
      inMood = true;
      cursor += 1;
      continue;
    }
    if (body[cursor] === '^' && body[cursor + 1] !== '^' && body[cursor - 1] !== '^') {
      const close = body.indexOf('^', cursor + 1);
      if (close > cursor + 1 && !/[ \t]/.test(body[cursor + 1] ?? '') && !/[ \t]/.test(body[close - 1] ?? '')) {
        cuePositions.push(cursor);
        cursor = close + 1;
        continue;
      }
    }
    cursor += 1;
  }
  const meaningfulEnd = commentStart < 0 ? body.length : Math.min(body.length, commentStart);
  let declaration = body.slice(0, meaningfulEnd).trimEnd();
  for (const cueStart of cuePositions) {
    if (cueStart < declaration.length) {
      const end = body.indexOf('^', cueStart + 1);
      if (end >= 0) declaration = declaration.slice(0, cueStart).trimEnd();
    }
  }

  const speakers: LocatedSpeaker[] = [];
  let mood: { value: string; span: Span } | undefined;
  let cursor = 0;
  while (cursor < declaration.length) {
    while (/[ \t]/.test(declaration[cursor] ?? '')) cursor += 1;
    if (cursor >= declaration.length) break;
    if (declaration[cursor] === '[') {
      let close = cursor + 1;
      while (close < declaration.length && declaration[close] !== ']') {
        if (declaration[close] === '\\') close += 1;
        close += 1;
      }
      if (close >= declaration.length || mood !== undefined) return undefined;
      mood = {
        value: unescapeReserved(declaration.slice(cursor + 1, close)),
        span: { start: base + cursor, end: base + close + 1 },
      };
      cursor = close + 1;
      while (/[ \t]/.test(declaration[cursor] ?? '')) cursor += 1;
      if (cursor < declaration.length) return undefined;
      break;
    }
    if (declaration[cursor] !== '@') return undefined;
    cursor += 1;
    const nameStart = cursor;
    let escaped = false;
    while (cursor < declaration.length) {
      const character = declaration[cursor];
      if (escaped) {
        escaped = false;
        cursor += 1;
      } else if (character === '\\') {
        escaped = true;
        cursor += 1;
      } else if (character === '@' || character === '[') break;
      else cursor += 1;
    }
    const rawName = declaration.slice(nameStart, cursor);
    const name = unescapeReserved(rawName).trim();
    if (!name) return undefined;
    const leadingWhitespace = rawName.length - rawName.trimStart().length;
    const trailingEnd = rawName.trimEnd().length;
    speakers.push({
      span: {
        start: base + nameStart + leadingWhitespace,
        end: base + nameStart + trailingEnd,
      },
    });
  }
  if (speakers.length === 0) return undefined;
  return mood === undefined ? { speakers } : { speakers, mood };
}

export function buildDeclarations(
  source: string,
  result: ParseResult,
  lineStarts: readonly number[],
): {
  declarations: CharacterDeclarationInfo[];
  speakers: SpeakerNameOccurrence[];
  signatureNames: string[];
} {
  const declarations: CharacterDeclarationInfo[] = [];
  const speakers: SpeakerNameOccurrence[] = [];
  const signatureNames: string[] = [];
  const seenNames = new Set<string>();
  let sequence = 1;

  for (let blockIndex = 0; blockIndex < result.blocks.length; blockIndex += 1) {
    const block = result.blocks[blockIndex]!;
    if (block.type !== 'character') continue;
    const span = { start: block.start, end: block.end };
    const contentSpan = contentSpanForBlock(source, lineStarts, block.start);
    const lineText = source.slice(block.start, contentSpan.end);
    const located = locateDeclaration(lineText, block.start);
    const declarationSpeakers: SpeakerNameOccurrence[] = [];
    for (let index = 0; index < block.speakers.length; index += 1) {
      const name = block.speakers[index]!;
      const locatedSpan = located?.speakers[index]?.span;
      const nameSpan = locatedSpan
        ? { start: locatedSpan.start, end: locatedSpan.end }
        : { start: contentSpan.start, end: contentSpan.start };
      const occurrence: SpeakerNameOccurrence = {
        name,
        raw: source.slice(nameSpan.start, nameSpan.end),
        span: nameSpan,
        blockIndex,
        declarationSpan: { start: contentSpan.start, end: contentSpan.end },
        sequence,
      };
      sequence += 1;
      declarationSpeakers.push(occurrence);
      speakers.push(occurrence);
      if (!seenNames.has(name)) {
        seenNames.add(name);
        signatureNames.push(name);
      }
    }
    const mood = block.mood === undefined
      ? undefined
      : {
          value: block.mood,
          span: located?.mood
            ? { start: located.mood.span.start, end: located.mood.span.end }
            : { start: contentSpan.start, end: contentSpan.start },
        };
    declarations.push({
      blockIndex,
      span,
      contentSpan,
      speakers: declarationSpeakers,
      ...(mood === undefined ? {} : { mood }),
    });
  }

  return { declarations, speakers, signatureNames };
}
