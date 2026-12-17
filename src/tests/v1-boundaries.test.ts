import { describe, expect, it } from 'vitest';
import { parseDraMark } from '../v1/index.js';
import { parseInline } from '../v1/inline.js';
import type { Inline } from '../v1/types.js';

function inlineNodes(nodes: Inline[] = []): Inline[] {
  return nodes.flatMap((node) => [node, ...inlineNodes(node.children)]);
}

function visible(nodes: Inline[] = []): string {
  return nodes.map((node) => node.value ?? visible(node.children)).join('');
}

describe('RC1 precedence across block boundaries', () => {
  it('keeps an unclosed code fence inside the cue', () => {
    const { blocks, diagnostics } = parseDraMark('@甲\n= Go\n^^\n```\n$$\n@乙\n^^\n走。\n@丙\n好。');
    expect(diagnostics).toEqual([]);
    expect(blocks.filter(b => b.type === 'cue').map(b => b.value)).toEqual(['```\n$$\n@乙\n']);
    expect(blocks.filter(b => b.type === 'character').map(b => b.speakers)).toEqual([['甲'], ['丙']]);
    expect(blocks.find(b => b.value === '走。')).toMatchObject({ type: 'primary', speakers: ['甲'] });
    expect(blocks.find(b => b.value === '好。')).toMatchObject({ type: 'dialogue', speakers: ['丙'] });
  });

  it('prioritizes hanging references over an HTML opener', () => {
    const { blocks } = parseDraMark('@甲\n= Go\n  <div>\n  ^^\n走。\n@@\n停。');
    expect(blocks.filter(b => b.type === 'reference').map(b => b.value)).toEqual(['Go', '<div>', '^^']);
    expect(blocks.find(b => b.value === '走。')?.type).toBe('primary');
    expect(blocks.find(b => b.value === '停。')?.type).toBe('scene');
  });

  it('keeps a hanging reference literal across attachments and sings the matching primary text', () => {
    const source = ['@甲', '= A', '  ^灯^ % 注', '  $唱$', '$唱$'].join('\r\n');
    const { blocks } = parseDraMark(source);
    const pair = source.indexOf('=');
    const ref = source.indexOf('$唱$');
    const primary = source.lastIndexOf('$唱$');
    expect(blocks.slice(1, 6)).toMatchObject([
      { type: 'reference', pair, value: 'A' },
      { type: 'cue', value: '灯', start: source.indexOf('^') },
      { type: 'comment', value: '% 注', start: source.indexOf('%') },
      { type: 'reference', pair, children: [{ type: 'text', value: '$唱$', start: ref, end: ref + 3 }] },
      {
        type: 'primary', pair, speakers: ['甲'], mode: 'spoken',
        children: [{ type: 'song', start: primary, end: primary + 3, children: [{ type: 'text', value: '唱' }] }],
      },
    ]);
  });

  it.each(['<div>\n@乙\n$$\n</div>', '> ^^\n> @乙\n> ^^'])('ends translation before %s', body => {
    const { blocks, diagnostics } = parseDraMark('@甲\n= A\n译。\n' + body + '\n\n后。');
    expect(diagnostics).toEqual([]);
    expect(blocks.filter(b => b.type === 'character')).toHaveLength(1);
    expect(blocks.some(b => b.type === 'cue' || b.type === 'song-start')).toBe(false);
    expect(blocks.find(b => b.type === 'translation-end')?.start).toBe('@甲\n= A\n译。\n'.length);
    expect(blocks.find(b => b.value === '后。')).toMatchObject({ type: 'dialogue', speakers: ['甲'] });
  });

  it('keeps comments and cues transparent to a primary paragraph', () => {
    const { blocks, diagnostics } = parseDraMark('@甲\n= A\n译。\n%%\n^^\n@乙\n$$\n%%\n^^\n灯暗\n^^\n后。');
    expect(diagnostics).toEqual([]);
    expect(blocks.filter(b => b.type === 'cue').map(b => b.value)).toEqual(['灯暗\n']);
    const reference = blocks.find(b => b.type === 'reference');
    expect(reference?.pair).toBeDefined();
    expect(blocks.filter(b => b.type === 'primary').map(b => b.pair)).toEqual([reference?.pair, reference?.pair]);
  });
});

describe('RC1 inline mode opacity', () => {
  it.each([
    ['a song containing a song', '$a **$b$** c$', 'song', '$b$', 'a $b$ c'],
    ['a song containing spoken text', '$a **+b+** c$', 'song', '+b+', 'a +b+ c'],
    ['spoken text containing a song', '+a **$b$** c+', 'spoken', '$b$', 'a $b$ c'],
    ['spoken text containing spoken text', '+a **+b+** c+', 'spoken', '+b+', 'a +b+ c'],
  ] as const)('does not re-recognize modes for %s across emphasis', (_label, source, type, literal, expectedVisible) => {
    const offset = 100;
    const nodes = parseInline(source, offset);

    expect(nodes).toHaveLength(1);
    const outer = nodes[0]!;
    expect(outer).toMatchObject({ type, start: offset, end: offset + source.length });
    expect(inlineNodes(outer.children).some(({ type: childType }) => childType === 'song' || childType === 'spoken')).toBe(false);
    const strong = outer.children?.find(({ type: childType }) => childType === 'strong');
    expect(strong?.children).toEqual([
      { type: 'text', value: literal, start: offset + 5, end: offset + 5 + literal.length },
    ]);
    expect(visible(outer.children)).toBe(expectedVisible);
  });

  it('keeps nested Markdown literal text, link destinations, and offsets inside a mode', () => {
    const source = '$甲 **$乙$** [+说+](https://example.org/$x$) 丙$';
    const offset = 100;
    const nodes = parseInline(source, offset);

    expect(nodes).toHaveLength(1);
    const song = nodes[0]!;
    expect(song).toMatchObject({ type: 'song', start: offset, end: offset + source.length });
    expect(inlineNodes(song.children).some(({ type }) => type === 'song' || type === 'spoken')).toBe(false);

    const strong = song.children?.find(({ type }) => type === 'strong');
    expect(strong?.children).toEqual([
      { type: 'text', value: '$乙$', start: offset + 5, end: offset + 8 },
    ]);

    const link = song.children?.find(({ type }) => type === 'link');
    expect(link).toMatchObject({ url: 'https://example.org/$x$', start: offset + 11, end: offset + 41 });
    expect(link?.children).toEqual([
      { type: 'text', value: '+说+', start: offset + 12, end: offset + 15 },
    ]);
    expect(link && source.slice(link.start - offset, link.end - offset)).toBe('[+说+](https://example.org/$x$)');
    expect(visible(song.children)).toBe('甲 $乙$ +说+ 丙');
  });

  it('preserves allowed actions and Cues while flattening nested modes', () => {
    const source = '$甲 **$乙 {转身} ^灯 $1^$** ^灯暗^ 丙$';
    const offset = 100;
    const nodes = parseInline(source, offset);

    expect(nodes.map(({ type }) => type)).toEqual(['song']);
    const song = nodes[0]!;
    expect(inlineNodes(song.children).some(({ type }) => type === 'song' || type === 'spoken')).toBe(false);

    const strong = song.children?.find(({ type }) => type === 'strong');
    expect(visible(strong?.children)).toBe('$乙 转身 灯 $1$');
    const strongNodes = inlineNodes(strong?.children);
    const action = strongNodes.find(({ type }) => type === 'action');
    const cue = strongNodes.find(({ type }) => type === 'cue');
    const outerCue = song.children?.find(({ type }) => type === 'cue');

    expect(action).toMatchObject({ start: offset + 8, end: offset + 12 });
    expect(action?.children).toEqual([
      { type: 'text', value: '转身', start: offset + 9, end: offset + 11 },
    ]);
    expect(cue).toMatchObject({ value: '灯 $1', start: offset + 13, end: offset + 19 });
    expect(outerCue).toMatchObject({ value: '灯暗', start: offset + 23, end: offset + 27 });
    expect([action, cue, outerCue].map((node) => node && source.slice(node.start - offset, node.end - offset))).toEqual([
      '{转身}',
      '^灯 $1^',
      '^灯暗^',
    ]);
  });

  it('does not re-recognize modes inside an action across Markdown', () => {
    const nodes = parseInline('{**$乙$**}', 0);

    expect(nodes.map(({ type }) => type)).toEqual(['action']);
    expect(inlineNodes(nodes).some(({ type }) => type === 'song' || type === 'spoken')).toBe(false);
    const strong = nodes[0]?.children?.find(({ type }) => type === 'strong');
    expect(strong?.children).toEqual([
      { type: 'text', value: '$乙$', start: 3, end: 6 },
    ]);
    expect(visible(strong?.children)).toBe('$乙$');
  });
});

describe('RC1 spoken toggle boundaries', () => {
  it.each(['++', '++   ', '++\t', '++ % 尾注', '++\t% 尾注', '++   % 尾注'])('toggles song mode and ownership at %j', toggle => {
    const source = `$$\n@甲\n唱。\n${toggle}\n@乙\n说。\n++\n@丙\n唱。\n$$`;
    const result = parseDraMark(source);

    expect(result.diagnostics).toEqual([]);
    expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ speakers, mode, value }) => [speakers, mode, value])).toEqual([
      [['甲'], 'song', '唱。'],
      [['乙'], 'spoken', '说。'],
      [['丙'], 'song', '唱。'],
    ]);
    const start = result.blocks.find(({ type }) => type === 'spoken-start');
    expect(start?.start).toBe(source.indexOf(toggle));
    expect(start?.children?.filter(({ type }) => type === 'comment').map(({ value }) => value)).toEqual(toggle.includes('%') ? ['% 尾注'] : []);
    expect(result.blocks.find(({ type }) => type === 'spoken-end')?.mode).toBe('spoken');
  });

  it.each(['+++', '++ 尾注', '++% 尾注', '++ \u00a0% 尾注', ' ++ % 尾注', '＋＋ % 尾注'])('keeps near-toggle line %j in the current sung line', line => {
    const source = `$$\n@甲\n唱。\n${line}\n@乙\n说。\n$$`;
    const result = parseDraMark(source);

    expect(result.diagnostics).toEqual([]);
    expect(result.blocks.some(({ type }) => type === 'spoken-start' || type === 'spoken-end')).toBe(false);
    expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ speakers, mode, value }) => [speakers, mode, value])).toEqual([
      [['甲'], 'song', '唱。'],
      [['甲'], 'song', line],
      [['乙'], 'song', '说。'],
    ]);
  });

  it('keeps a commented ++ outside a song transparent to speakers and translation', () => {
    const source = '@甲\n= Wait\n等\n++ \t % 尾注\n我。';
    const result = parseDraMark(source);
    const performed = result.blocks.filter(({ type }) => type === 'dialogue' || type === 'primary');

    expect(result.diagnostics).toEqual([]);
    expect(result.blocks.some(({ type }) => type === 'spoken-start' || type === 'spoken-end')).toBe(false);
    expect(performed.map(({ type, speakers, value }) => [type, speakers, value])).toEqual([
      ['primary', ['甲'], '等'],
      ['primary', ['甲'], '我。'],
    ]);
    expect(performed[0]?.pair).toBe(performed[1]?.pair);
    expect(result.blocks.filter(({ type }) => type === 'comment').map(({ value }) => value)).toEqual(['% 尾注']);
  });
});

describe('RC1 differential regressions', () => {
  it.each(['$ {转}唱$', '$ {转}唱$ % 注', '$唱{转} $'])('keeps the delimiters literal across an action in %j', line => {
    const { blocks } = parseDraMark('@甲\n' + line);
    const dialogue = blocks.find(block => block.type === 'dialogue');
    expect(dialogue).toMatchObject({ speakers: ['甲'], mode: 'spoken' });
    const nodes = dialogue?.children ?? [];
    expect(nodes.map(node => node.type).filter(type => type !== 'comment')).toEqual(['text', 'action', 'text']);
    expect(nodes.filter(node => node.type === 'text').map(node => node.value).join('').trimEnd())
      .toBe(line.split(' %')[0].replace('{转}', ''));
  });

  it('consumes the document BOM once and keeps a later U+FEFF and UTF-16 positions', () => {
    const source = '\ufeff@甲\r\n\ufeff台词😀';
    const { blocks } = parseDraMark(source);
    expect(blocks[0]).toMatchObject({ type: 'character', speakers: ['甲'], start: 1 });
    expect(blocks[1].children).toEqual([{ type: 'text', value: '\ufeff台词😀', start: 5, end: source.length }]);
  });

  it('preserves U+FEFF at the start of an inline fragment', () => {
    const { blocks } = parseDraMark('@甲\n$\ufeff乙$');
    expect(blocks[1].children).toMatchObject([
      { type: 'song', children: [{ type: 'text', value: '\ufeff乙', start: 4, end: 6 }] },
    ]);
  });
});
