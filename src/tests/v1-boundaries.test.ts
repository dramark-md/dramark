import { describe, expect, it } from 'vitest';
import { parseDraMark } from '../v1/index.js';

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
