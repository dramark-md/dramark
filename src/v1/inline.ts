import { markdownRoot } from './markdown.js';
import type { PhrasingContent, Root } from 'mdast';
import { withMessage } from './messages.js';
import type { Diagnostic, Inline } from './types.js';

interface Range {
  start: number;
  end: number;
}

const escapedPunctuation = /[!"#$%&'()*+,-./:;<=>?@\\^_`{|}~]/u;
const markdownSyntax = /[\\&<`*_\[\]\x00-\x1f\ufeff~]/u;
const markdownBlockStart = /^(?:#{1,6}(?: |$)|>|[-+](?: |$)|\d{1,9}[.)](?: |$)|-(?: *-){2,}$)/u;

function lineOffsets(source: string): number[] {
  if (source.indexOf('\n') < 0 && source.indexOf('\r') < 0) return [0];
  const offsets = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\r' && source[index + 1] === '\n') {
      offsets.push(index + 2);
      index += 1;
    } else if (source[index] === '\r' || source[index] === '\n') {
      offsets.push(index + 1);
    }
  }
  return offsets;
}

function sourcePosition(source: string, offsets: number[], line: number, column: number): number {
  return (offsets[line - 1] ?? source.length) + column - 1;
}

function nodeRange(source: string, offsets: number[], node: object): Range {
  const positioned = node as { position?: { start: { line: number; column: number }; end: { line: number; column: number } } };
  const position = positioned.position;
  if (!position) return { start: 0, end: 0 };
  return {
    start: sourcePosition(source, offsets, position.start.line, position.start.column),
    end: sourcePosition(source, offsets, position.end.line, position.end.column),
  };
}


function basicChildren(children: PhrasingContent[], source: string, offsets: number[], base: number, context: 'body' | 'reference' | 'cue'): Inline[] {
  const output: Inline[] = [];
  let previousEnd: number | undefined;
  for (const child of children) {
    const range = nodeRange(source, offsets, child);
    if (previousEnd !== undefined && range.start > previousEnd) {
      const gap = source.slice(previousEnd, range.start);
      if (/^[ \t\r\n]*$/u.test(gap)) output.push({ type: 'text', value: gap, start: base + previousEnd, end: base + range.start });
      else output.push(...parseInline(gap, base + previousEnd, context));
    }
    output.push(...basicNode(child, source, offsets, base, context));
    previousEnd = range.end;
  }
  return output;
}

function basicNode(node: PhrasingContent, source: string, offsets: number[], base: number, context: 'body' | 'reference' | 'cue'): Inline[] {
  const range = nodeRange(source, offsets, node);
  const start = base + range.start;
  const end = base + range.end;
  if (node.type === 'text') {
    return scanText(source.slice(range.start, range.end), start, context, context !== 'cue', context === 'body', source[range.start - 1]);
  }
  if (node.type === 'inlineCode') {
    return [{ type: 'code', value: node.value, start, end }];
  }
  if (node.type === 'html') {
    return [{ type: 'html', value: node.value, start, end }];
  }
  if (node.type === 'break') {
    return [{ type: 'break', start, end }];
  }
  if ((node.type === 'link' || node.type === 'image') && 'children' in node) {
    const automatic = node.type === 'link' && source.slice(range.start, range.end).startsWith('<');
    const children = automatic
      ? node.children.flatMap((child) => basicNodeNoCustom(child, source, offsets, base))
      : groupCrossNodes(basicChildren(node.children, source, offsets, base, context), source, base, context);
    return [{
      type: node.type,
      url: node.url,
      ...(node.title === null ? {} : { title: node.title }),
      children,
      start,
      end,
    }];
  }
  if (node.type === 'emphasis' || node.type === 'strong' || node.type === 'delete') {
    const children = groupCrossNodes(basicChildren(node.children, source, offsets, base, context), source, base, context);
    return [{ type: node.type === 'delete' ? 'emphasis' : node.type, children, start, end }];
  }
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.flatMap((child) => basicNode(child, source, offsets, base, context));
  }
  return [{ type: 'text', value: 'value' in node && typeof node.value === 'string' ? node.value : '', start, end }];
}


function plainSlice(source: string, start: number, end: number, base: number, context: 'body' | 'reference' | 'cue'): Inline[] {
  if (start >= end) return [];
  return decodeText(source.slice(start - base, end - base), start, context);
}

function groupCrossNodes(nodes: Inline[], source: string, base: number, context: 'body' | 'reference' | 'cue'): Inline[] {
  const result: Inline[] = [];
  let index = 0;
  while (index < nodes.length) {
    const openingNode = nodes[index];
    if (openingNode?.type !== 'text') {
      result.push(openingNode);
      index += 1;
      continue;
    }
    const openingSource = source.slice(openingNode.start - base, openingNode.end - base);
    let found: { open: number; close: number; kind: 'song' | 'spoken' | 'action' | 'cue'; closeChar: string } | undefined;
    for (let cursor = 0; cursor < openingSource.length && !found; cursor += 1) {
      const char = openingSource[cursor] ?? '';
      if (isEscaped(openingSource, cursor)) continue;
      let kind: 'song' | 'spoken' | 'action' | 'cue' | undefined;
      let closeChar = '';
      if (char === '{' && context !== 'cue') {
        kind = 'action';
        closeChar = '}';
      } else if (char === '^' && context !== 'cue' && isDelimiter(openingSource, cursor, '^')) {
        kind = 'cue';
        closeChar = '^';
      } else if ((char === '$' || char === '+') && context === 'body' && isDelimiter(openingSource, cursor, char)) {
        kind = char === '$' ? 'song' : 'spoken';
        closeChar = char;
      }
      if (!kind) continue;
      const absOpen = openingNode.start + cursor;
      for (let nodeIndex = index; nodeIndex < nodes.length && !found; nodeIndex += 1) {
        const candidate = nodes[nodeIndex];
        if (candidate.type !== 'text') continue;
        const raw = source.slice(candidate.start - base, candidate.end - base);
        const begin = nodeIndex === index ? cursor + 1 : 0;
        for (let position = begin; position < raw.length; position += 1) {
          if (raw[position] !== closeChar || isEscaped(raw, position)) continue;
          if ((kind === 'cue' || kind === 'song' || kind === 'spoken') && !isDelimiter(raw, position, closeChar)) continue;
          const absClose = candidate.start + position;
          if (absClose <= absOpen + 1) continue;
          if (kind !== 'action' && (/[ \t]/u.test(source[absOpen + 1 - base]) || /[ \t]/u.test(source[absClose - 1 - base]))) continue;
          found = { open: absOpen, close: absClose, kind, closeChar };
          break;
        }
      }
    }
    if (!found) {
      result.push(openingNode);
      index += 1;
      continue;
    }
    const first = nodes[index];
    const closingIndex = nodes.findIndex((candidate, candidateIndex) => candidateIndex >= index && candidate.type === 'text' && found && found.close >= candidate.start && found.close < candidate.end);
    if (closingIndex < index) {
      result.push(openingNode);
      index += 1;
      continue;
    }
    result.push(...plainSlice(source, first.start, found.open, base, context));
    const inner: Inline[] = [];
    const firstInnerStart = found.open + 1;
    const firstInnerEnd = Math.min(first.end, found.close);
    inner.push(...scanText(source.slice(firstInnerStart - base, firstInnerEnd - base), firstInnerStart, context, false, false));
    for (let middle = index + 1; middle < closingIndex; middle += 1) inner.push(nodes[middle]!);
    const closeNode = nodes[closingIndex]!;
    if (closingIndex !== index) inner.push(...scanText(source.slice(closeNode.start - base, found.close - base), closeNode.start, context, false, false));
    const spanEnd = found.close + 1;
    let custom: Inline;
    if (found.kind === 'action') custom = { type: 'action', children: flattenNestedModes(inner, source, base), start: found.open, end: spanEnd };
    else if (found.kind === 'cue') custom = { type: 'cue', value: source.slice(firstInnerStart - base, found.close - base), children: parseCue(source.slice(firstInnerStart - base, found.close - base), firstInnerStart), start: found.open, end: spanEnd };
    else custom = { type: found.kind, children: flattenNestedModes(inner, source, base), start: found.open, end: spanEnd };
    result.push(custom);
    result.push(...plainSlice(source, spanEnd, closeNode.end, base, context));
    index = closingIndex + 1;
  }
  return result;
}

function flattenNestedModes(nodes: Inline[], source: string, base: number): Inline[] {
  let changed = false;
  const output: Inline[] = [];
  for (const node of nodes) {
    if (node.type === 'song' || node.type === 'spoken') {
      changed = true;
      const openEnd = node.start + 1;
      const closeStart = Math.max(openEnd, node.end - 1);
      output.push({ type: 'text', value: source.slice(node.start - base, openEnd - base), start: node.start, end: openEnd });
      output.push(...flattenNestedModes(node.children ?? [], source, base));
      output.push({ type: 'text', value: source.slice(closeStart - base, node.end - base), start: closeStart, end: node.end });
      continue;
    }
    if (node.children && (node.type === 'emphasis' || node.type === 'strong' || node.type === 'link' || node.type === 'image' || node.type === 'action')) {
      const children = flattenNestedModes(node.children, source, base);
      if (children !== node.children) {
        changed = true;
        output.push({ ...node, children });
        continue;
      }
    }
    output.push(node);
  }
  return changed ? mergeAdjacentText(output) : nodes;
}

function isMarkdownInert(text: string): boolean {
  if (!text) return true;
  const first = text.charCodeAt(0);
  const last = text.charCodeAt(text.length - 1);
  if (first === 32 || last === 32 || first === 35) return false;
  return !markdownSyntax.test(text);
}

function decodePlainText(raw: string, offset: number): Inline[] | undefined {
  if (markdownSyntax.test(raw)) return undefined;
  let start = 0;
  while (raw[start] === ' ') start += 1;
  let end = raw.length;
  while (end > start && raw[end - 1] === ' ') end -= 1;
  if (start === end || (start === 0 && end === raw.length) || start >= 4) {
    return [{ type: 'text', value: raw, start: offset, end: offset + raw.length }];
  }
  const content = raw.slice(start, end);
  if (markdownBlockStart.test(content)) {
    return [{ type: 'text', value: raw, start: offset, end: offset + raw.length }];
  }
  const nodes: Inline[] = [];
  if (start > 0) nodes.push({ type: 'text', value: raw.slice(0, start), start: offset, end: offset + start });
  nodes.push({ type: 'text', value: content, start: offset + start, end: offset + end });
  if (end < raw.length) nodes.push({ type: 'text', value: raw.slice(end), start: offset + end, end: offset + raw.length });
  return nodes;
}

function decodeText(raw: string, offset: number, context: 'body' | 'reference' | 'cue'): Inline[] {
  if (!raw) return [];
  const plain = decodePlainText(raw, offset);
  if (plain) return plain;
  const root = markdownRoot(raw);
  const offsets = lineOffsets(raw);
  const paragraph = root.children.find((child) => child.type === 'paragraph');
  if (!paragraph) return [{ type: 'text', value: raw, start: offset, end: offset + raw.length }];
  const nodes = paragraph.children.flatMap((child) => basicNodeNoCustom(child, raw, offsets, offset));
  const paragraphRange = nodeRange(raw, offsets, paragraph);
  const firstChildRange = paragraph.children.length > 0 ? nodeRange(raw, offsets, paragraph.children[0]) : paragraphRange;
  const lastChildRange = paragraph.children.length > 0 ? nodeRange(raw, offsets, paragraph.children[paragraph.children.length - 1]!) : paragraphRange;
  if (firstChildRange.start > 0) nodes.unshift({ type: 'text', value: raw.slice(0, firstChildRange.start), start: offset, end: offset + firstChildRange.start });
  if (lastChildRange.end < raw.length) nodes.push({ type: 'text', value: raw.slice(lastChildRange.end), start: offset + lastChildRange.end, end: offset + raw.length });
  if (context !== 'body') return nodes;
  return nodes;
}

function basicNodeNoCustom(node: PhrasingContent, source: string, offsets: number[], base: number): Inline[] {
  const range = nodeRange(source, offsets, node);
  const start = base + range.start;
  const end = base + range.end;
  if (node.type === 'text') return [{ type: 'text', value: node.value, start, end }];
  if (node.type === 'inlineCode') return [{ type: 'code', value: node.value, start, end }];
  if (node.type === 'html') return [{ type: 'html', value: node.value, start, end }];
  if (node.type === 'break') return [{ type: 'break', start, end }];
  if ((node.type === 'link' || node.type === 'image') && 'children' in node) {
    return [{ type: node.type, url: node.url, ...(node.title === null ? {} : { title: node.title }), children: node.children.flatMap((child) => basicNodeNoCustom(child, source, offsets, base)), start, end }];
  }
  if (node.type === 'emphasis' || node.type === 'strong' || node.type === 'delete') {
    return [{ type: node.type === 'delete' ? 'emphasis' : node.type, children: node.children.flatMap((child) => basicNodeNoCustom(child, source, offsets, base)), start, end }];
  }
  return [{ type: 'text', value: '', start, end }];
}

function findClosing(text: string, start: number, delimiter: string): number {
  for (let index = start; index < text.length; index += 1) {
    if (text[index] !== delimiter || isEscaped(text, index)) continue;
    let runEnd = index + 1;
    while (text[runEnd] === delimiter) runEnd += 1;
    if (runEnd === index + 1) return index;
    index = runEnd - 1;
  }
  return -1;
}


function findActionClosing(text: string, start: number, delimiter: string): number {
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '^' && isDelimiter(text, index, '^') && !isEscaped(text, index)) {
      const cueEnd = findClosing(text, index + 1, '^');
      if (cueEnd > index + 1 && !/[ \t]/u.test(text[index + 1] ?? '') && !/[ \t]/u.test(text[cueEnd - 1] ?? '')) {
        index = cueEnd;
        continue;
      }
    }
    if (text[index] === delimiter && !isEscaped(text, index)) return index;
  }
  return -1;
}

function findModeClosing(text: string, start: number, delimiter: string): number {
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '\\' && index + 1 < text.length && escapedPunctuation.test(text[index + 1] ?? '')) {
      index += 1;
      continue;
    }
    if (text[index] === '^' && isDelimiter(text, index, '^')) {
      const cueEnd = findClosing(text, index + 1, '^');
      if (cueEnd > index + 1 && !/[ \t]/u.test(text[index + 1] ?? '') && !/[ \t]/u.test(text[cueEnd - 1] ?? '')) {
        index = cueEnd;
        continue;
      }
    }
    if (text[index] === '{' && !isEscaped(text, index)) {
      const actionEnd = findActionClosing(text, index + 1, '}');
      if (actionEnd >= index + 1) {
        index = actionEnd;
        continue;
      }
    }
    if (isCommentStart(text, index)) return -1;
    if (text[index] === delimiter && isDelimiter(text, index, delimiter)) {
      const runEnd = index + 1;
      if (runEnd === text.length || text[runEnd] !== delimiter) return index;
    }
  }
  return -1;
}

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) count += 1;
  return count % 2 === 1;
}

function isDelimiter(text: string, index: number, char: string): boolean {
  return text[index] === char && text[index - 1] !== char && text[index + 1] !== char;
}

function isCommentStart(text: string, index: number, previousChar?: string): boolean {
  const previous = index === 0 ? previousChar : text[index - 1];
  return text[index] === '%' && (previous === undefined || /[\s\p{Zs}]/u.test(previous));
}

function textNode(raw: string, start: number, context: 'body' | 'reference' | 'cue'): Inline[] {
  const decoded = decodeText(raw, start, context);
  return decoded;
}

function scanText(text: string, offset: number, context: 'body' | 'reference' | 'cue', allowActions = context !== 'cue', allowModes = context === 'body', previousChar?: string): Inline[] {
  const hasComment = text.includes('%');
  const hasCue = context !== 'cue' && text.includes('^');
  const hasAction = allowActions && text.includes('{');
  const hasModes = allowModes && (text.includes('$') || text.includes('+'));
  if (!hasComment && !hasCue && !hasAction && !hasModes) return textNode(text, offset, context);
  const output: Inline[] = [];
  let cursor = 0;
  let plainStart = 0;
  const flush = (end: number): void => {
    if (end > plainStart) output.push(...textNode(text.slice(plainStart, end), offset + plainStart, context));
  };
  while (cursor < text.length) {
    if (text[cursor] === '\\' && cursor + 1 < text.length && escapedPunctuation.test(text[cursor + 1] ?? '')) {
      cursor += 2;
      continue;
    }
    if (isCommentStart(text, cursor, previousChar)) {
      flush(cursor);
      const lineEnd = text.indexOf('\n', cursor);
      const crEnd = text.indexOf('\r', cursor);
      const end = [lineEnd, crEnd].filter((value) => value >= 0).reduce((a, b) => Math.min(a, b), text.length);
      output.push({ type: 'comment', value: text.slice(cursor, end), start: offset + cursor, end: offset + end });
      cursor = end;
      plainStart = end;
      continue;
    }
    if (context !== 'cue' && text[cursor] === '^' && isDelimiter(text, cursor, '^')) {
      const end = findClosing(text, cursor + 1, '^');
      if (end > cursor + 1 && !/[ \t]/u.test(text[cursor + 1] ?? '') && !/[ \t]/u.test(text[end - 1] ?? '')) {
        flush(cursor);
        const raw = text.slice(cursor + 1, end);
        output.push({ type: 'cue', value: raw, children: parseCue(raw, offset + cursor + 1), start: offset + cursor, end: offset + end + 1 });
        cursor = end + 1;
        plainStart = cursor;
        continue;
      }
    }
    if (allowActions && text[cursor] === '{' && !isEscaped(text, cursor)) {
      const end = findActionClosing(text, cursor + 1, '}');
      if (end >= cursor + 1) {
        flush(cursor);
        const raw = text.slice(cursor + 1, end);
        output.push({ type: 'action', children: scanText(raw, offset + cursor + 1, context, false, false), start: offset + cursor, end: offset + end + 1 });
        cursor = end + 1;
        plainStart = cursor;
        continue;
      }
    }
    if (allowModes && (text[cursor] === '$' || text[cursor] === '+') && isDelimiter(text, cursor, text[cursor] ?? '')) {
      const delimiter = text[cursor] ?? '';
      const end = findModeClosing(text, cursor + 1, delimiter);
      if (end > cursor + 1 && !/[ \t]/u.test(text[cursor + 1] ?? '') && !/[ \t]/u.test(text[end - 1] ?? '') && isDelimiter(text, end, delimiter)) {
        flush(cursor);
        const raw = text.slice(cursor + 1, end);
        output.push({ type: delimiter === '$' ? 'song' : 'spoken', children: scanText(raw, offset + cursor + 1, context, true, false), start: offset + cursor, end: offset + end + 1 });
        cursor = end + 1;
        plainStart = cursor;
        continue;
      }
    }
    cursor += 1;
  }
  flush(text.length);
  return output;
}

function protectedRanges(source: string, offsets: number[], root: Root): Range[] {
  const ranges: Range[] = [];
  const visit = (node: object): void => {
    const typed = node as { type?: string; children?: object[] };
    if (typed.type === 'inlineCode' || typed.type === 'code' || typed.type === 'html') {
      ranges.push(nodeRange(source, offsets, node));
      return;
    }
    if ((typed.type === 'link' || typed.type === 'image') && typed.children) {
      const range = nodeRange(source, offsets, node);
      const raw = source.slice(range.start, range.end);
      if (raw.startsWith('<')) ranges.push(range);
      else {
        const childEnds = typed.children.map((child) => nodeRange(source, offsets, child).end);
        const targetStart = childEnds.length > 0 ? Math.max(...childEnds) : range.start;
        if (targetStart < range.end) ranges.push({ start: targetStart, end: range.end });
      }
    }
    for (const child of typed.children ?? []) visit(child);
  };
  for (const child of root.children) visit(child);
  return ranges;
}

function cueRanges(source: string, context: 'body' | 'reference' | 'cue', protectedSpans: Range[]): Range[] {
  if (context === 'cue') return [];
  const ranges: Range[] = [];
  for (let index = 0; index < source.length; index += 1) {
    if (protectedSpans.some((range) => index >= range.start && index < range.end)) continue;
    if (source[index] !== '^' || !isDelimiter(source, index, '^') || isEscaped(source, index)) continue;
    const end = findClosing(source, index + 1, '^');
    if (end > index + 1 && !/[ \t]/u.test(source[index + 1] ?? '') && !/[ \t]/u.test(source[end - 1] ?? '')) {
      ranges.push({ start: index, end: end + 1 });
      index = end;
    }
  }
  return ranges;
}

function mergeAdjacentText(nodes: Inline[]): Inline[] {
  const output: Inline[] = [];
  for (const node of nodes) {
    const previous = output.at(-1);
    if (previous?.type === 'text' && node.type === 'text' && previous.end === node.start) {
      previous.value = `${previous.value ?? ''}${node.value ?? ''}`;
      previous.end = node.end;
    } else output.push(node);
  }
  return output;
}

function parseInlineMarkdown(text: string, offset: number, context: 'body' | 'reference' | 'cue', parsedRoot?: Root, parsedOffsets?: number[]): Inline[] {
  if (isMarkdownInert(text)) return mergeAdjacentText(groupCrossNodes(scanText(text, offset, context, context !== 'cue', context === 'body'), text, offset, context));
  const root = parsedRoot ?? markdownRoot(text);
  const offsets = parsedOffsets ?? lineOffsets(text);
  const result: Inline[] = [];
  for (const child of root.children) {
    if (child.type === 'paragraph' || child.type === 'heading') result.push(...basicChildren(child.children, text, offsets, offset, context));
    else if (child.type === 'code' || child.type === 'html') {
      const range = nodeRange(text, offsets, child);
      result.push({ type: child.type, value: child.value, start: offset + range.start, end: offset + range.end });
    } else if ('position' in child) {
      const range = nodeRange(text, offsets, child);
      result.push(...scanText(text.slice(range.start, range.end), offset + range.start, context));
    }
  }
  return mergeAdjacentText(groupCrossNodes(result, text, offset, context));
}

export function parseInline(text: string, offset: number, context: 'body' | 'reference' | 'cue' = 'body'): Inline[] {
  if (!text.includes('%')) return parseInlineMarkdown(text, offset, context);
  const offsets = lineOffsets(text);
  const root = markdownRoot(text);
  const protectedSpans = protectedRanges(text, offsets, root);
  const cues = cueRanges(text, context, protectedSpans);
  for (let index = 0; index < text.length; index += 1) {
    if (protectedSpans.some((range) => index >= range.start && index < range.end)) continue;
    const cue = cues.find((range) => index >= range.start && index < range.end);
    if (cue) {
      index = cue.end - 1;
      continue;
    }
    if (!isCommentStart(text, index) || isEscaped(text, index)) continue;
    const lineEnd = text.indexOf('\n', index);
    const crEnd = text.indexOf('\r', index);
    const end = [lineEnd, crEnd].filter((value) => value >= 0).reduce((a, b) => Math.min(a, b), text.length);
    let whitespaceStart = index;
    while (whitespaceStart > 0 && (text[whitespaceStart - 1] === ' ' || text[whitespaceStart - 1] === '\t')) whitespaceStart -= 1;
    const hardBreak = index - whitespaceStart >= 2 && text.slice(0, whitespaceStart).trim().length > 0;
    return [
      ...parseInlineMarkdown(text.slice(0, hardBreak ? whitespaceStart : index), offset, context),
      ...(hardBreak ? [{ type: 'break' as const, start: offset + whitespaceStart, end: offset + index }] : []),
      { type: 'comment', value: text.slice(index, end), start: offset + index, end: offset + end },
      ...parseInline(text.slice(end), offset + end, context),
    ];
  }
  return parseInlineMarkdown(text, offset, context, root, offsets);
}

export function parseCue(raw: string, offset: number, diagnostics?: Diagnostic[]): Inline[] {
  if (!/(?:^|\r\n|\r|\n)%%[ \t]*(?=\r\n|\r|\n|$)/u.test(raw)) return parseInline(raw, offset, 'cue');
  const lines: Range[] = [];
  const cueOffsets = lineOffsets(raw);
  const protectedSpans = protectedRanges(raw, cueOffsets, markdownRoot(raw));
  const protectedLine = (line: Range): boolean => protectedSpans.some((range) => line.start >= range.start && line.start < range.end);
  let start = 0;
  for (let index = 0; index < raw.length;) {
    if (raw[index] === '\r' || raw[index] === '\n') {
      const contentEnd = index;
      if (raw[index] === '\r' && raw[index + 1] === '\n') index += 2;
      else index += 1;
      lines.push({ start, end: index });
      if (contentEnd < start) return parseInline(raw, offset, 'cue');
      start = index;
    } else index += 1;
  }
  if (start < raw.length) lines.push({ start, end: raw.length });
  const nodes: Inline[] = [];
  let cursor = 0;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const opening = lines[lineIndex]!;
    const openingContent = raw.slice(opening.start, opening.end).replace(/[\r\n]+$/u, '');
    if (protectedLine(opening) || !/^%%[ \t]*$/u.test(openingContent)) continue;
    let closingIndex = lineIndex + 1;
    while (closingIndex < lines.length && (protectedLine(lines[closingIndex]!) || !/^%%[ \t]*$/u.test(raw.slice(lines[closingIndex]!.start, lines[closingIndex]!.end).replace(/[\r\n]+$/u, '')))) closingIndex += 1;
    if (closingIndex >= lines.length) {
      diagnostics?.push(withMessage({ code: 'UNCLOSED_COMMENT_BLOCK', severity: 'warning', start: offset + opening.start, end: offset + opening.end, context: 'cue' }));
      nodes.push(...parseInline(raw.slice(cursor, opening.start), offset + cursor, 'cue'));
      nodes.push({ type: 'text', value: raw.slice(opening.start, opening.end), start: offset + opening.start, end: offset + opening.end });
      cursor = opening.end;
      continue;
    }
    const closing = lines[closingIndex]!;
    nodes.push(...parseInline(raw.slice(cursor, opening.start), offset + cursor, 'cue'));
    nodes.push({ type: 'comment', value: raw.slice(opening.start, closing.end), start: offset + opening.start, end: offset + closing.end });
    cursor = closing.end;
    lineIndex = closingIndex;
  }
  nodes.push(...parseInline(raw.slice(cursor), offset + cursor, 'cue'));
  return nodes;
}
