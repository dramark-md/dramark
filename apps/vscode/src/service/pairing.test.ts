import { parseDraMark } from 'remark-dramark/v1';
import { describe, expect, it } from 'vitest';
import {
  enterBlockCloser,
  isBlankLineAt,
  isMarkerOvertype,
  mapGeneratedCloser,
  newOpeningMarker,
  openingMarkerPrefix,
  replacesGeneratedCloser,
  type BlockMarker,
  type GeneratedCloser,
} from './pairing.js';

function pairOnEnter(marked: string, opening: string, eol: '\n' | '\r\n' = '\n'): BlockMarker | undefined {
  const lineStart = marked.indexOf('|');
  const beforeSource = `${marked.slice(0, lineStart)}${marked.slice(lineStart + 1)}`;
  const currentSource = `${beforeSource.slice(0, lineStart)}${opening}${eol}${beforeSource.slice(lineStart)}`;
  return enterBlockCloser(beforeSource, currentSource, lineStart, opening, eol);
}

function pairedSource(marked: string, opening: string, eol: '\n' | '\r\n' = '\n'): { closer?: BlockMarker; source: string } {
  const lineStart = marked.indexOf('|');
  const beforeSource = `${marked.slice(0, lineStart)}${marked.slice(lineStart + 1)}`;
  const currentSource = `${beforeSource.slice(0, lineStart)}${opening}${eol}${beforeSource.slice(lineStart)}`;
  const closer = enterBlockCloser(beforeSource, currentSource, lineStart, opening, eol);
  if (!closer) return { source: currentSource };
  const blankLineStart = lineStart + opening.length + eol.length;
  return {
    closer,
    source: `${currentSource.slice(0, blankLineStart)}${eol}${closer}${currentSource.slice(blankLineStart)}`,
  };
}

describe('enter block pairing', () => {
  it.each([
    ['song at empty document', '|', '$$ 归航', '$$'],
    ['song with title comment', '|', '$$ 归航 % 再现', '$$'],
    ['song before an old song', '|\n$$ 旧\n@乙\n回家\n$$', '$$ 新', '$$'],
    ['song before a heading-closed song', '|\n$$\n旧\n# 下一场', '$$ 新', '$$'],
    ['song after a heading closed an old song', '$$ 出发\n# 码头\n|', '$$', '$$'],
    ['song before an existing unclosed opener', '|\n@乙\n回来\n$$ % 结束', '$$ 新', '$$'],
    ['song before an unclosed song', '|\n$$ 旧\n@甲\n唱', '$$ 新', '$$'],
    ['spoken block before an old spoken block', '$$ 归航\n|\n++\n@甲\n念白\n++\n$$', '++', '++'],
    ['spoken block with comment', '$$ 归航\n|\n++ % 插白\n@甲\n念白\n++\n$$', '++ % 插白', '++'],
    ['spoken block before a heading', '$$ 归航\n|\n@甲\n唱\n# 下一场', '++', '++'],
    ['spoken block before song end', '$$ 归航\n|\n@甲\n唱\n$$', '++', '++'],
    ['spoken block at song end', '$$ 归航\n|', '++', '++'],
    ['speech after a sung line before the song ends', '$$ 曲名\n@甲\n我在\n|\n$$', '++', '++'],
    ['speech cannot split a singer from the next lyric', '$$ 曲名\n@甲\n我在\n|\n下一句\n$$', '++', undefined],
    ['cue at empty document', '|', '^^', '^^'],
    ['cue before an old cue', '|\n^^\n旧\n^^', '^^', '^^'],
    ['cue after an old cue', '^^\n旧\n^^\n|', '^^', '^^'],
    ['comment at empty document', '|', '%%', '%%'],
    ['comment before an old comment', '|\n%%\n别读\n%%', '%%', '%%'],
    ['comment inside a cue', '^^\n|\n^^', '%%', '%%'],
    ['comment inside a cue before an old comment', '^^\n|\n%%\n动作\n%%\n^^', '%%', '%%'],
    ['comment before an unclosed comment', '|\n%%\n别读', '%%', '%%'],
    ['dialogue at EOF before a cue', '@甲\n台词\n|', '^^', '^^'],
    ['dialogue at EOF before a comment', '@甲\n台词\n|', '%%', '%%'],
  ] as const)('%s', (_, marked, opening, expected) => {
    expect(pairOnEnter(marked, opening)).toBe(expected);
  });

  it.each([
    ['existing title line', '$$ 归航|\n@甲\n唱\n$$', '$$ 归航'],
    ['missing song separator', '|', '$$归航'],
    ['inline song', '|', '$归航$'],
    ['cue with comment', '|', '^^ % 备注'],
    ['cue tech extension', '|', '^^ tech-1'],
    ['block comment with text', '|', '%% 备注'],
    ['single percent', '|', '%'],
    ['character exit', '|', '@@'],
    ['indented text', '  |', '$$'],
    ['inline text', '她说|', '$$'],
    ['song inside a song', '$$ 归航\n|\n$$', '$$ 新'],
    ['song inside a block comment', '%%\n旧\n|\n%%', '$$ 新'],
    ['song inside a cue', '^^\n|\n^^', '$$'],
    ['song inside a code fence', '~~~\n|\n~~~', '$$'],
    ['song inside frontmatter', '---\nmeta:\n|\n---', '$$'],
    ['spoken outside a song', '@甲\n|\n台词', '++'],
    ['spoken inside an existing spoken block', '$$ 归航\n++\n@甲\n|\n念白\n++\n$$', '++'],
    ['cue inside a cue', '^^\n动作\n|\n^^', '^^'],
    ['cue inside a comment', '%%\n|\n%%', '^^'],
    ['comment inside a top-level comment', '%%\n别读\n|\n%%', '%%'],
    ['comment inside code', '~~~\n|\n~~~', '%%'],
    ['song splitting an active speaker', '@甲\n台词\n|\n后续', '$$ 新'],
  ] as const)('does not pair: %s', (_, marked, opening) => {
    expect(pairOnEnter(marked, opening)).toBeUndefined();
  });

  it('preserves CRLF', () => {
    expect(pairOnEnter('|\r\n$$ 旧\r\n@乙\r\n回家\r\n$$', '$$ 新', '\r\n')).toBe('$$');
    expect(pairOnEnter('^^\r\n动作\r\n|\r\n^^', '%%', '\r\n')).toBe('%%');
  });

  it('keeps a trailing unclosed song instead of borrowing its opener', () => {
    const { source } = pairedSource('|\n@甲\n$$', '$$');
    const result = parseDraMark(source);
    expect(result.blocks.filter((block) => block.type === 'song-start')).toHaveLength(2);
    expect(result.diagnostics.map((issue) => issue.code)).toEqual(['UNCLOSED_SONG_CONTAINER']);
  });

  it('keeps earlier dialogue visible and the old comment paired', () => {
    const { closer, source } = pairedSource('|\n@甲\n我在\n%%\n别读\n%%', '%%');
    expect(closer).toBe('%%');
    const { blocks } = parseDraMark(source);
    expect(blocks.find((block) => block.value === '我在')).toMatchObject({
      type: 'dialogue',
      speakers: ['甲'],
      mode: 'spoken',
    });
    expect(blocks.filter((block) => block.type === 'comment').at(-1)?.value).toBe('别读\n');
    expect(blocks.some((block) =>
      block.value === '别读' && (block.type === 'dialogue' || block.type === 'scene'),
    )).toBe(false);
  });

  it('keeps an old song, its singer, and its heading boundary', () => {
    const { closer, source } = pairedSource('|\n$$ 出发\n@乙\n起航\n# 下一场', '$$ 新');
    expect(closer).toBe('$$');
    const { blocks } = parseDraMark(source);
    const oldSong = blocks.find((block) => block.type === 'song-start' && block.value === '出发');
    const oldDialogue = blocks.find((block) => block.value === '起航');
    const heading = blocks.find((block) => block.type === 'heading' && block.value === '# 下一场');
    expect(oldSong).toBeDefined();
    expect(oldDialogue).toMatchObject({
      type: 'dialogue',
      speakers: ['乙'],
      mode: 'song',
      song: oldSong!.song,
    });
    const oldEnd = blocks.find((block) => block.type === 'song-end' && block.song === oldSong!.song);
    expect(oldEnd).toMatchObject({ start: heading!.start, end: heading!.start });
  });

  it('keeps an old spoken block and its speaker', () => {
    const { closer, source } = pairedSource('$$ 归航\n|\n++\n@甲\n念白\n++\n$$', '++');
    expect(closer).toBe('++');
    const { blocks } = parseDraMark(source);
    const dialogueIndex = blocks.findIndex((block) => block.value === '念白');
    expect(blocks[dialogueIndex]).toMatchObject({
      type: 'dialogue',
      speakers: ['甲'],
      mode: 'spoken',
    });
    expect(blocks.slice(0, dialogueIndex).some((block) => block.type === 'spoken-start')).toBe(true);
    expect(blocks.slice(dialogueIndex + 1).some((block) => block.type === 'spoken-end')).toBe(true);
    expect(blocks.filter((block) => block.type === 'spoken-start')).toHaveLength(2);
    expect(blocks.filter((block) => block.type === 'spoken-end')).toHaveLength(2);
  });

  it('rejects a mismatched current source', () => {
    const before = '\n@乙\n回来\n$$';
    expect(enterBlockCloser(before, before, 0, '$$ 新', '\n')).toBeUndefined();
    expect(enterBlockCloser(before, '$$ 新\n@乙\n回来\n$$', 0, '$$ 新', '\n')).toBeUndefined();
    expect(enterBlockCloser(before, '$$ 新\r\n\n@乙\n回来\n$$', 0, '$$ 新', '\n')).toBeUndefined();
  });
});

describe('generated block closers', () => {
  const song: GeneratedCloser = { marker: '$$', opening: 0, body: 3, boundary: 3, version: 7 };

  it('maps only continuous body edits, including UTF-16 replacements', () => {
    const inserted = mapGeneratedCloser(song, 8, { rangeOffset: 3, rangeLength: 0, text: '🌊\n' });
    if (!inserted) throw new Error('Lost the closer after inserting body text');
    expect(inserted.boundary).toBe(6);
    expect(mapGeneratedCloser(inserted, 9, { rangeOffset: 3, rangeLength: 2, text: '海' }))
      .toMatchObject({ boundary: 5 });
  });

  it.each([
    [8, 1, 1, '$'],
    [8, 3, 1, '\n'],
    [8, 4, 2, '$$'],
    [9, 3, 0, '海'],
  ] as const)('drops stale or touched ranges at version %s, offset %s', (version, rangeOffset, rangeLength, text) => {
    expect(mapGeneratedCloser(song, version, { rangeOffset, rangeLength, text })).toBeUndefined();
  });

  it.each([
    ['$$ 归航\n🌊\n', '$$', '\n$$\n@甲\n念白', true],
    ['$$ 归航\n# 下场\n', '$$', '\n$$', false],
    ['$$ 归航\n~~~\n', '$$', '\n$$', false],
    ['$$ 归航\n', '$$', '\n$$ 另一首', false],
    ['$$ 归航\n', '$$', '\n\n$$', false],
    ['$$ 归航\n', '$$', '\n^^', false],
    ['$$ 归航\n', '$$ 新标题', '\n$$', false],
  ] as const)('requires the same song and an adjacent, intact closer (%s, %s, %s)', (prefix, line, tail, expected) => {
    const body = prefix.indexOf('\n') + 1;
    const boundary = prefix.length + line.length + 1;
    expect(replacesGeneratedCloser(prefix + line + '\n' + tail, { ...song, body, boundary }, prefix.length, '\n'))
      .toBe(expected);
  });

  it('does not borrow the end of a second spoken block', () => {
    const prefix = '$$\n++\n甲\n++\n++\n乙\n';
    const closer: GeneratedCloser = {
      marker: '++', opening: 3, body: 6, boundary: prefix.length + 3, version: 9,
    };
    expect(replacesGeneratedCloser(prefix + '++\n\n++\n$$', closer, prefix.length, '\n')).toBe(false);
  });
});

describe('opening prefix tracking', () => {
  it.each([
    ['$', '$$'],
    ['$$', '$$'],
    ['$$ 归航', '$$'],
    ['+', '++'],
    ['++', '++'],
    ['++ % 插白', '++'],
    ['^', '^^'],
    ['^^', '^^'],
    ['^^   ', '^^'],
    ['%', '%%'],
    ['%%', '%%'],
    ['%%   ', '%%'],
  ] as const)('accepts %s as %s', (lineText, expected) => {
    expect(openingMarkerPrefix(lineText)).toBe(expected);
  });

  it.each([
    '+ +',
    '+ 列表',
    '+别走+',
    '$唱$',
    '^提示^',
    '$$归航',
    '$$$',
    '++插白',
    '^^ tech-1',
    '%% 备注',
    '%%%',
  ])('ignores %s', (lineText) => {
    expect(openingMarkerPrefix(lineText)).toBeUndefined();
  });

  it('only accepts an empty line as an opening position', () => {
    expect(isBlankLineAt('', 0)).toBe(true);
    expect(isBlankLineAt('\n@甲', 0)).toBe(true);
    expect(isBlankLineAt('@甲\n', 3)).toBe(true);
    expect(isBlankLineAt('$$ 归航', 0)).toBe(false);
    expect(isBlankLineAt('@甲\n', 0)).toBe(false);
    expect(isBlankLineAt('  ', 0)).toBe(false);
  });

  it('does not start a session on an existing opening line or a title edit', () => {
    expect(newOpeningMarker('$$ 归航', '$$', 0)).toBeUndefined();
    expect(newOpeningMarker('$$ 归航新', '新', 5)).toBeUndefined();
    expect(newOpeningMarker('$$ 归航', '$$ 归航', 0)).toBeUndefined();
    expect(newOpeningMarker('$$', '$$', 0)).toBe('$$');
    expect(newOpeningMarker('++', '++', 0)).toBe('++');
    expect(newOpeningMarker('$$', '$$', 2)).toBeUndefined();
  });

  it.each(['$$', '++', '^^'] as const)('keeps the draft when typing over the second character of %s', (marker) => {
    expect(isMarkerOvertype(marker, marker, 1, 1, marker[1]!)).toBe(true);
    expect(isMarkerOvertype(marker, marker, 0, 1, marker[0]!)).toBe(false);
    expect(isMarkerOvertype(marker, marker, 1, 1, 'x')).toBe(false);
    expect(isMarkerOvertype(marker, marker + ' 归航', 1, 1, marker[1]!)).toBe(false);
  });
});
