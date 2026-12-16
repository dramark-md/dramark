import { describe, expect, test } from 'vitest';
import { lintBraces } from '../v1/braces.js';

describe('lintBraces', () => {
  test('accepts plain text, empty actions, and ASCII actions mixed with literal punctuation', () => {
    expect(lintBraces('', 0)).toEqual([]);
    expect(lintBraces('plain text', 12)).toEqual([]);
    expect(lintBraces('{}', 0)).toEqual([]);
    expect(lintBraces('｛｝', 0)).toEqual([]);
    expect(lintBraces('{a}｛b｝{}{}', 0)).toEqual([]);
  });

  test('ignores escaped braces and respects backslash parity', () => {
    expect(lintBraces('\\{x\\} \\｛y\\｝', 0)).toEqual([]);
    expect(lintBraces('\\{x}', 0)).toEqual([
      { start: 3, end: 4, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('\\｛y｝', 0)).toEqual([]);
    expect(lintBraces('{x\\}', 0)).toEqual([
      { start: 0, end: 1, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('{x\\\\}', 0)).toEqual([]);
    expect(lintBraces('{x\\\\\\}', 0)).toEqual([
      { start: 0, end: 1, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('\\\\{x', 7)).toEqual([
      { start: 9, end: 10, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('\\\\\\{x', 0)).toEqual([]);
    expect(lintBraces('\\\\｛y｝', 0)).toEqual([]);
  });

  test('reports unmatched brackets separately in source order with offsets', () => {
    expect(lintBraces('}x{y', 3)).toEqual([
      { start: 3, end: 4, severity: 'warning', code: 'UNMATCHED_ACTION' },
      { start: 5, end: 6, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('}{｛', 0)).toEqual([
      { start: 0, end: 1, severity: 'warning', code: 'UNMATCHED_ACTION' },
      { start: 1, end: 2, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('{{a', 0)).toEqual([
      { start: 0, end: 1, severity: 'warning', code: 'UNMATCHED_ACTION' },
      { start: 1, end: 2, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('{a}}', 0)).toEqual([
      { start: 3, end: 4, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('｛a｝}', 0)).toEqual([
      { start: 3, end: 4, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
  });

  test('uses absolute UTF-16 offsets including surrogate pairs', () => {
    expect(lintBraces('😀{x', 100)).toEqual([
      { start: 102, end: 103, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('x}😀', 7)).toEqual([
      { start: 8, end: 9, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('😀{x｝', 0)).toEqual([
      { start: 2, end: 3, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
  });

  test('only ASCII braces participate in pairing and nesting', () => {
    expect(lintBraces('｛x}', 5)).toEqual([
      { start: 7, end: 8, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('{a｛b｝c}', 0)).toEqual([]);
    expect(lintBraces('｛a｛b｝｝', 0)).toEqual([]);
  });

  test('reports a nested action once without warning for its leftover closer', () => {
    expect(lintBraces('{a{b}}', 10)).toEqual([
      { start: 10, end: 16, severity: 'hint', code: 'NESTED_ACTION' },
    ]);
    expect(lintBraces('{a{b}', 10)).toEqual([
      { start: 10, end: 15, severity: 'hint', code: 'NESTED_ACTION' },
    ]);
    expect(lintBraces('{a{b} c}', 0)).toEqual([
      { start: 0, end: 8, severity: 'hint', code: 'NESTED_ACTION' },
    ]);
    expect(lintBraces('{a{b}{c}}', 0)).toEqual([
      { start: 0, end: 9, severity: 'hint', code: 'NESTED_ACTION' },
    ]);
    expect(lintBraces('{a{b{c}}}', 0)).toEqual([
      { start: 0, end: 9, severity: 'hint', code: 'NESTED_ACTION' },
    ]);
  });

  test('still warns for standalone closers around a nested action', () => {
    expect(lintBraces('x} {a{b}} }', 0)).toEqual([
      { start: 1, end: 2, severity: 'warning', code: 'UNMATCHED_ACTION' },
      { start: 3, end: 9, severity: 'hint', code: 'NESTED_ACTION' },
      { start: 10, end: 11, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('{a{b}}} }', 0)).toEqual([
      { start: 0, end: 6, severity: 'hint', code: 'NESTED_ACTION' },
      { start: 6, end: 7, severity: 'warning', code: 'UNMATCHED_ACTION' },
      { start: 8, end: 9, severity: 'warning', code: 'UNMATCHED_ACTION' },
    ]);
    expect(lintBraces('{a{b}｝', 0)).toEqual([
      { start: 0, end: 5, severity: 'hint', code: 'NESTED_ACTION' },
    ]);
  });

  test('handles long lines of unmatched braces', () => {
    const opens = '{x'.repeat(20000);
    const unmatched = lintBraces(opens, 5);
    expect(unmatched).toHaveLength(20000);
    expect(unmatched[0]).toEqual({
      start: 5,
      end: 6,
      severity: 'warning',
      code: 'UNMATCHED_ACTION',
    });
    expect(unmatched[19999]).toEqual({
      start: 40003,
      end: 40004,
      severity: 'warning',
      code: 'UNMATCHED_ACTION',
    });
  });
});
