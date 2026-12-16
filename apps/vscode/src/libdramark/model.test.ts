import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDraMark } from 'remark-dramark/v1';
import {
  analyzeSource,
  buildDocumentModel,
  escapeCharacterName,
  lineCountFromStarts,
  lineInfoAtOffset,
} from './index.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

describe('acceptance fixture document model', () => {
  it('maps the shared fixture to source-preserving ranges and indexes', () => {
    const analyzed = analyzeSource(fixtureSource);
    const model = analyzed.model;
    const source = fixtureSource;

    expect(analyzed.result.source).toBe(source);
    expect(analyzed.result.blocks[0]).toMatchObject({ type: 'frontmatter', start: 0, end: 86 });
    expect(analyzed.result.diagnostics).toEqual([]);
    expect(analyzed.lint).toMatchObject([
      { code: 'REDUNDANT_MODE', severity: 'warning', start: 114, end: 119 },
    ]);
    expect(model.source).toBe(source);
    expect(model.lineStarts).toEqual([
      0, 4, 10, 24, 33, 47, 62, 82, 86, 91, 95, 100, 106, 114, 120, 123, 127, 140, 143, 147, 150,
    ]);
    expect(lineCountFromStarts(model.lineStarts)).toBe(21);

    expect(model.frontmatter).toBeDefined();
    const frontmatter = model.frontmatter!;
    expect(frontmatter.span).toEqual({ start: 0, end: 86 });
    expect(frontmatter.contentSpan).toEqual({ start: 4, end: 82 });
    expect(frontmatter.raw).toBe(source.slice(4, 82));
    expect(frontmatter.diagnostics).toEqual([]);
    expect(frontmatter.meta).toEqual({
      title: { value: '末班渡船', valueSpan: { start: 19, end: 23 } },
    });
    expect(source.slice(19, 23)).toBe('末班渡船');

    const root = frontmatter.root;
    expect(root).toMatchObject({ kind: 'map', span: { start: 4, end: 82 } });
    if (!root || root.kind !== 'map') throw new Error('expected map root');
    expect(root.entries.map((entry) => entry.key)).toEqual(['meta', 'casting']);

    const metaEntry = root.entries[0]!;
    expect(metaEntry.keySpan).toEqual({ start: 4, end: 8 });
    expect(metaEntry.span).toEqual({ start: 4, end: 24 });
    expect(metaEntry.value.kind).toBe('map');
    if (metaEntry.value.kind !== 'map') throw new Error('expected meta map');
    expect(metaEntry.value.span).toEqual({ start: 12, end: 24 });
    const titleEntry = metaEntry.value.entries[0]!;
    expect(titleEntry.key).toBe('title');
    expect(titleEntry.keySpan).toEqual({ start: 12, end: 17 });
    expect(titleEntry.span).toEqual({ start: 12, end: 23 });
    expect(titleEntry.value).toEqual({
      kind: 'scalar',
      span: { start: 19, end: 23 },
      value: '末班渡船',
      raw: '末班渡船',
    });

    const castingEntry = root.entries[1]!;
    expect(castingEntry.keySpan).toEqual({ start: 24, end: 31 });
    expect(castingEntry.span).toEqual({ start: 24, end: 82 });
    if (castingEntry.value.kind !== 'map') throw new Error('expected casting map');
    expect(castingEntry.value.span).toEqual({ start: 35, end: 82 });
    const charactersEntry = castingEntry.value.entries[0]!;
    expect(charactersEntry.key).toBe('characters');
    expect(charactersEntry.keySpan).toEqual({ start: 35, end: 45 });
    if (charactersEntry.value.kind !== 'seq') throw new Error('expected characters sequence');
    expect(charactersEntry.value.span).toEqual({ start: 51, end: 82 });
    expect(charactersEntry.value.items).toHaveLength(1);
    const characterItem = charactersEntry.value.items[0]!;
    expect(characterItem.kind).toBe('map');
    if (characterItem.kind !== 'map') throw new Error('expected character item map');
    expect(characterItem.span).toEqual({ start: 53, end: 82 });
    expect(characterItem.entries.map((entry) => entry.key)).toEqual(['name', 'aliases']);

    const nameEntry = characterItem.entries[0]!;
    expect(nameEntry.keySpan).toEqual({ start: 53, end: 57 });
    expect(nameEntry.span).toEqual({ start: 53, end: 61 });
    expect(nameEntry.value).toEqual({
      kind: 'scalar',
      span: { start: 59, end: 61 },
      value: '船长',
      raw: '船长',
    });

    const aliasesEntry = characterItem.entries[1]!;
    expect(aliasesEntry.keySpan).toEqual({ start: 68, end: 75 });
    expect(aliasesEntry.span).toEqual({ start: 68, end: 81 });
    if (aliasesEntry.value.kind !== 'seq') throw new Error('expected aliases sequence');
    expect(aliasesEntry.value.span).toEqual({ start: 77, end: 81 });
    expect(aliasesEntry.value.items).toEqual([
      { kind: 'scalar', span: { start: 78, end: 80 }, value: '阿岚', raw: '阿岚' },
    ]);

    expect(model.headings).toEqual([
      {
        blockIndex: 1,
        level: 1,
        title: '码头',
        span: { start: 86, end: 91 },
        contentSpan: { start: 86, end: 90 },
        titleSpan: { start: 88, end: 90 },
      },
    ]);
    expect(source.slice(88, 90)).toBe('码头');

    expect(model.songs).toEqual([
      {
        id: 100,
        ordinal: 1,
        title: '起航',
        titleSpan: { start: 103, end: 105 },
        span: { start: 100, end: 150 },
        startSpan: { start: 100, end: 106 },
        endSpan: { start: 147, end: 150 },
        unclosed: false,
      },
    ]);

    expect(model.declarations.map((declaration) => ({
      blockIndex: declaration.blockIndex,
      names: declaration.speakers.map((speaker) => speaker.name),
      spans: declaration.speakers.map((speaker) => speaker.span),
      contentSpan: declaration.contentSpan,
    }))).toEqual([
      {
        blockIndex: 2,
        names: ['阿岚'],
        spans: [{ start: 92, end: 94 }],
        contentSpan: { start: 91, end: 94 },
      },
      {
        blockIndex: 6,
        names: ['阿岚', '水手'],
        spans: [{ start: 107, end: 109 }, { start: 111, end: 113 }],
        contentSpan: { start: 106, end: 113 },
      },
      {
        blockIndex: 10,
        names: ['水手'],
        spans: [{ start: 124, end: 126 }],
        contentSpan: { start: 123, end: 126 },
      },
    ]);
    expect(model.declarations.map((declaration) => declaration.span)).toEqual([
      { start: 91, end: 95 },
      { start: 106, end: 114 },
      { start: 123, end: 127 },
    ]);
    expect(model.speakers.map((speaker) => speaker.name)).toEqual(['阿岚', '阿岚', '水手', '水手']);
    expect(model.speakers.map((speaker) => speaker.span)).toEqual([
      { start: 92, end: 94 },
      { start: 107, end: 109 },
      { start: 111, end: 113 },
      { start: 124, end: 126 },
    ]);
    expect(model.speakers.map((speaker) => source.slice(speaker.span.start, speaker.span.end))).toEqual([
      '阿岚', '阿岚', '水手', '水手',
    ]);
    expect(model.speakers.map((speaker) => speaker.raw)).toEqual(['阿岚', '阿岚', '水手', '水手']);
    expect(model.speakers.map((speaker) => speaker.sequence)).toEqual([1, 2, 3, 4]);
    expect(model.signatureNames).toEqual(['阿岚', '水手']);
  });

  it('preserves the parse result and lint while exposing an immutable snapshot model', () => {
    const result = parseDraMark(fixtureSource);
    const beforeResult = JSON.stringify(result);
    const beforeDiagnostics = JSON.stringify(result.diagnostics);
    const model = buildDocumentModel(fixtureSource, result);

    expect(JSON.stringify(result)).toBe(beforeResult);
    expect(JSON.stringify(result.diagnostics)).toBe(beforeDiagnostics);
    expect(result.blocks.map((block) => block.type)).toEqual([
      'frontmatter',
      'heading',
      'character',
      'dialogue',
      'character-end',
      'song-start',
      'character',
      'dialogue',
      'character-end',
      'spoken-start',
      'character',
      'dialogue',
      'character-end',
      'spoken-end',
      'scene',
      'song-end',
    ]);
    expect(model.frontmatter?.diagnostics).toEqual([]);

    const analyzed = analyzeSource(fixtureSource);
    expect(analyzed.result.diagnostics).toEqual([]);
    expect(analyzed.lint).toMatchObject([
      { code: 'REDUNDANT_MODE', severity: 'warning', start: 114, end: 119 },
    ]);
    expect(Object.isFrozen(analyzed)).toBe(true);
    expect(Object.isFrozen(analyzed.model)).toBe(true);
    expect(Object.isFrozen(analyzed.model.frontmatter)).toBe(true);
    expect(Object.isFrozen(analyzed.model.lineStarts)).toBe(true);
    expect(Object.isFrozen(analyzed.model.speakers)).toBe(true);
    expect(Object.isFrozen(analyzed.lint)).toBe(true);
  });
});

describe('frontmatter model', () => {
  it('maps YAML syntax errors into the frontmatter while keeping the body parsed', () => {
    const source = '---\nmeta:\n\ttitle: x\n---\n# 标题\n@甲\n台词\n';
    const analyzed = analyzeSource(source);
    const frontmatter = analyzed.model.frontmatter;

    expect(frontmatter).toBeDefined();
    expect(frontmatter?.span).toEqual({ start: 0, end: 24 });
    expect(frontmatter?.contentSpan).toEqual({ start: 4, end: 20 });
    expect(frontmatter?.meta).toEqual({});
    expect(frontmatter?.root).toBeUndefined();
    expect(frontmatter?.diagnostics).toEqual([
      {
        start: 10,
        end: 11,
        source: 'dramark-yaml',
        code: 'YAML_SYNTAX',
        severity: 'error',
        message: 'Tabs are not allowed as indentation',
      },
    ]);
    expect(source.slice(10, 11)).toBe('\t');
    expect(analyzed.model.headings).toMatchObject([
      { level: 1, title: '标题', span: { start: 24, end: 29 } },
    ]);
    expect(analyzed.model.declarations.map((declaration) => declaration.speakers.map((speaker) => speaker.name)))
      .toEqual([['甲']]);
    expect(analyzed.result.blocks.some((block) => block.type === 'frontmatter')).toBe(true);
    expect(analyzed.result.blocks.some((block) => block.type === 'character')).toBe(true);
    expect(analyzed.result.blocks.some((block) => block.type === 'dialogue')).toBe(true);
  });

  it('reports a non-mapping root, exposes the parsed root node, and continues with the body', () => {
    const source = '---\n- one\n- two\n---\n正文\n';
    const analyzed = analyzeSource(source);
    const model = analyzed.model;
    const frontmatter = model.frontmatter!;

    expect(frontmatter.span).toEqual({ start: 0, end: 20 });
    expect(frontmatter.contentSpan).toEqual({ start: 4, end: 16 });
    expect(frontmatter.meta).toEqual({});
    expect(frontmatter.root).toEqual({
      kind: 'seq',
      span: { start: 4, end: 16 },
      items: [
        { kind: 'scalar', span: { start: 6, end: 9 }, value: 'one', raw: 'one' },
        { kind: 'scalar', span: { start: 12, end: 15 }, value: 'two', raw: 'two' },
      ],
    });
    expect(frontmatter.diagnostics).toEqual([
      {
        start: 4,
        end: 16,
        source: 'dramark-yaml',
        code: 'YAML_ROOT_TYPE',
        severity: 'error',
        message: 'Frontmatter root must be a mapping.',
      },
    ]);
    expect(model.declarations).toEqual([]);
    expect(analyzed.result.blocks.some((block) => block.type === 'frontmatter')).toBe(true);
    expect(analyzed.result.blocks.some((block) => block.type === 'scene' && block.value === '正文')).toBe(true);
  });

  it('treats empty and comment-only YAML as an empty map without errors', () => {
    const empty = analyzeSource('---\n---\n正文\n');
    expect(empty.model.frontmatter?.root).toEqual({
      kind: 'map',
      span: { start: 4, end: 4 },
      entries: [],
    });
    expect(empty.model.frontmatter?.raw).toBe('');
    expect(empty.model.frontmatter?.meta).toEqual({});
    expect(empty.model.frontmatter?.diagnostics).toEqual([]);

    const commentOnly = analyzeSource('---\n# note\n---\n正文\n');
    expect(commentOnly.model.frontmatter?.root).toEqual({
      kind: 'map',
      span: { start: 4, end: 11 },
      entries: [],
    });
    expect(commentOnly.model.frontmatter?.meta).toEqual({});
    expect(commentOnly.model.frontmatter?.diagnostics).toEqual([]);
  });

  it('locates every invalid meta field type on its whole value span', () => {
    const source = '---\nmeta:\n  title: 123\n  author: [阿岚]\n  locale: true\n  version: null\ncasting:\n  keep: true\n---\n正文\n';
    const model = analyzeSource(source).model;
    const frontmatter = model.frontmatter!;

    expect(frontmatter.meta).toEqual({});
    const diagnostics = frontmatter.diagnostics;
    expect(diagnostics).toHaveLength(4);
    expect(diagnostics.map((diagnostic) => ({
      source: diagnostic.source,
      code: diagnostic.code,
      severity: diagnostic.severity,
      text: source.slice(diagnostic.start, diagnostic.end),
    }))).toEqual([
      { source: 'dramark-yaml', code: 'META_INVALID_TYPE', severity: 'error', text: '123' },
      { source: 'dramark-yaml', code: 'META_INVALID_TYPE', severity: 'error', text: '[阿岚]' },
      { source: 'dramark-yaml', code: 'META_INVALID_TYPE', severity: 'error', text: 'true' },
      { source: 'dramark-yaml', code: 'META_INVALID_TYPE', severity: 'error', text: 'null' },
    ]);
    expect(diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'meta.title must be a string.',
      'meta.author must be a string.',
      'meta.locale must be a string.',
      'meta.version must be a string.',
    ]);
    expect(frontmatter.root && frontmatter.root.kind).toBe('map');
    if (!frontmatter.root || frontmatter.root.kind !== 'map') throw new Error('expected root map');
    expect(frontmatter.root.entries.map((entry) => entry.key)).toEqual(['meta', 'casting']);
  });

  it('reports map-valued meta fields and non-map meta values without inference', () => {
    const mapTitle = analyzeSource('---\nmeta:\n  title: {a: b}\n---\n正文\n').model.frontmatter!;
    expect(mapTitle.meta).toEqual({});
    expect(mapTitle.diagnostics).toMatchObject([
      { source: 'dramark-yaml', code: 'META_INVALID_TYPE', severity: 'error' },
    ]);
    expect(mapTitle.diagnostics).toHaveLength(1);

    const metaScalar = '---\nmeta: not-a-map\n---\n正文\n';
    const metaValue = analyzeSource(metaScalar).model.frontmatter!;
    expect(metaValue.meta).toEqual({});
    expect(metaValue.diagnostics).toHaveLength(1);
    expect(metaValue.diagnostics[0]).toMatchObject({
      source: 'dramark-yaml',
      code: 'META_INVALID_TYPE',
      severity: 'error',
    });
    expect(metaScalar.slice(metaValue.diagnostics[0]!.start, metaValue.diagnostics[0]!.end)).toBe('not-a-map');
  });

  it('derives the frontmatter content span from the real delimiter ending with BOM and CRLF', () => {
    const source = '\uFEFF---\r\nmeta:\r\n  title: 渡船\r\n---\r\n@甲\r\n台词\r\n';
    const analyzed = analyzeSource(source);
    const model = analyzed.model;
    const frontmatter = model.frontmatter!;

    expect(model.lineStarts.slice(0, 4)).toEqual([0, 6, 13, 26]);
    expect(frontmatter.span).toEqual({ start: 0, end: 31 });
    expect(frontmatter.contentSpan).toEqual({ start: 6, end: 26 });
    expect(frontmatter.raw).toBe('meta:\r\n  title: 渡船\r\n');
    expect(frontmatter.root).toEqual({
      kind: 'map',
      span: { start: 6, end: 26 },
      entries: [
        {
          key: 'meta',
          keySpan: { start: 6, end: 10 },
          span: { start: 6, end: 26 },
          value: {
            kind: 'map',
            span: { start: 15, end: 26 },
            entries: [
              {
                key: 'title',
                keySpan: { start: 15, end: 20 },
                span: { start: 15, end: 24 },
                value: {
                  kind: 'scalar',
                  span: { start: 22, end: 24 },
                  value: '渡船',
                  raw: '渡船',
                },
              },
            ],
          },
        },
      ],
    });
    expect(frontmatter.meta.title).toEqual({ value: '渡船', valueSpan: { start: 22, end: 24 } });
    expect(frontmatter.diagnostics).toEqual([]);
    expect(model.declarations).toMatchObject([
      {
        span: { start: 31, end: 35 },
        contentSpan: { start: 31, end: 33 },
        speakers: [{ name: '甲', raw: '甲', span: { start: 32, end: 33 } }],
      },
    ]);
  });

  it('keeps absolute UTF-16 spans accurate around non-BMP characters', () => {
    const source = '---\nmeta:\n  title: "😀渡船"\n---\n# 标题😀\n@阿😀\n台词\n';
    const model = analyzeSource(source).model;
    const frontmatter = model.frontmatter!;

    expect(frontmatter.meta.title).toEqual({
      value: '😀渡船',
      valueSpan: { start: 19, end: 25 },
    });
    expect(source.slice(19, 25)).toBe('"😀渡船"');
    const root = frontmatter.root;
    if (!root || root.kind !== 'map') throw new Error('expected map root');
    const metaValue = root.entries[0]?.value;
    if (!metaValue || metaValue.kind !== 'map') throw new Error('expected meta map');
    const titleValue = metaValue.entries[0]?.value;
    expect(titleValue).toMatchObject({ kind: 'scalar', raw: '"😀渡船"' });
    expect(frontmatter.diagnostics).toEqual([]);

    expect(model.headings).toEqual([
      {
        blockIndex: 1,
        level: 1,
        title: '标题😀',
        span: { start: 30, end: 37 },
        contentSpan: { start: 30, end: 36 },
        titleSpan: { start: 32, end: 36 },
      },
    ]);
    expect(source.slice(32, 36)).toBe('标题😀');
    expect(model.declarations).toMatchObject([
      {
        span: { start: 37, end: 42 },
        contentSpan: { start: 37, end: 41 },
        speakers: [{ name: '阿😀', raw: '阿😀', span: { start: 38, end: 41 } }],
      },
    ]);
    expect(source.slice(38, 41)).toBe('阿😀');
  });
});

describe('declarations and speakers', () => {
  it('locates escaped names, multiple speakers, mood, cue, and comment subranges', () => {
    const source = '@少女\\[未来\\] @阿岚 [低声] ^LX 1^ % 备注\n台词\n';
    const analyzed = analyzeSource(source);
    const model = analyzed.model;

    expect(analyzed.result.blocks[0]).toMatchObject({
      type: 'character',
      speakers: ['少女[未来]', '阿岚'],
      mood: '低声',
    });
    expect(model.declarations).toHaveLength(1);
    const declaration = model.declarations[0]!;
    expect(declaration.span).toEqual({ start: 0, end: 31 });
    expect(declaration.contentSpan).toEqual({ start: 0, end: 30 });
    expect(declaration.mood).toEqual({ value: '低声', span: { start: 14, end: 18 } });
    expect(source.slice(14, 18)).toBe('[低声]');
    expect(declaration.speakers.map((speaker) => ({
      name: speaker.name,
      raw: speaker.raw,
      span: speaker.span,
      slice: source.slice(speaker.span.start, speaker.span.end),
      declarationSpan: speaker.declarationSpan,
      blockIndex: speaker.blockIndex,
      sequence: speaker.sequence,
    }))).toEqual([
      {
        name: '少女[未来]',
        raw: '少女\\[未来\\]',
        span: { start: 1, end: 9 },
        slice: '少女\\[未来\\]',
        declarationSpan: { start: 0, end: 30 },
        blockIndex: 0,
        sequence: 1,
      },
      {
        name: '阿岚',
        raw: '阿岚',
        span: { start: 11, end: 13 },
        slice: '阿岚',
        declarationSpan: { start: 0, end: 30 },
        blockIndex: 0,
        sequence: 2,
      },
    ]);
    expect(model.signatureNames).toEqual(['少女[未来]', '阿岚']);
  });

  it('unescapes mood content and covers the full bracket syntax including escaped closer', () => {
    const source = '@甲 [低\\]声] ^X^\n';
    const analyzed = analyzeSource(source);
    const declaration = analyzed.model.declarations[0]!;
    expect(analyzed.result.blocks[0]).toMatchObject({
      type: 'character',
      speakers: ['甲'],
      mood: '低]声',
    });
    expect(declaration.mood).toEqual({ value: '低]声', span: { start: 3, end: 9 } });
    expect(source.slice(3, 9)).toBe('[低\\]声]');
    expect(declaration.speakers[0]?.span).toEqual({ start: 1, end: 2 });
  });

  it('records empty moods and permits mood only after names', () => {
    const emptyMood = analyzeSource('@甲 []\n台词\n').model.declarations[0]!;
    expect(emptyMood.mood).toEqual({ value: '', span: { start: 3, end: 5 } });
    expect(emptyMood.speakers[0]?.name).toBe('甲');

    const invalidMood = analyzeSource('@甲 [先] 后\n台词\n');
    expect(invalidMood.model.declarations).toEqual([]);
    expect(invalidMood.result.blocks.some((block) => block.type === 'character')).toBe(false);
  });

  it('deduplicates signature names by exact parsed name in first-appearance order', () => {
    const source = '@阿岚\n甲\n@水手 @阿岚\n乙\n@阿 岚\n丙\n';
    const model = analyzeSource(source).model;
    expect(model.signatureNames).toEqual(['阿岚', '水手', '阿 岚']);
    expect(model.speakers.map((speaker) => speaker.sequence)).toEqual([1, 2, 3, 4]);
  });
});

describe('headings and songs', () => {
  it('parses ATX heading title spans with closing hashes and empty titles', () => {
    const source = '## 二级 ##  \n#   spaced   \n#\n';
    const model = analyzeSource(source).model;

    expect(model.headings).toEqual([
      {
        blockIndex: 0,
        level: 2,
        title: '二级',
        span: { start: 0, end: 11 },
        contentSpan: { start: 0, end: 10 },
        titleSpan: { start: 3, end: 5 },
      },
      {
        blockIndex: 1,
        level: 1,
        title: 'spaced',
        span: { start: 11, end: 25 },
        contentSpan: { start: 11, end: 24 },
        titleSpan: { start: 15, end: 21 },
      },
      {
        blockIndex: 2,
        level: 1,
        title: '',
        span: { start: 25, end: 27 },
        contentSpan: { start: 25, end: 26 },
        titleSpan: { start: 26, end: 26 },
      },
    ]);
  });

  it('closes songs at a heading with zero-width end events and keeps multiple songs in order', () => {
    const source = '$$ 一\n唱\n$$\n$$ 二\n唱\n# 终\n@甲\n台词\n';
    const model = analyzeSource(source).model;
    const headingStart = source.indexOf('# 终');
    const secondStart = source.indexOf('$$ 二');

    expect(model.songs).toEqual([
      {
        id: 0,
        ordinal: 1,
        title: '一',
        titleSpan: { start: 3, end: 4 },
        span: { start: 0, end: 10 },
        startSpan: { start: 0, end: 5 },
        endSpan: { start: 7, end: 10 },
        unclosed: false,
      },
      {
        id: secondStart,
        ordinal: 2,
        title: '二',
        titleSpan: { start: secondStart + 3, end: secondStart + 4 },
        span: { start: secondStart, end: headingStart },
        startSpan: { start: secondStart, end: secondStart + 5 },
        endSpan: { start: headingStart, end: headingStart },
        unclosed: false,
      },
    ]);
    expect(model.headings).toMatchObject([
      { title: '终', span: { start: headingStart, end: source.indexOf('@甲') } },
    ]);
  });

  it('marks unclosed songs through EOF and omits missing title spans', () => {
    const source = '$$ 未完成\n@甲\n唱\n';
    const model = analyzeSource(source).model;
    expect(model.songs).toEqual([
      {
        id: 0,
        ordinal: 1,
        title: '未完成',
        titleSpan: { start: 3, end: 6 },
        span: { start: 0, end: source.length },
        startSpan: { start: 0, end: 7 },
        unclosed: true,
      },
    ]);

    const untitled = analyzeSource('$$\n唱\n').model;
    expect(untitled.songs).toMatchObject([
      { id: 0, ordinal: 1, title: '', span: { start: 0, end: 5 }, startSpan: { start: 0, end: 3 }, unclosed: true },
    ]);
    expect(untitled.songs[0]?.titleSpan).toBeUndefined();
  });
});

describe('no frontmatter and line helpers', () => {
  it('omits frontmatter when the v1 parser does not emit a frontmatter block', () => {
    const source = '# 码头\n@甲\n你好\n';
    const model = analyzeSource(source).model;
    expect(model.frontmatter).toBeUndefined();
    expect(model.headings).toMatchObject([{ level: 1, title: '码头' }]);
    expect(model.signatureNames).toEqual(['甲']);

    const openDelimiter = analyzeSource('---\n正文\n').model;
    expect(openDelimiter.frontmatter).toBeUndefined();
  });

  it('handles LF, CRLF, CR, trailing newlines, and clamped offsets', () => {
    const source = 'a\r\nb\rc\nd\n';
    const model = analyzeSource(source).model;
    expect(model.lineStarts).toEqual([0, 3, 5, 7, 9]);
    expect(lineCountFromStarts(model.lineStarts)).toBe(5);
    expect(lineInfoAtOffset(source, model.lineStarts, -10)).toEqual({ line: 0, start: 0, contentEnd: 1, end: 3 });
    expect(lineInfoAtOffset(source, model.lineStarts, 1)).toEqual({ line: 0, start: 0, contentEnd: 1, end: 3 });
    expect(lineInfoAtOffset(source, model.lineStarts, 3)).toEqual({ line: 1, start: 3, contentEnd: 4, end: 5 });
    expect(lineInfoAtOffset(source, model.lineStarts, 5)).toEqual({ line: 2, start: 5, contentEnd: 6, end: 7 });
    expect(lineInfoAtOffset(source, model.lineStarts, 7)).toEqual({ line: 3, start: 7, contentEnd: 8, end: 9 });
    expect(lineInfoAtOffset(source, model.lineStarts, 9)).toEqual({ line: 4, start: 9, contentEnd: 9, end: 9 });
    expect(lineInfoAtOffset(source, model.lineStarts, 100)).toEqual({ line: 4, start: 9, contentEnd: 9, end: 9 });

    const empty = analyzeSource('').model;
    expect(empty.lineStarts).toEqual([0]);
    expect(lineCountFromStarts(empty.lineStarts)).toBe(1);
    expect(lineInfoAtOffset('', empty.lineStarts, 0)).toEqual({ line: 0, start: 0, contentEnd: 0, end: 0 });
  });
});

describe('character name escaping', () => {
  it('escapes reserved punctuation and rejects unsafe or padded names', () => {
    expect(escapeCharacterName('阿岚')).toBe('阿岚');
    expect(escapeCharacterName('Peter Pan')).toBe('Peter Pan');
    expect(escapeCharacterName('A@B')).toBe('A\\@B');
    expect(escapeCharacterName('少女【未来】')).toBe('少女【未来】');
    expect(escapeCharacterName('')).toBeUndefined();
    expect(escapeCharacterName(' 阿岚')).toBeUndefined();
    expect(escapeCharacterName('阿岚 ')).toBeUndefined();
    expect(escapeCharacterName('阿\n岚')).toBeUndefined();
    expect(escapeCharacterName('阿\u0000岚')).toBeUndefined();
  });
});
