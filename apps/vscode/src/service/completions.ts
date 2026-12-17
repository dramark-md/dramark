import type {
  CompletionCandidate,
  CompletionResult,
  FrontmatterKeySchema,
  Snapshot,
  Span,
  YamlNode,
} from '../contracts.js';
import { escapeCharacterName, lineInfoAtOffset } from '../libdramark/index.js';
import type { PluginContribution } from './diagnostics.js';

type LineInfo = ReturnType<typeof lineInfoAtOffset>;

const baseFrontmatterKeys: readonly FrontmatterKeySchema[] = [
  { path: [], keys: ['meta'] },
  { path: ['meta'], keys: ['title', 'author', 'locale', 'version'] },
];

// This exclusion list applies to speaker declarations. List items and quotes
// can still contain inline pairs, and link labels differ from link targets.
const protectedBlockTypes = new Set([
  'frontmatter',
  'code',
  'html',
  'list',
  'blockquote',
  'comment',
  'cue',
]);

interface YamlLine {
  readonly start: number;
  readonly contentEnd: number;
  readonly text: string;
}

interface ParsedYamlBasics {
  readonly indent: number;
  readonly blank: boolean;
  readonly commentOnly: boolean;
  readonly dash: boolean;
  readonly contentStart: number;
  readonly contentText: string;
}

interface MapFrame {
  readonly type: 'map';
  readonly indent: number;
  readonly path: readonly string[];
  readonly keys: Set<string>;
  lastKey: string | undefined;
}

interface SeqFrame {
  readonly type: 'seq';
  readonly indent: number;
  readonly itemPath: readonly string[];
}

type Frame = MapFrame | SeqFrame;

interface ScannerState {
  blockScalarIndent: number | undefined;
}

interface BodyRange {
  readonly start: number;
  readonly end: number;
}

function pathEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function splitYamlLines(source: string, contentStart: number, contentEnd: number): YamlLine[] {
  const lines: YamlLine[] = [];
  let index = contentStart;
  while (index < contentEnd) {
    const start = index;
    let cursor = index;
    while (cursor < contentEnd && source[cursor] !== '\r' && source[cursor] !== '\n') cursor += 1;
    const lineContentEnd = cursor;
    if (cursor < contentEnd) {
      if (source[cursor] === '\r' && source[cursor + 1] === '\n' && cursor + 1 < contentEnd) cursor += 2;
      else cursor += 1;
    }
    lines.push({ start, contentEnd: lineContentEnd, text: source.slice(start, lineContentEnd) });
    index = cursor;
  }
  return lines;
}

function parseYamlLineBasics(text: string): ParsedYamlBasics {
  let indent = 0;
  while (indent < text.length && (text[indent] === ' ' || text[indent] === '\t')) indent += 1;
  if (indent >= text.length) {
    return { indent, blank: true, commentOnly: false, dash: false, contentStart: indent, contentText: '' };
  }
  if (text[indent] === '#') {
    return { indent, blank: false, commentOnly: true, dash: false, contentStart: indent, contentText: text.slice(indent) };
  }
  if (text[indent] === '-' && (indent + 1 >= text.length || text[indent + 1] === ' ' || text[indent + 1] === '\t')) {
    let contentStart = indent + 1;
    while (contentStart < text.length && (text[contentStart] === ' ' || text[contentStart] === '\t')) contentStart += 1;
    const contentText = text.slice(contentStart);
    return {
      indent,
      blank: false,
      commentOnly: contentText.startsWith('#'),
      dash: true,
      contentStart,
      contentText,
    };
  }
  return {
    indent,
    blank: false,
    commentOnly: false,
    dash: false,
    contentStart: indent,
    contentText: text.slice(indent),
  };
}

function normalizeYamlKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed[0] === "'" && trimmed[trimmed.length - 1] === "'") {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed.length >= 2 && trimmed[0] === '"' && trimmed[trimmed.length - 1] === '"') {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function findColonDelimiter(text: string, start: number): number {
  let quote: '"' | "'" | undefined;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]!;
    if (quote === "'") {
      if (character === "'") {
        if (text[index + 1] === "'") {
          index += 1;
          continue;
        }
        quote = undefined;
      }
      continue;
    }
    if (quote === '"') {
      if (character === '\\') {
        index += 1;
        continue;
      }
      if (character === '"') quote = undefined;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '#' && (index === start || /\s/.test(text[index - 1] ?? ''))) return -1;
    if (character === ':' && (index + 1 === text.length || /\s/.test(text[index + 1] ?? ''))) return index;
  }
  return -1;
}

function findCommentStart(text: string, start: number): number {
  let quote: '"' | "'" | undefined;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]!;
    if (quote === "'") {
      if (character === "'") {
        if (text[index + 1] === "'") {
          index += 1;
          continue;
        }
        quote = undefined;
      }
      continue;
    }
    if (quote === '"') {
      if (character === '\\') {
        index += 1;
        continue;
      }
      if (character === '"') quote = undefined;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '#' && (index === start || /\s/.test(text[index - 1] ?? ''))) return index;
  }
  return -1;
}

function isValueEmpty(valueText: string): boolean {
  return valueText.length === 0 || valueText.startsWith('#');
}

function isBlockScalarValue(valueText: string): boolean {
  return /^[|>](?:[+-]|[0-9]+)?(?:[+-])?(?:\s+#.*)?$/.test(valueText);
}

function rootFrame(): MapFrame {
  return { type: 'map', indent: 0, path: [], keys: new Set(), lastKey: undefined };
}

function processLineForStack(text: string, stack: Frame[], state: ScannerState): void {
  const basic = parseYamlLineBasics(text);
  if (basic.blank) return;
  if (state.blockScalarIndent !== undefined) {
    if (basic.indent > state.blockScalarIndent) return;
    state.blockScalarIndent = undefined;
  }
  if (basic.commentOnly) return;

  if (basic.dash) {
    const indent = basic.indent;
    while (stack.length > 1) {
      const top = stack[stack.length - 1]!;
      if (top.type === 'map' && top.indent > indent) {
        stack.pop();
        continue;
      }
      if (top.type === 'seq' && top.indent >= indent) {
        stack.pop();
        continue;
      }
      break;
    }
    let parent: MapFrame | undefined;
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      const frame = stack[index]!;
      if (frame.type === 'map' && frame.indent <= indent) {
        parent = frame;
        break;
      }
    }
    const itemPath: string[] = parent
      ? [...parent.path, ...(parent.lastKey !== undefined ? [parent.lastKey] : []), '[]']
      : ['[]'];
    if (basic.contentStart >= text.length || basic.contentText.length === 0) {
      stack.push({ type: 'seq', indent, itemPath });
      return;
    }
    const contentCol = basic.contentStart;
    const colon = findColonDelimiter(text, contentCol);
    if (colon >= 0) {
      const key = normalizeYamlKey(text.slice(contentCol, colon));
      if (key.length > 0) {
        const frame: MapFrame = { type: 'map', indent: contentCol, path: itemPath, keys: new Set(), lastKey: undefined };
        stack.push(frame);
        frame.keys.add(key);
        const valueText = text.slice(colon + 1).trim();
        if (isValueEmpty(valueText)) frame.lastKey = key;
        else if (isBlockScalarValue(valueText)) {
          state.blockScalarIndent = contentCol;
          frame.lastKey = undefined;
        } else frame.lastKey = undefined;
      }
    }
    return;
  }

  const indent = basic.indent;
  while (stack.length > 1) {
    const top = stack[stack.length - 1]!;
    if (top.type === 'seq') {
      if (top.indent >= indent) {
        stack.pop();
        continue;
      }
      break;
    }
    if (top.type === 'map' && top.indent > indent) {
      stack.pop();
      continue;
    }
    break;
  }
  const colon = findColonDelimiter(text, basic.contentStart);
  if (colon < 0) return;
  const key = normalizeYamlKey(text.slice(basic.contentStart, colon));
  if (key.length === 0) return;
  const top = stack[stack.length - 1]!;
  let frame: MapFrame;
  if (top.type === 'seq' && indent > top.indent) {
    frame = { type: 'map', indent, path: top.itemPath, keys: new Set(), lastKey: undefined };
    stack.push(frame);
  } else if (top.type === 'map') {
    if (top.indent === indent) {
      frame = top;
    } else if (top.indent < indent) {
      const childPath = top.lastKey !== undefined ? [...top.path, top.lastKey] : [...top.path];
      frame = { type: 'map', indent, path: childPath, keys: new Set(), lastKey: undefined };
      top.lastKey = undefined;
      stack.push(frame);
    } else {
      frame = top;
    }
  } else {
    frame = { type: 'map', indent, path: ['[]'], keys: new Set(), lastKey: undefined };
    stack.push(frame);
  }
  frame.keys.add(key);
  const valueText = text.slice(colon + 1).trim();
  if (isValueEmpty(valueText)) frame.lastKey = key;
  else if (isBlockScalarValue(valueText)) {
    state.blockScalarIndent = indent;
    frame.lastKey = undefined;
  } else frame.lastKey = undefined;
}

interface IndentContext {
  readonly path: readonly string[];
  readonly keys: Set<string>;
  readonly mappingIndent: number;
}

function contextForIndent(stack: readonly Frame[], indent: number): IndentContext | undefined {
  let index = stack.length - 1;
  while (index > 0) {
    const frame = stack[index]!;
    if (frame.type === 'map' && frame.indent > indent) {
      index -= 1;
      continue;
    }
    if (frame.type === 'seq' && frame.indent >= indent) {
      index -= 1;
      continue;
    }
    break;
  }
  const frame = stack[index];
  if (!frame) return undefined;
  if (frame.type === 'seq') {
    return { path: frame.itemPath, keys: new Set(), mappingIndent: indent };
  }
  if (frame.indent === indent) {
    return { path: frame.path, keys: new Set(frame.keys), mappingIndent: indent };
  }
  if (frame.indent < indent) {
    if (frame.lastKey !== undefined) {
      return { path: [...frame.path, frame.lastKey], keys: new Set(), mappingIndent: indent };
    }
    return { path: frame.path, keys: new Set(), mappingIndent: indent };
  }
  return { path: frame.path, keys: new Set(), mappingIndent: indent };
}

function contextForDash(stack: readonly Frame[], indent: number): IndentContext | undefined {
  let index = stack.length - 1;
  while (index > 0) {
    const frame = stack[index]!;
    if (frame.type === 'map' && frame.indent > indent) {
      index -= 1;
      continue;
    }
    if (frame.type === 'seq' && frame.indent >= indent) {
      index -= 1;
      continue;
    }
    break;
  }
  const frame = stack[index];
  if (!frame) return undefined;
  if (frame.type === 'map') {
    const itemPath = [...frame.path, ...(frame.lastKey !== undefined ? [frame.lastKey] : []), '[]'];
    return { path: itemPath, keys: new Set(), mappingIndent: indent };
  }
  return { path: [...frame.itemPath, '[]'], keys: new Set(), mappingIndent: indent };
}

function collectForwardKeys(lines: readonly YamlLine[], startIndex: number, mappingIndent: number): Set<string> {
  const keys = new Set<string>();
  for (let index = startIndex; index < lines.length; index += 1) {
    const text = lines[index]!.text;
    const basic = parseYamlLineBasics(text);
    if (basic.blank) continue;
    if (basic.indent < mappingIndent) break;
    if (basic.commentOnly) continue;
    if (basic.dash) continue;
    if (basic.indent > mappingIndent) continue;
    const colon = findColonDelimiter(text, basic.contentStart);
    if (colon < 0) continue;
    const key = normalizeYamlKey(text.slice(basic.contentStart, colon));
    if (key.length > 0) keys.add(key);
  }
  return keys;
}

function lookupAstKeys(
  root: YamlNode | undefined,
  path: readonly string[],
  targetOffset: number,
  isNewItem: boolean,
): readonly string[] {
  if (!root) return [];
  let node: YamlNode = root;
  for (const segment of path) {
    if (segment === '[]') {
      if (node.kind !== 'seq' || isNewItem || node.items.length === 0) return [];
      let chosen: YamlNode | undefined;
      for (const item of node.items) {
        if (item.span.start <= targetOffset && targetOffset <= item.span.end) {
          chosen = item;
          break;
        }
      }
      if (!chosen) {
        for (const item of node.items) {
          if (item.span.start <= targetOffset) chosen = item;
          else break;
        }
      }
      if (!chosen) return [];
      node = chosen;
      continue;
    }
    if (node.kind !== 'map') return [];
    const entry = node.entries.find((candidate) => candidate.key === segment);
    if (!entry) return [];
    node = entry.value;
  }
  if (node.kind !== 'map') return [];
  return node.entries.map((entry) => entry.key);
}

function buildYamlResult(
  contributions: readonly PluginContribution[],
  path: readonly string[],
  existing: ReadonlySet<string>,
  prefix: string,
  span: Span,
  colonFollows: boolean,
  leadingSpace = false,
): CompletionResult {
  const items: CompletionCandidate[] = [];
  const seen = new Set<string>();
  const consider = (key: string, source: CompletionCandidate['source']): void => {
    if (existing.has(key)) return;
    if (!key.startsWith(prefix)) return;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      name: key,
      insertText: colonFollows ? key : `${leadingSpace ? ' ' : ''}${key}: `,
      kind: 'yaml-key',
      source,
    });
  };
  for (const schema of baseFrontmatterKeys) {
    if (!pathEqual(schema.path, path)) continue;
    for (const key of schema.keys) consider(key, 'base');
  }
  for (const contribution of contributions) {
    for (const schema of contribution.analysis.frontmatterKeys) {
      if (!pathEqual(schema.path, path)) continue;
      for (const key of schema.keys) consider(key, contribution.plugin.source);
    }
  }
  return { span, items };
}

function computeYamlCompletions(
  snapshot: Snapshot,
  contributions: readonly PluginContribution[],
  offset: number,
  line: LineInfo,
): CompletionResult | undefined {
  if (offset > line.contentEnd) return undefined;
  const source = snapshot.source;
  const frontmatter = snapshot.model.frontmatter;
  if (!frontmatter) return undefined;
  const rawLines = splitYamlLines(source, frontmatter.contentSpan.start, frontmatter.contentSpan.end);
  const targetIndex = rawLines.findIndex((candidate) => candidate.start === line.start);
  if (targetIndex < 0) return undefined;
  const targetLine = rawLines[targetIndex]!;
  const cursorCol = offset - line.start;
  if (cursorCol < 0 || cursorCol > targetLine.text.length) return undefined;

  const stack: Frame[] = [rootFrame()];
  const state: ScannerState = { blockScalarIndent: undefined };
  for (let index = 0; index < targetIndex; index += 1) {
    processLineForStack(rawLines[index]!.text, stack, state);
  }

  const basic = parseYamlLineBasics(targetLine.text);
  if (basic.blank) {
    if (state.blockScalarIndent !== undefined && basic.indent > state.blockScalarIndent) return undefined;
    if (cursorCol < basic.indent) return undefined;
    const context = contextForIndent(stack, basic.indent);
    if (!context) return undefined;
    const existing = new Set(context.keys);
    for (const key of collectForwardKeys(rawLines, targetIndex + 1, context.mappingIndent)) existing.add(key);
    for (const key of lookupAstKeys(frontmatter.root, context.path, offset, false)) existing.add(key);
    return buildYamlResult(contributions, context.path, existing, '', { start: offset, end: offset }, false);
  }
  if (basic.commentOnly) return undefined;
  if (state.blockScalarIndent !== undefined && basic.indent > state.blockScalarIndent) return undefined;
  const commentStart = findCommentStart(targetLine.text, basic.contentStart);
  if (commentStart >= 0 && cursorCol > commentStart) return undefined;
  if (cursorCol < basic.contentStart) return undefined;

  let targetPath: readonly string[];
  let existing: Set<string>;
  let mappingIndent: number;
  const isNewItem = basic.dash;
  if (basic.dash) {
    const context = contextForDash(stack, basic.indent);
    if (!context) return undefined;
    targetPath = context.path;
    existing = new Set();
    mappingIndent = basic.contentStart;
  } else {
    const context = contextForIndent(stack, basic.indent);
    if (!context) return undefined;
    targetPath = context.path;
    existing = new Set(context.keys);
    mappingIndent = basic.indent;
  }

  const contentStart = basic.contentStart;
  const colonIndex = findColonDelimiter(targetLine.text, contentStart);
  let tokenStartRel: number;
  let tokenEndRel: number;
  let colonFollows = false;
  let leadingSpace = false;
  let currentKey: string | undefined;
  if (colonIndex >= 0) {
    if (cursorCol > colonIndex) return undefined;
    const prefixRaw = targetLine.text.slice(contentStart, colonIndex);
    tokenStartRel = contentStart;
    tokenEndRel = contentStart + prefixRaw.trimEnd().length;
    const keyText = normalizeYamlKey(prefixRaw);
    if (keyText.length > 0) currentKey = keyText;
    let scan = tokenEndRel;
    while (scan < targetLine.text.length && (targetLine.text[scan] === ' ' || targetLine.text[scan] === '\t')) scan += 1;
    colonFollows = targetLine.text[scan] === ':';
  } else {
    tokenStartRel = contentStart;
    let end = contentStart;
    while (end < targetLine.text.length) {
      const character = targetLine.text[end]!;
      if (character === ' ' || character === '\t' || character === ':') break;
      end += 1;
    }
    tokenEndRel = end;
    colonFollows = false;
    leadingSpace = basic.dash && basic.contentStart === basic.indent + 1 && basic.contentStart === targetLine.text.length;
  }

  if (currentKey !== undefined) existing.add(currentKey);
  for (const key of collectForwardKeys(rawLines, targetIndex + 1, mappingIndent)) existing.add(key);
  for (const key of lookupAstKeys(frontmatter.root, targetPath, offset, isNewItem)) existing.add(key);
  if (offset < line.start + tokenStartRel) return undefined;
  const prefix = source.slice(line.start + tokenStartRel, offset);
  return buildYamlResult(
    contributions,
    targetPath,
    existing,
    prefix,
    { start: line.start + tokenStartRel, end: line.start + tokenEndRel },
    colonFollows,
    leadingSpace,
  );
}

function isProtectedLine(snapshot: Snapshot, lineContentStart: number): boolean {
  const frontmatter = snapshot.model.frontmatter;
  if (frontmatter && lineContentStart >= frontmatter.span.start && lineContentStart < frontmatter.span.end) return true;
  for (const block of snapshot.result.blocks) {
    if (!protectedBlockTypes.has(block.type)) continue;
    if (block.type === 'comment' || block.type === 'cue') {
      if (block.start < lineContentStart && lineContentStart < block.end) return true;
      continue;
    }
    if (block.start <= lineContentStart && lineContentStart < block.end) return true;
  }
  return false;
}

function isEscapedAt(text: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashes += 1;
  return slashes % 2 === 1;
}

function scanBodyZones(lineText: string): {
  commentStart: number;
  cueRanges: readonly BodyRange[];
  moodRanges: readonly BodyRange[];
} {
  let commentStart = -1;
  const cueRanges: BodyRange[] = [];
  const moodRanges: BodyRange[] = [];
  let index = 0;
  while (index < lineText.length) {
    const character = lineText[index]!;
    if (character === '\\') {
      index += 2;
      continue;
    }
    if (character === '%' && (index === 0 || /[\s\p{Zs}]/u.test(lineText[index - 1] ?? ''))) {
      commentStart = index;
      break;
    }
    if (character === '^' && lineText[index + 1] !== '^' && lineText[index - 1] !== '^') {
      const close = lineText.indexOf('^', index + 1);
      if (close > index + 1 && !/[ \t]/.test(lineText[index + 1] ?? '') && !/[ \t]/.test(lineText[close - 1] ?? '')) {
        cueRanges.push({ start: index, end: close + 1 });
        index = close + 1;
        continue;
      }
    }
    if (character === '[') {
      const closeCharacter = ']';
      let close = index + 1;
      while (close < lineText.length && lineText[close] !== closeCharacter) {
        if (lineText[close] === '\\') close += 2;
        else close += 1;
      }
      if (close < lineText.length) {
        moodRanges.push({ start: index, end: close + 1 });
        index = close + 1;
        continue;
      }
      moodRanges.push({ start: index, end: lineText.length });
      break;
    }
    index += 1;
  }
  return { commentStart, cueRanges, moodRanges };
}

function computeBodyCompletions(
  snapshot: Snapshot,
  contributions: readonly PluginContribution[],
  offset: number,
  line: LineInfo,
): CompletionResult | undefined {
  const source = snapshot.source;
  if (offset < line.start || offset > line.contentEnd) return undefined;
  const lineContentStart = line.start === 0 && source.charCodeAt(0) === 0xfeff ? 1 : line.start;
  if (offset < lineContentStart) return undefined;
  const lineText = source.slice(lineContentStart, line.contentEnd);
  if (!lineText.startsWith('@') || lineText.startsWith('@@')) return undefined;
  if (isProtectedLine(snapshot, lineContentStart)) return undefined;

  const cursorRel = offset - lineContentStart;
  const zones = scanBodyZones(lineText);
  if (zones.commentStart >= 0 && cursorRel > zones.commentStart) return undefined;
  if (zones.cueRanges.some((range) => range.start < cursorRel)) return undefined;
  if (zones.moodRanges.some((range) => range.start < cursorRel)) return undefined;

  let latestAt = -1;
  for (let index = 0; index < cursorRel; index += 1) {
    if (lineText[index] === '@' && !isEscapedAt(lineText, index)) latestAt = index;
  }
  if (latestAt < 0) return undefined;

  const rawStart = latestAt + 1;
  let rawEnd = lineText.length;
  if (zones.commentStart >= rawStart) rawEnd = Math.min(rawEnd, zones.commentStart);
  for (const range of zones.cueRanges) {
    if (range.start >= rawStart) rawEnd = Math.min(rawEnd, range.start);
  }
  for (const range of zones.moodRanges) {
    if (range.start >= rawStart) rawEnd = Math.min(rawEnd, range.start);
  }
  let scan = rawStart;
  while (scan < rawEnd) {
    const character = lineText[scan]!;
    if (character === '\\') {
      scan += 2;
      continue;
    }
    if (character === '@' || character === '[') {
      rawEnd = Math.min(rawEnd, scan);
      break;
    }
    scan += 1;
  }
  const rawToken = lineText.slice(rawStart, rawEnd);
  const leadingWhitespace = rawToken.length - rawToken.trimStart().length;
  const tokenStartAbs = rawStart + leadingWhitespace + lineContentStart;
  let tokenEndAbs: number;
  if (rawToken.trim().length === 0) {
    tokenEndAbs = tokenStartAbs;
  } else {
    tokenEndAbs = rawStart + rawToken.trimEnd().length + lineContentStart;
  }
  if (offset < tokenStartAbs) return undefined;
  const prefix = source.slice(tokenStartAbs, offset);

  const items: CompletionCandidate[] = [];
  const seen = new Set<string>();
  const addCandidate = (candidate: CompletionCandidate): void => {
    if (candidate.name === prefix) return;
    if (!candidate.name.startsWith(prefix)) return;
    if (seen.has(candidate.name)) return;
    seen.add(candidate.name);
    items.push(candidate);
  };
  for (const name of snapshot.model.signatureNames) {
    const escaped = escapeCharacterName(name);
    if (escaped === undefined) continue;
    addCandidate({ name, insertText: escaped, kind: 'body', source: 'base' });
  }
  for (const contribution of contributions) {
    for (const candidate of contribution.analysis.completions) addCandidate(candidate);
  }
  return { span: { start: tokenStartAbs, end: tokenEndAbs }, items };
}

// TODO: Share cursor and selection context between pairing and smart punctuation.
// Choose useful edits for the current construct, independently of diagnostics.
// A song can contain $唱词$ and spoken dialogue can contain +念白+ even when
// REDUNDANT_MODE fires. Inside either inline span, allow actions and Cues but
// no more mode pairs. Inside actions, allow Cues but no nested actions.
// On a speaker declaration, offer only one [mood] pair after the last name.
// A trailing Cue is legal to type manually. Never pair inside a mood or Cue.
// Respect literal escapes, code, comments and link targets. Check the entire
// selection for wrapping. Skip an existing auto-inserted closer only when
// tracked by the editor, preserving literal runs and block markers like ++.
export function computeCompletions(
  snapshot: Snapshot,
  contributions: readonly PluginContribution[],
  offset: number,
): CompletionResult | undefined {
  if (!Number.isFinite(offset) || offset < 0 || offset > snapshot.source.length) return undefined;
  const source = snapshot.source;
  const line = lineInfoAtOffset(source, snapshot.model.lineStarts, offset);
  const frontmatter = snapshot.model.frontmatter;
  if (frontmatter) {
    const inYamlContent = line.start >= frontmatter.contentSpan.start && line.start < frontmatter.contentSpan.end;
    if (inYamlContent) return computeYamlCompletions(snapshot, contributions, offset, line);
  }
  return computeBodyCompletions(snapshot, contributions, offset, line);
}
