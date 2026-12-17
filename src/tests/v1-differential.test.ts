import { describe, expect, it } from 'vitest';
import { lintDraMark, parseDraMark } from '../v1/index.js';
import { compare } from './diff/compare.js';
import type { Parser } from './diff/compare.js';
import { corpus, fenceCases, generate } from './diff/corpus.js';
import { reduceSource } from './diff/reduce.js';

const baseline = { parseDraMark, lintDraMark };

describe('RC1 differential checks', () => {
  it('replays a seed without depending on the run length and gives cases distinct IDs', () => {
    const short = [...generate(42, 5)];
    expect([...generate(42, 10)].slice(0, 5)).toEqual(short);
    expect([...generate(43, 5)]).not.toEqual(short);
    const ids = [...corpus(42, 5)].map(example => example.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('checks full parser output and Lint separately', () => {
    const source = '@甲\n+走+';
    expect(compare(baseline, baseline, source)).toBeUndefined();
    expect(compare(baseline, { parseDraMark, lintDraMark: () => [] }, source)?.path).toBe('lint[0]');
    const changed: Parser = {
      ...baseline,
      parseDraMark(text) {
        const result = parseDraMark(text);
        result.blocks[1].speakers = ['乙'];
        return result;
      },
    };
    expect(compare(baseline, changed, source)?.path).toBe('parse.blocks[1].speakers[0]');
  });

  it('detects shared contract violations, even when both outputs match', () => {
    const mutates: Parser = {
      parseDraMark,
      lintDraMark(result) {
        result.blocks[0].speakers.push('乙');
        return [];
      },
    };
    expect(compare(mutates, mutates, '@甲')?.signature).toContain('lint-mutation');
    const badRange: Parser = {
      ...baseline,
      parseDraMark(text) {
        const result = parseDraMark(text);
        result.blocks[0].end = text.length + 1;
        return result;
      },
    };
    expect(compare(badRange, badRange, '😀')?.signature).toContain('range');
  });

  it('shrinks a changed speaker without switching to an exception or splitting CRLF and emoji', () => {
    const changed: Parser = {
      ...baseline,
      parseDraMark(text) {
        if (!text.includes('😀')) throw new Error('unrelated');
        const result = parseDraMark(text);
        for (const block of result.blocks) {
          if (block.type === 'dialogue' && block.value === '😀') block.speakers = ['乙'];
        }
        return result;
      },
    };
    const source = '前\r\n@甲\r\n😀\r\n后';
    const check = (text: string) => compare(baseline, changed, text)?.signature;
    const signature = check(source);
    expect(signature).toContain('speakers');
    expect(check('')).toContain('parse-threw');
    expect(reduceSource(source, text => check(text) === signature)).toBe('@甲\r\n😀');
  });
});

describe('RC1 boundary witnesses', () => {
  it.each(fenceCases)('$id keeps the outside Cue unclosed and the following dialogue audible', ({ source }) => {
    const { blocks, diagnostics } = parseDraMark(source);
    expect(diagnostics.map(({ code, start }) => [code, start])).toEqual([['UNCLOSED_TECH_CUE', source.lastIndexOf('^^')]]);
    expect(blocks.filter(block => block.type === 'dialogue')).toMatchObject([
      { speakers: ['乙'], mode: 'spoken', start: source.indexOf('走。'), children: [{ type: 'text', value: '走。' }] },
    ]);
  });

  it.each([
    ['^^\n@乙', '乙', []],
    ['@乙\n^^', '甲', []],
    ['@乙', '乙', ['UNCLOSED_TECH_CUE']],
  ] as const)('tracks a speaker across a moved or missing closer %j', (closing, speaker, codes) => {
    const { blocks, diagnostics } = parseDraMark('$$ 归航\n@甲\n等。\n^^\n换景\n' + closing + '\n走。\n$$');
    expect(diagnostics.map(d => d.code)).toEqual(codes);
    expect(blocks.filter(block => block.value === '走。')).toMatchObject([
      { type: 'dialogue', speakers: [speaker], mode: 'song' },
    ]);
  });
});
