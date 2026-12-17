import { markdownRoot } from './markdown.js';
import type { Node } from 'mdast';
import { withMessage } from './messages.js';
import { parseCue, parseInline } from './inline.js';
import type { Block, Diagnostic, Inline } from './types.js';

interface PhysicalLine {
  raw: string;
  content: string;
  ending: string;
  start: number;
  end: number;
  index: number;
}

interface MarkdownLineInfo {
  protected: boolean;
  rootHeading: boolean;
  rootThematicBreak: boolean;
  block?: Node;
  blockStart: number;
  blockEnd: number;
}

interface TranslationState {
  pair: number;
  phase: 'reference' | 'primary';
  paragraph: number;
}

function physicalLines(source: string): PhysicalLine[] {
  const lines: PhysicalLine[] = [];
  let start = 0;
  let index = 0;
  for (let cursor = 0; cursor < source.length;) {
    if (source[cursor] === '\r' || source[cursor] === '\n') {
      const contentEnd = cursor;
      if (source[cursor] === '\r' && source[cursor + 1] === '\n') cursor += 2;
      else cursor += 1;
      lines.push({ raw: source.slice(start, cursor), content: source.slice(start, contentEnd), ending: source.slice(contentEnd, cursor), start, end: cursor, index });
      start = cursor;
      index += 1;
    } else cursor += 1;
  }
  if (start < source.length || lines.length === 0) {
    lines.push({ raw: source.slice(start), content: source.slice(start), ending: '', start, end: source.length, index });
  }
  return lines;
}

function rootMarkdownInfo(source: string, lines: PhysicalLine[]): MarkdownLineInfo[] {
  const tree = markdownRoot(source);
  const base = lines[0]?.start ?? 0;
  const info = lines.map((): MarkdownLineInfo => ({ protected: false, rootHeading: false, rootThematicBreak: false, blockStart: -1, blockEnd: -1 }));
  const lineForOffset = (offset: number): number => {
    let low = 0;
    let high = lines.length - 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const line = lines[middle];
      if (offset < line.start) high = middle - 1;
      else if (offset >= line.end && middle < lines.length - 1) low = middle + 1;
      else return middle;
    }
    return Math.max(0, Math.min(lines.length - 1, low));
  };
  const visit = (node: Node, parents: Node[]): void => {
    const position = node.position;
    if (position?.start.offset !== undefined && position.end.offset !== undefined) {
      const first = lineForOffset(base + position.start.offset);
      const last = lineForOffset(base + Math.max(position.start.offset, position.end.offset - 1));
      const forbidden = node.type === 'code' || node.type === 'html' && !parents.some((parent) => parent.type === 'paragraph' || parent.type === 'heading');
      for (let lineIndex = first; lineIndex <= last; lineIndex += 1) {
        if (forbidden) info[lineIndex].protected = true;
        if (parents.length === 0) {
          info[lineIndex].block = node;
          info[lineIndex].blockStart = base + position.start.offset;
          info[lineIndex].blockEnd = base + position.end.offset;
          info[lineIndex].rootHeading = lineIndex === first && node.type === 'heading' && /^ {0,3}#{1,6}(?:[ \t]+|$)/.test(lines[lineIndex].content);
          info[lineIndex].rootThematicBreak = lineIndex === first && node.type === 'thematicBreak';
        }
      }
    }
    if ('children' in node && Array.isArray(node.children)) {
      const nextParents = node.type === 'root' ? parents : [...parents, node];
      for (const child of node.children) visit(child, nextParents);
    }
  };
  visit(tree, []);
  return info;
}

function maskedMarkdownInfo(lines: PhysicalLine[], maskedRows: Set<number>): MarkdownLineInfo[] {
  const source = lines.map((line, index) => maskedRows.has(index) ? `${' '.repeat(line.content.length)}${line.ending}` : line.raw).join('');
  const info = rootMarkdownInfo(source, lines);
  const boundaries = [...maskedRows].filter(index =>
    info[index].protected && info[index].block?.type === 'list' && isRootCandidate(lines[index]));
  if (!boundaries.length) return info;
  let start = 0;
  return [...boundaries, lines.length].flatMap(end => {
    const offset = lines[start].start;
    const limit = end === lines.length ? source.length : lines[end - 1].end - lines[end - 1].ending.length;
    const segment = rootMarkdownInfo(source.slice(offset, limit), lines.slice(start, end));
    start = end;
    return segment;
  });
}

function markdownProtection(source: string, lines: PhysicalLine[]) {
  const initial = rootMarkdownInfo(source, lines);
  let start = 0;
  let scan = initial;
  return {
    at(index: number): Pick<MarkdownLineInfo, 'protected' | 'rootHeading'> {
      const line = lines[index];
      if (index >= start + scan.length && (scan.length || /^(?: {0,3}(?:~~~|```|<)| {1,3}#)/.test(line.content))) {
        const end = Math.min(lines.length, start + Math.max(8, index - start + 1, scan.length * 2));
        const offset = lines[start].start;
        scan = rootMarkdownInfo(source.slice(offset, lines[end - 1].end), lines.slice(start, end));
      }
      const info = scan[index - start] ?? { protected: false, rootHeading: /^#{1,6}(?:[ \t]+|$)/.test(line.content) };
      if (scan !== initial && !info.protected && isRootCandidate(line)) {
        if (initial[index].protected) {
          start = index + 1;
          scan = [];
        } else {
          start = 0;
          scan = initial;
        }
      }
      return info;
    },
    resumeAfter(index: number): void {
      if (scan[index - start]?.protected === false) return;
      start = index + 1;
      scan = [];
    },
  };
}

function hasOnlyWhitespace(value: string): boolean {
  return /^[ \t]*$/.test(value);
}

function isReferenceContinuation(value: string): boolean {
  return value.startsWith('  ') && !hasOnlyWhitespace(value);
}

function isSpokenToggle(value: string): boolean {
  if (!value.startsWith('++')) return false;
  return stripLineComment(value).body.replace(/[ \t]+$/, '') === '++';
}

function songTitle(value: string): string {
  const body = value.includes('%') ? stripLineComment(value).body : value;
  return body.slice(2).replace(/^[ \t]/, '').trim();
}

function isRootLine(line: PhysicalLine, info: Pick<MarkdownLineInfo, 'protected'>): boolean {
  return !info.protected && !/^[ \t]/.test(line.content) && !line.content.startsWith('>') && !/^(?:[*+-] +|\d+[.)] +)/.test(line.content);
}

function isRootCandidate(line: PhysicalLine): boolean {
  return !/^[ \t]/.test(line.content) && !line.content.startsWith('>') && !/^(?:[*+-] +|\d+[.)] +)/.test(line.content) && (line.content.startsWith('@') || /^\$\$(?:[ \t]|$)/.test(line.content) || isSpokenToggle(line.content) || /^=(?:[ \t]|$)/.test(line.content) || /^---[ \t]*$/.test(line.content) || /^\^\^[ \t]*$/.test(line.content) || /^%%[ \t]*$/.test(line.content));
}

function stripLineComment(value: string): { body: string; commentStart: number } {
  const comment = parseInline(value, 0, 'reference').find((node) => node.type === 'comment');
  if (!comment) return { body: value, commentStart: -1 };
  const commentStart = comment.start;
  return { body: value.slice(0, commentStart).replace(/[ \t]+$/, ''), commentStart };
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

function parseCharacterLine(value: string): { speakers: string[]; mood?: string; valid: boolean; suffixStart: number } | undefined {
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
      if (close > cursor + 1 && !/[ \t]/.test(body[cursor + 1]) && !/[ \t]/.test(body[close - 1])) {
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
  const speakers: string[] = [];
  let mood: string | undefined;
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
      if (close >= declaration.length || mood !== undefined) return { speakers, valid: false, suffixStart: meaningfulEnd };
      mood = unescapeReserved(declaration.slice(cursor + 1, close));
      cursor = close + 1;
      while (/[ \t]/.test(declaration[cursor] ?? '')) cursor += 1;
      if (cursor < declaration.length) return { speakers, valid: false, suffixStart: meaningfulEnd };
      break;
    }
    if (declaration[cursor] !== '@') return { speakers, valid: false, suffixStart: meaningfulEnd };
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
    const name = unescapeReserved(declaration.slice(nameStart, cursor)).trim();
    if (!name) return { speakers, valid: false, suffixStart: meaningfulEnd };
    speakers.push(name);
  }
  return { speakers, mood, valid: speakers.length > 0, suffixStart: Math.min(...cuePositions, commentStart < 0 ? value.length : commentStart) };
}

function unescapeReserved(value: string): string {
  return value.replace(/\\([\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])/g, '$1');
}

function addBlock(blocks: Block[], block: Block): void {
  blocks.push(block);
}

function parseContentLine(line: PhysicalLine): Inline[] {
  return parseInline(line.content, line.start);
}

function directiveComments(value: string, offset: number): Inline[] {
  return parseInline(value, offset, 'reference').filter((node) => node.type === 'comment');
}

function lineIsTransparent(nodes: Inline[]): boolean {
  return nodes.some(node => node.type === 'cue' || node.type === 'comment')
    && nodes.every(node => node.type === 'cue' || node.type === 'comment' || node.type === 'break'
      || node.type === 'text' && hasOnlyWhitespace(node.value ?? ''));
}

export function parseBlocks(source: string, diagnostics: Diagnostic[]): Block[] {
  const lines = physicalLines(source);
  const blocks: Block[] = [];
  const bom = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  let bodyStartIndex = 0;
  if (bom === 1 && lines[0]?.start === 0) {
    lines[0].start = 1;
    lines[0].content = lines[0].content.slice(1);
    lines[0].raw = lines[0].raw.slice(1);
  }
  const first = lines[0];
  if (first && /^---[ \t]*$/.test(first.content)) {
    let closing = -1;
    for (let index = 1; index < lines.length; index += 1) {
      if (/^---[ \t]*$/.test(lines[index].content)) {
        closing = index;
        break;
      }
    }
    if (closing >= 0) {
      const rawStart = first.end;
      const rawEnd = lines[closing].start;
      addBlock(blocks, { type: 'frontmatter', start: 0, end: lines[closing].end, speakers: [], mode: 'spoken', value: source.slice(rawStart, rawEnd) });
      bodyStartIndex = closing + 1;
    }
  }
  const bodyLines = lines.slice(bodyStartIndex);
  if (bodyLines.length === 0) return blocks;
  const bodyOffset = bodyLines[0].start;
  const bodySource = source.slice(bodyOffset);
  const localLines = bodyLines.map((line) => ({ ...line, start: line.start - bodyOffset, end: line.end - bodyOffset }));
  const protection = markdownProtection(bodySource, localLines);
  const maskedRows = new Set<number>();
  const attachmentCandidates = new Map<number, Inline[]>();
  let inSong = false;
  let hasSpeaker = false;
  let referenceHanging = false;
  for (let index = 0; index < localLines.length; index += 1) {
    const line = localLines[index];
    if (referenceHanging && isReferenceContinuation(line.content)) {
      maskedRows.add(index);
      protection.resumeAfter(index);
      continue;
    }
    if (referenceHanging && /^[ \t]*[%^]/.test(line.content) && !isRootCandidate(line)) {
      const nodes = parseContentLine(bodyLines[index]);
      attachmentCandidates.set(index, nodes);
      if (lineIsTransparent(nodes)) continue;
    }
    const info = protection.at(index);
    if (!info.protected && isRootCandidate(line)) {
      maskedRows.add(index);
      if (/^\^\^[ \t]*$/.test(line.content) || /^%%[ \t]*$/.test(line.content)) {
        const delimiter = line.content.startsWith('^^') ? /^\^\^[ \t]*$/ : /^%%[ \t]*$/;
        let close = index + 1;
        while (close < localLines.length && !delimiter.test(localLines[close].content)) close += 1;
        if (close < localLines.length) {
          for (let row = index + 1; row <= close; row += 1) maskedRows.add(row);
          protection.resumeAfter(close);
          index = close;
          continue;
        }
      }
    }
    if (info.rootHeading) {
      referenceHanging = false;
      hasSpeaker = false;
      inSong = false;
      continue;
    }
    if (!isRootLine(line, info)) {
      referenceHanging = false;
      continue;
    }
    const toggle = isSpokenToggle(line.content);
    if (!inSong && toggle) continue;
    referenceHanging = false;
    if (/^\$\$(?:[ \t]|$)/.test(line.content)) {
      if (!inSong || !songTitle(line.content)) {
        inSong = !inSong;
        hasSpeaker = false;
      }
    } else if (toggle || /^@@(?:[ \t]+%.*|[ \t]*)$/.test(line.content) || /^---[ \t]*$/.test(line.content)) {
      hasSpeaker = false;
    } else if (line.content.startsWith('@') && parseCharacterLine(line.content)?.valid) {
      hasSpeaker = true;
    }
    if (hasSpeaker && line.content.startsWith('= ')) {
      const body = line.content.includes('%') ? stripLineComment(line.content).body : line.content;
      referenceHanging = !hasOnlyWhitespace(body.slice(1));
    }
  }
  const bodyInfo = maskedMarkdownInfo(localLines, maskedRows);
  let speakers: string[] = [];
  let mood: string | undefined;
  let song: number | undefined;
  let mode: 'song' | 'spoken' = 'spoken';
  let spoken = false;
  let translation: TranslationState | undefined;
  let paragraph = 0;
  let paragraphCounter = 0;
  let currentMarkdownStart = -1;
  const activeMode = (): 'song' | 'spoken' => spoken ? 'spoken' : mode;
  const nextParagraph = (): number => {
    if (paragraph === 0) {
      paragraphCounter += 1;
      paragraph = paragraphCounter;
    }
    return paragraph;
  };
  const closeTranslation = (line: Pick<PhysicalLine, 'start'>, emit = true): void => {
    if (!translation) return;
    if (emit) addBlock(blocks, { type: 'translation-end', start: line.start, end: line.start, speakers: [...speakers], mode: activeMode(), song, pair: translation.pair });
    translation = undefined;
  };
  const closeCharacter = (line: Pick<PhysicalLine, 'start'>, emit = true): void => {
    closeTranslation(line, emit);
    if (emit && speakers.length > 0) addBlock(blocks, { type: 'character-end', start: line.start, end: line.start, speakers: [...speakers], mode: activeMode(), song });
    speakers = [];
    mood = undefined;
  };
  const isDirectiveCandidate = (line: PhysicalLine, info: MarkdownLineInfo): boolean => {
    if (!isRootLine(line, info)) return false;
    return /^@@(?:[ \t]+%.*|[ \t]*)$/.test(line.content) || line.content.startsWith('@') || /^\$\$(?:[ \t]|$)/.test(line.content) || isSpokenToggle(line.content) || /^=(?:[ \t]|$)/.test(line.content) || /^---[ \t]*$/.test(line.content) || /^\^\^[ \t]*$/.test(line.content) || /^%%[ \t]*$/.test(line.content);
  };
  let lineIndex = 0;
  while (lineIndex < bodyLines.length) {
    const line = bodyLines[lineIndex];
    const info = bodyInfo[lineIndex];
    const root = isRootLine(line, info);
    if (info.rootHeading) {
      closeCharacter(line);
      if (song !== undefined) {
        if (spoken) addBlock(blocks, { type: 'spoken-end', start: line.start, end: line.start, speakers: [], mode: 'spoken', song });
        addBlock(blocks, { type: 'song-end', start: line.start, end: line.start, speakers: [], mode: 'song', song });
        song = undefined;
        mode = 'spoken';
        spoken = false;
      }
    }
    if (!info.protected && root && /^\^\^[ \t]*$/.test(line.content)) {
      let close = lineIndex + 1;
      while (close < bodyLines.length && !/^\^\^[ \t]*$/.test(bodyLines[close].content)) close += 1;
      if (close < bodyLines.length) {
        const cueStart = line.end;
        const cueEnd = bodyLines[close].start;
        const raw = source.slice(cueStart, cueEnd);
        const children = parseCue(raw, cueStart, diagnostics);
        addBlock(blocks, { type: 'cue', start: line.start, end: bodyLines[close].end, speakers: [...speakers], mode: activeMode(), song, value: raw, children });
        lineIndex = close + 1;
        continue;
      }
      diagnostics.push(withMessage({ code: 'UNCLOSED_TECH_CUE', severity: 'warning', start: line.start, end: line.end }));
    }
    if (!info.protected && root && /^%%[ \t]*$/.test(line.content)) {
      let close = lineIndex + 1;
      while (close < bodyLines.length && !/^%%[ \t]*$/.test(bodyLines[close].content)) close += 1;
      if (close < bodyLines.length) {
        const raw = source.slice(line.end, bodyLines[close].start);
        addBlock(blocks, { type: 'comment', start: line.start, end: bodyLines[close].end, speakers: [...speakers], mode: activeMode(), song, value: raw });
        lineIndex = close + 1;
        continue;
      }
      diagnostics.push(withMessage({ code: 'UNCLOSED_COMMENT_BLOCK', severity: 'warning', start: line.start, end: line.end }));
      addBlock(blocks, { type: speakers.length ? 'dialogue' : 'scene', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, paragraph: nextParagraph(), value: line.content, children: [{ type: 'text', value: line.content, start: line.start, end: line.end }] });
      lineIndex += 1;
      continue;
    }
    if (!info.protected && root && line.content.startsWith('@') && !/^@@(?:[ \t]+%.*|[ \t]*)$/.test(line.content)) {
      const declaration = parseCharacterLine(line.content);
      if (declaration?.valid) {
        paragraph = 0;
        closeCharacter(line);
        speakers = declaration.speakers;
        mood = declaration.mood;
        addBlock(blocks, { type: 'character', start: line.start, end: line.end, speakers: [...speakers], mood, mode: activeMode(), song, value: line.content, children: parseInline(line.content.slice(declaration.suffixStart), line.start + declaration.suffixStart) });
        lineIndex += 1;
        continue;
      }
      if (declaration) {
        diagnostics.push(withMessage({ code: 'INVALID_CHARACTER_DECLARATION', severity: 'warning', start: line.start, end: line.end }));
      }
    }
    if (!info.protected && root && /^@@(?:[ \t]+%.*|[ \t]*)$/.test(line.content)) {
      paragraph = 0;
      closeCharacter(line, false);
      addBlock(blocks, { type: 'character-end', start: line.start, end: line.end, speakers: [], mode: activeMode(), song, value: stripLineComment(line.content).body, children: directiveComments(line.content, line.start) });
      lineIndex += 1;
      continue;
    }
    if (!info.protected && root && /^\$\$(?:[ \t]|$)/.test(line.content)) {
      paragraph = 0;
      const title = songTitle(line.content);
      if (song === undefined) {
        closeCharacter(line);
        song = line.start;
        mode = 'song';
        addBlock(blocks, { type: 'song-start', start: line.start, end: line.end, speakers: [], mode: 'song', song, value: title, children: directiveComments(line.content, line.start) });
      } else if (title === '') {
        closeCharacter(line);
        if (spoken) addBlock(blocks, { type: 'spoken-end', start: line.start, end: line.end, speakers: [], mode: 'spoken', song });
        addBlock(blocks, { type: 'song-end', start: line.start, end: line.end, speakers: [], mode: 'song', song, value: line.content, children: directiveComments(line.content, line.start) });
        song = undefined;
        mode = 'spoken';
        spoken = false;
      } else {
        diagnostics.push(withMessage({ code: 'NESTED_SONG_CONTAINER', severity: 'warning', start: line.start, end: line.end }));
        addBlock(blocks, { type: speakers.length ? 'dialogue' : 'scene', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, paragraph: nextParagraph(), value: line.content, children: parseContentLine(line) });
      }
      lineIndex += 1;
      continue;
    }
    if (!info.protected && root && isSpokenToggle(line.content)) {
      if (song === undefined) {
        for (const comment of directiveComments(line.content, line.start)) {
          addBlock(blocks, { type: 'comment', start: comment.start, end: comment.end, speakers: [...speakers], mode: activeMode(), value: comment.value });
        }
        lineIndex += 1;
        continue;
      }
      paragraph = 0;
      closeCharacter(line);
      if (!spoken) {
        spoken = true;
        addBlock(blocks, { type: 'spoken-start', start: line.start, end: line.end, speakers: [], mode: 'spoken', song, children: directiveComments(line.content, line.start) });
      } else {
        spoken = false;
        addBlock(blocks, { type: 'spoken-end', start: line.start, end: line.end, speakers: [], mode: 'spoken', song, children: directiveComments(line.content, line.start) });
      }
      lineIndex += 1;
      continue;
    }
    if (!info.protected && root && /^---[ \t]*$/.test(line.content)) {
      paragraph = 0;
      closeCharacter(line);
      addBlock(blocks, { type: 'thematic-break', start: line.start, end: line.end, speakers: [], mode: activeMode(), song, value: line.content, markdown: markdownRoot(line.content) });
      lineIndex += 1;
      continue;
    }
    if (!info.protected && root && /^=(?:[ \t]|$)/.test(line.content)) {
      const { body } = stripLineComment(line.content);
      const rest = body.slice(1);
      if (hasOnlyWhitespace(rest)) {
        if (translation) paragraph = 0;
        closeTranslation(line, false);
        addBlock(blocks, { type: 'translation-end', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, value: line.content, children: directiveComments(line.content, line.start) });
      } else if (speakers.length > 0 && rest.startsWith(' ')) {
        paragraph = 0;
        closeTranslation(line);
        const pair = line.start;
        const paragraphId = nextParagraph();
        translation = { pair, phase: 'reference', paragraph: paragraphId };
        const value = rest.slice(1);
        addBlock(blocks, { type: 'reference', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, pair, paragraph: paragraphId, value, children: [...parseInline(value, line.start + 2, 'reference'), ...directiveComments(line.content, line.start)] });
      } else {
        addBlock(blocks, { type: speakers.length ? 'dialogue' : 'scene', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, paragraph: nextParagraph(), value: line.content, children: parseContentLine(line) });
      }
      lineIndex += 1;
      continue;
    }
    if (hasOnlyWhitespace(line.content)) {
      if (translation) closeTranslation(line);
      paragraph = 0;
      addBlock(blocks, { type: 'blank', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, value: line.content });
      lineIndex += 1;
      continue;
    }
    let nodes = attachmentCandidates.get(lineIndex);
    const contentNodes = (): Inline[] => nodes ??= parseContentLine(line);
    if ((translation || !info.protected) && lineIsTransparent(contentNodes())) {
      for (const node of contentNodes()) {
        if (node.type !== 'cue' && node.type !== 'comment') continue;
        const attachment: Block = { type: node.type, start: node.start, end: node.end, speakers: [...speakers], mode: activeMode(), song, value: node.value };
        if (node.type === 'cue' || translation) attachment.children = node.children;
        addBlock(blocks, attachment);
      }
      lineIndex += 1;
      continue;
    }
    if (translation) {
      if (translation.phase === 'reference' && isReferenceContinuation(line.content)) {
        const value = line.content.slice(2);
        addBlock(blocks, { type: 'reference', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, pair: translation.pair, paragraph: translation.paragraph, value, children: parseInline(value, line.start + 2, 'reference') });
        lineIndex += 1;
        continue;
      } else if (info.block?.type === 'heading') {
        closeTranslation(line);
      } else if (translation.phase === 'reference' && info.block && ['list', 'blockquote', 'code', 'html', 'thematicBreak'].includes(info.block.type) || translation.phase === 'primary' && info.block && ['list', 'blockquote', 'code', 'html', 'thematicBreak'].includes(info.block.type)) {
        closeTranslation(line);
      } else {
        translation.phase = 'primary';
        addBlock(blocks, { type: 'primary', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, pair: translation.pair, paragraph: translation.paragraph, value: line.content, children: contentNodes() });
        lineIndex += 1;
        continue;
      }
    }
    if (isDirectiveCandidate(line, info)) {
      addBlock(blocks, { type: speakers.length ? 'dialogue' : 'scene', start: line.start, end: line.end, speakers: [...speakers], mode: activeMode(), song, paragraph: nextParagraph(), value: line.content, children: contentNodes() });
      lineIndex += 1;
      continue;
    }
    const blockNode = info.block;
    if (blockNode && ['heading', 'thematicBreak', 'code', 'html', 'list', 'blockquote'].includes(blockNode.type)) {
      const firstInBlock = info.blockStart !== currentMarkdownStart;
      if (firstInBlock) {
        paragraph = 0;
        if (info.rootHeading) {
          closeCharacter(line);
          if (song !== undefined) {
            if (spoken) addBlock(blocks, { type: 'spoken-end', start: line.start, end: line.start, speakers: [], mode: 'spoken', song });
            addBlock(blocks, { type: 'song-end', start: line.start, end: line.start, speakers: [], mode: 'song', song });
            song = undefined;
            spoken = false;
            mode = 'spoken';
          }
        }
        if (translation) closeTranslation(line);
        currentMarkdownStart = info.blockStart;
      }
      const type = blockNode.type === 'heading' ? 'heading' : blockNode.type === 'thematicBreak' ? 'thematic-break' : blockNode.type === 'code' ? 'code' : blockNode.type === 'html' ? 'html' : blockNode.type === 'list' ? 'list' : 'blockquote';
      const blockMarkdown = firstInBlock ? markdownRoot(source.slice(line.start, Math.min(source.length, bodyOffset + info.blockEnd))) : undefined;
      const bodyType = type;
      addBlock(blocks, { type: bodyType, start: line.start, end: line.end, speakers: [...speakers], mode: spoken ? 'spoken' : mode, song, paragraph: nextParagraph(), value: line.content, children: bodyType === 'code' || bodyType === 'html' ? undefined : contentNodes(), markdown: blockMarkdown });
      lineIndex += 1;
      continue;
    }
    currentMarkdownStart = -1;
    if (translation) translation = { ...translation, phase: 'primary' };
    const id = nextParagraph();
    const eventType = speakers.length > 0 ? 'dialogue' : 'scene';
    const children = contentNodes();
    addBlock(blocks, { type: eventType, start: line.start, end: line.end, speakers: [...speakers], mood, mode: spoken ? 'spoken' : mode, song, paragraph: id, value: line.content, children });
    lineIndex += 1;
  }
  if (translation) closeTranslation({ start: source.length });
  if (speakers.length > 0) closeCharacter({ start: source.length });
  if (song !== undefined) diagnostics.push(withMessage({ code: 'UNCLOSED_SONG_CONTAINER', severity: 'warning', start: song, end: song }));
  return blocks;
}
