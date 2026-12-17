import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  type Range,
} from 'yaml';
import type {
  FrontmatterModel,
  MetaField,
  MetaInfo,
  ServiceDiagnostic,
  Span,
  YamlEntry,
  YamlMapNode,
  YamlNode,
  YamlScalarNode,
  YamlSeqNode,
} from '../contracts.js';
import type { ParseResult } from 'remark-dramark/v1';
import { translate } from '../i18n.js';
import { lineInfoAtOffset } from './lines.js';

const metaFields = new Set(['title', 'author', 'locale', 'version']);

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function rangeSpan(range: Range | null | undefined, rawLength: number, base: number, fallbackStart = 0): Span {
  const start = clamp(range?.[0] ?? fallbackStart, 0, rawLength);
  const end = Math.max(start, clamp(range?.[1] ?? start, 0, rawLength));
  return { start: base + start, end: base + end };
}

function scalarValue(value: unknown): string | number | boolean | null {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value.toString();
  return String(value);
}

function normalizeNode(ast: unknown, raw: string, base: number): YamlNode {
  const rawLength = raw.length;
  if (isScalar(ast)) {
    const span = rangeSpan(ast.range, rawLength, base);
    const scalar: YamlScalarNode = {
      kind: 'scalar',
      span,
      value: scalarValue(ast.value),
      raw: raw.slice(span.start - base, span.end - base),
    };
    return scalar;
  }
  if (isMap(ast)) {
    const span = rangeSpan(ast.range, rawLength, base);
    const entries: YamlEntry[] = [];
    for (const pair of ast.items) {
      if (!isPair(pair)) continue;
      const keyNode = normalizeNode(pair.key, raw, base);
      const keySpan = { start: keyNode.span.start, end: keyNode.span.end };
      const valueNode = pair.value === null
        ? {
            kind: 'scalar' as const,
            span: { start: keySpan.end, end: keySpan.end },
            value: null,
            raw: '',
          }
        : normalizeNode(pair.value, raw, base);
      const key = keyNode.kind === 'scalar'
        ? keyNode.value === null ? 'null' : String(keyNode.value)
        : raw.slice(keySpan.start - base, keySpan.end - base);
      entries.push({
        key,
        keySpan,
        span: { start: keySpan.start, end: valueNode.span.end },
        value: valueNode,
      });
    }
    const map: YamlMapNode = { kind: 'map', span, entries };
    return map;
  }
  if (isSeq(ast)) {
    const span = rangeSpan(ast.range, rawLength, base);
    const items = ast.items.map((item) => (
      item === null
        ? {
            kind: 'scalar' as const,
            span: { start: span.start, end: span.start },
            value: null,
            raw: '',
          }
        : normalizeNode(item, raw, base)
    ));
    const seq: YamlSeqNode = { kind: 'seq', span, items };
    return seq;
  }
  if (isAlias(ast)) {
    return { kind: 'unknown', span: rangeSpan(ast.range, rawLength, base) };
  }
  return { kind: 'unknown', span: { start: base, end: base } };
}

function diagnostic(
  start: number,
  end: number,
  code: string,
  message: string,
): ServiceDiagnostic {
  return {
    start,
    end,
    source: 'dramark-yaml',
    code,
    severity: 'error',
    message,
  };
}

export function buildFrontmatterModel(
  source: string,
  result: ParseResult,
  lineStarts: readonly number[],
  locale = 'en',
): FrontmatterModel | undefined {
  const block = result.blocks.find((candidate) => candidate.type === 'frontmatter');
  if (!block) return undefined;
  const raw = block.value ?? '';
  const openingLine = lineInfoAtOffset(source, lineStarts, block.start);
  const contentStart = openingLine.end;
  const contentEnd = contentStart + raw.length;
  if (source.slice(contentStart, contentEnd) !== raw) {
    throw new Error('Frontmatter content span does not match its raw YAML source.');
  }

  const span = { start: block.start, end: block.end };
  const contentSpan = { start: contentStart, end: contentEnd };
  const diagnostics: ServiceDiagnostic[] = [];
  const meta: MetaInfo = {};
  let root: YamlNode | undefined;

  const document = parseDocument(raw, {
    prettyErrors: false,
    logLevel: 'silent',
    schema: 'core',
    customTags: [],
    merge: false,
    resolveKnownTags: false,
    uniqueKeys: true,
  });

  if (document.errors.length > 0) {
    const error = document.errors[0]!;
    const startOffset = clamp(error.pos[0], 0, raw.length);
    const endOffset = Math.max(startOffset, clamp(error.pos[1], 0, raw.length));
    diagnostics.push(diagnostic(
      contentStart + startOffset,
      contentStart + endOffset,
      'YAML_SYNTAX',
      error.message,
    ));
  } else if (document.contents === null) {
    root = {
      kind: 'map',
      span: rangeSpan(document.range, raw.length, contentStart, raw.length),
      entries: [],
    };
  } else {
    root = normalizeNode(document.contents, raw, contentStart);
    if (root.kind !== 'map') {
      diagnostics.push(diagnostic(
        root.span.start,
        root.span.end,
        'YAML_ROOT_TYPE',
        translate(locale, 'yaml.rootMapping'),
      ));
    } else {
      const metaEntry = root.entries.find((entry) => entry.key === 'meta');
      if (metaEntry) {
        if (metaEntry.value.kind !== 'map') {
          diagnostics.push(diagnostic(
            metaEntry.value.span.start,
            metaEntry.value.span.end,
            'META_INVALID_TYPE',
            translate(locale, 'yaml.metaMapping'),
          ));
        } else {
          for (const entry of metaEntry.value.entries) {
            if (!metaFields.has(entry.key)) continue;
            if (entry.value.kind === 'scalar' && typeof entry.value.value === 'string') {
              const fieldValue: MetaField = {
                value: entry.value.value,
                valueSpan: { start: entry.value.span.start, end: entry.value.span.end },
              };
              switch (entry.key) {
                case 'title':
                  meta.title = fieldValue;
                  break;
                case 'author':
                  meta.author = fieldValue;
                  break;
                case 'locale':
                  meta.locale = fieldValue;
                  break;
                case 'version':
                  meta.version = fieldValue;
                  break;
              }
            } else {
              diagnostics.push(diagnostic(
                entry.value.span.start,
                entry.value.span.end,
                'META_INVALID_TYPE',
                translate(locale, 'yaml.metaFieldString', entry.key),
              ));
            }
          }
        }
      }
    }
  }

  return {
    span,
    contentSpan,
    raw,
    ...(root === undefined ? {} : { root }),
    meta,
    diagnostics,
  };
}
