import { describe, expect, it } from 'vitest';
import { lintDraMark, parseDraMark } from '../v1/index.js';
import type { ParseResult } from '../v1/index.js';

function lintSummary(source: string): Array<[string, string, string]> {
  return lintDraMark(parseDraMark(source)).map(({ code, severity, start, end }) => [
    code,
    severity,
    source.slice(start, end),
  ]);
}

describe('v1 REDUNDANT_MODE lint', () => {
  it('reports each redundant spoken span once with delimiters included', () => {
    const source = '@甲\n+你好+，+再见+\n+第三段+';
    const issues = lintDraMark(parseDraMark(source));

    expect(issues.map(({ code, severity }) => [code, severity])).toEqual([
      ['REDUNDANT_MODE', 'warning'],
      ['REDUNDANT_MODE', 'warning'],
      ['REDUNDANT_MODE', 'warning'],
    ]);
    expect(issues.map(({ start, end }) => source.slice(start, end))).toEqual([
      '+你好+',
      '+再见+',
      '+第三段+',
    ]);
    expect(issues.map(({ start }) => start)).toEqual([
      source.indexOf('+你好+'),
      source.indexOf('+再见+'),
      source.indexOf('+第三段+'),
    ]);
  });

  it('follows paragraph defaults across songs and ++ sections', () => {
    const source = [
      '@甲',
      '+曲外念白+',
      '$$',
      '@乙',
      '+曲中念白+',
      '++',
      '@丙',
      '+念白段冗余+',
      '++',
      '@丁',
      '$默认演唱冗余$',
      '$$',
      '@戊',
      '$曲外演唱$',
      '+曲外再说+',
      '++',
      '+曲外仍念白+',
    ].join('\n');

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '+曲外念白+'],
      ['REDUNDANT_MODE', 'warning', '+念白段冗余+'],
      ['REDUNDANT_MODE', 'warning', '$默认演唱冗余$'],
      ['REDUNDANT_MODE', 'warning', '+曲外再说+'],
      ['REDUNDANT_MODE', 'warning', '+曲外仍念白+'],
    ]);
  });

  it('keeps spoken-section defaults across paragraphs and speaker changes until ++', () => {
    const source = [
      '$$',
      '++',
      '@甲',
      '+第一段+',
      '@@',
      '',
      '@乙',
      '+第二段+',
      '++',
      '@丙',
      '$恢复演唱$',
      '$$',
    ].join('\n');

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '+第一段+'],
      ['REDUNDANT_MODE', 'warning', '+第二段+'],
      ['REDUNDANT_MODE', 'warning', '$恢复演唱$'],
    ]);
  });

  it('restores spoken defaults when a root heading ends a song', () => {
    const source = '$$\n@甲\n$歌$\n## 第二场\n@乙\n+说+';

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '$歌$'],
      ['REDUNDANT_MODE', 'warning', '+说+'],
    ]);
  });

  it('checks translation body spans but not reference text', () => {
    const source = [
      '@甲',
      '= +原文+',
      '+译文+',
      '$$',
      '@乙',
      '= $原文$',
      '$译文$',
      '$$',
    ].join('\n');

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '+译文+'],
      ['REDUNDANT_MODE', 'warning', '$译文$'],
    ]);
  });

  it('does not assign a redundant default to unowned scene text', () => {
    const source = [
      '@甲',
      '@@',
      '+灯亮+',
      '$$',
      '@乙',
      '$歌$',
      '@@',
      '$灯暗$',
      '++',
      '+停顿+',
      '$$',
    ].join('\n');

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '$歌$'],
    ]);
  });

  it.each([
    ['opposite mode outside a song', '@甲\n$唱$'],
    ['opposite mode inside a song', '$$\n@甲\n+说+\n$$'],
    ['opposite mode inside a spoken section', '$$\n++\n@甲\n$唱$\n++\n$$'],
    ['escaped spoken markers', '@甲\n\\+你好\\+'],
    ['escaped song markers in a song', '$$\n@甲\n\\$你好\\$\n$$'],
    ['unpaired spoken marker', '@甲\n+你好'],
    ['unpaired song marker in a song', '$$\n@甲\n$你好\n$$'],
    ['whitespace before a closing marker', '@甲\n+你好 +'],
    ['whitespace after an opening marker', '$$\n@甲\n$ 你好$\n$$'],
    ['spaced plus in spoken text', '@甲\n前文 + 你好+'],
    ['a Markdown list item', '@甲\n+ 一项'],
    ['inline code outside a song', '@甲\n`+代码+`'],
    ['an action outside a song', '@甲\n{+动作+}'],
    ['a Cue outside a song', '@甲\n^+提示+^'],
    ['a line comment outside a song', '@甲\n% +注释+'],
    ['a link destination outside a song', '@甲\n[链接](https://example.com/+路径+)'],
    ['inline code in a song', '$$\n@甲\n`$代码$`\n$$'],
    ['an action in a song', '$$\n@甲\n{$动作$}\n$$'],
    ['a Cue in a song', '$$\n@甲\n^$提示$^\n$$'],
    ['a line comment in a song', '$$\n@甲\n% $注释$\n$$'],
    ['a link destination in a song', '$$\n@甲\n[链接](https://example.com/$路径$)\n$$'],
    ['a block comment in a song', '$$\n@甲\n%%\n$注释$\n%%\n$$'],
    ['a multi-line Cue in a song', '$$\n@甲\n^^\n$提示$\n^^\n$$'],
    ['a fenced code block in a song', '$$\n@甲\n```\n$围栏$\n```\n$$'],
    ['a raw HTML block in a song', '$$\n@甲\n<div>\n$提示$\n</div>\n$$'],
  ])('does not report redundant modes for %s', (_label, source) => {
    expect(lintDraMark(parseDraMark(source))).toEqual([]);
  });

  it('reports redundant markers inside Markdown text without including link destinations', () => {
    const source = '@甲\n+你**好**+ **+再见+** [+第三+](https://example.com/+路径+)';

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '+你**好**+'],
      ['REDUNDANT_MODE', 'warning', '+再见+'],
      ['REDUNDANT_MODE', 'warning', '+第三+'],
    ]);
  });

  it.each([
    ['inline code inside strong', '$**`1+2+3`**$'],
    ['inline code inside a link', '$[`1+2+3`](https://example.com)$'],
    ['an action inside emphasis', '$*{1+2+3}*$'],
    ['a Cue inside strong', '$**^1+2+3^**$'],
    ['inline HTML inside emphasis', '$*<span title="1+2+3">x</span>*$'],
  ])('keeps the outer redundant warning when protected content in %s contains pluses', (_label, line) => {
    const source = `$$\n@甲\n${line}\n$$`;

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', line],
    ]);
  });

  it.each([
    ['strong', '$**1+2+3**$'],
    ['a link', '$[**1+2+3**](https://example.com)$'],
  ])('still reports arithmetic inside visible Markdown text in %s', (_label, line) => {
    const source = `$$\n@甲\n${line}\n$$`;

    expect(lintSummary(source)).toEqual([
      ['ARITHMETIC_PLUS', 'hint', '+2+'],
    ]);
  });

  it('keeps nested-mode hints instead of adding redundant warnings to the same span', () => {
    const source = '@甲\n+普通+ +甲$乙$丙+\n$甲+乙+丙$';

    expect(lintSummary(source)).toEqual([
      ['REDUNDANT_MODE', 'warning', '+普通+'],
      ['NESTED_MODE', 'hint', '$乙$'],
      ['NESTED_MODE', 'hint', '+乙+'],
    ]);

    const inSong = '$$\n@甲\n$甲+乙+丙$\n$$';
    expect(lintSummary(inSong)).toEqual([
      ['NESTED_MODE', 'hint', '+乙+'],
    ]);
  });

  it('keeps arithmetic hints instead of adding redundant warnings to ambiguous spans', () => {
    const inSong = '$$\n@甲\n$安全$ $1+2+3$\n$$';
    expect(lintSummary(inSong)).toEqual([
      ['REDUNDANT_MODE', 'warning', '$安全$'],
      ['ARITHMETIC_PLUS', 'hint', '+2+'],
    ]);

    const outsideSong = '@甲\n1+2+3';
    expect(lintSummary(outsideSong)).toEqual([
      ['ARITHMETIC_PLUS', 'hint', '+2+'],
    ]);
  });

  it('reports only the outer mode when lint receives a nested mode node', () => {
    const source = '$甲 **$乙$** 丙$';
    const result: ParseResult = {
      source,
      diagnostics: [],
      blocks: [{
        type: 'dialogue',
        start: 0,
        end: source.length,
        speakers: ['甲'],
        mode: 'song',
        children: [{
          type: 'song',
          start: 0,
          end: source.length,
          children: [{
            type: 'strong',
            start: 3,
            end: 10,
            children: [{
              type: 'song',
              start: 5,
              end: 8,
              children: [],
            }],
          }],
        }],
      }],
    };

    expect(lintDraMark(result).map(({ code, severity, start, end }) => [
      code,
      severity,
      source.slice(start, end),
    ])).toEqual([
      ['REDUNDANT_MODE', 'warning', source],
    ]);
  });

  it('reports UTF-16 spans with delimiters across CRLF and non-BMP text', () => {
    const source = '😀\r\n@甲\r\n+你好+\r\n$$\r\n@乙\r\n$唱$\r\n$$';
    const issues = lintDraMark(parseDraMark(source));

    expect(issues.map(({ code, severity, start, end }) => ({ code, severity, start, end }))).toEqual([
      { code: 'REDUNDANT_MODE', severity: 'warning', start: 8, end: 12 },
      { code: 'REDUNDANT_MODE', severity: 'warning', start: 22, end: 25 },
    ]);
    expect(source.slice(8, 12)).toBe('+你好+');
    expect(source.slice(22, 25)).toBe('$唱$');
  });

  it('reports redundant modes without mutating the source or parse result', () => {
    const source = '@甲\n+你好+\n$$\n@乙\n$唱$\n$$';
    const result = parseDraMark(source);
    const snapshot = structuredClone(result);
    const issues = lintDraMark(result);

    expect(issues.map(({ code, severity }) => [code, severity])).toEqual([
      ['REDUNDANT_MODE', 'warning'],
      ['REDUNDANT_MODE', 'warning'],
    ]);
    expect(result).toEqual(snapshot);
    expect(result.source).toBe(source);
    expect(parseDraMark(source)).toEqual(result);
    expect(lintDraMark(result)).toEqual(issues);
  });
});
