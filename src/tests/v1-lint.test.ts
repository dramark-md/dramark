import { describe, expect, it } from 'vitest';
import { lintDraMark } from '../v1/lint.js';
import { parseDraMark } from '../v1/index.js';

describe('v1 optional Lint', () => {
  it('hints at a nested mode pair without changing parsing', () => {
    const source = '@甲\n$今天+等等！+真好$';
    const result = parseDraMark(source);
    const issues = lintDraMark(result);
    expect(issues.map(({ code, severity }) => [code, severity])).toEqual([['NESTED_MODE', 'hint']]);
    expect(source.slice(issues[0]?.start, issues[0]?.end)).toBe('+等等！+');
    expect(parseDraMark(source)).toEqual(result);
  });

  it('hints at adjacent digit arithmetic once and skips escaped or spaced plus signs', () => {
    const source = '$$\n@甲\n1+2+3\n1\\+2\\+3\n1 + 2 + 3\n$$';
    const issues = lintDraMark(parseDraMark(source));
    expect(issues.map(({ code, severity }) => [code, severity])).toEqual([['ARITHMETIC_PLUS', 'hint']]);
    expect(source.slice(issues[0]?.start, issues[0]?.end)).toBe('+2+');
  });

  it('does not duplicate the arithmetic hint as a nested-mode hint', () => {
    const source = '$$\n@甲\n1+2+3\n$$';
    expect(lintDraMark(parseDraMark(source)).map(({ code }) => code)).toEqual(['ARITHMETIC_PLUS']);
  });

  it('does not lint literal adjacent pluses or nonnumeric plus pairs as arithmetic', () => {
    const adjacent = lintDraMark(parseDraMark('@甲\n$C++$'));
    expect(adjacent.some(({ code }) => code === 'NESTED_MODE' || code === 'ARITHMETIC_PLUS')).toBe(false);
    const words = lintDraMark(parseDraMark('$$\n@甲\n1+word+2\n$$'));
    expect(words.some(({ code }) => code === 'ARITHMETIC_PLUS')).toBe(false);
  });

  it('hints at a sung arithmetic expression once', () => {
    const source = '$$\n@甲\n$1+2+3$\n$$';
    const issues = lintDraMark(parseDraMark(source));
    expect(issues.map(({ code }) => code)).toEqual(['ARITHMETIC_PLUS']);
    expect(source.slice(issues[0]?.start, issues[0]?.end)).toBe('+2+');
  });

  it('reports action warnings and hints once, with literal source spans', () => {
    const source = '@甲\n{起身\n转身}\n{转身｝\n{转身{微笑}}';
    const issues = lintDraMark(parseDraMark(source));
    expect(issues.map(({ code, severity }) => [code, severity])).toEqual([
      ['UNMATCHED_ACTION', 'warning'],
      ['UNMATCHED_ACTION', 'warning'],
      ['MISMATCHED_ACTION', 'hint'],
      ['NESTED_ACTION', 'hint'],
    ]);
    expect(issues.map(({ start, end }) => source.slice(start, end))).toEqual(['{', '}', '{转身｝', '{转身{微笑}}']);
  });

  it('masks escaped actions, code, Cue, and comments from brace diagnostics', () => {
    const source = '@甲\n\\{起身\n`{代码}`\n^LX {^\n% {\n{动作}';
    const issues = lintDraMark(parseDraMark(source));
    expect(issues).toEqual([]);
  });

  it('preserves parser results and emits no hints for isolated plus signs', () => {
    const source = '@甲\n甲$乙 + 丙 ^ 丁\n继续。';
    const result = parseDraMark(source);
    expect(lintDraMark(result)).toEqual([]);
    expect(parseDraMark(source)).toEqual(result);
  });

  it('preserves UTF-16 offsets after non-BMP characters', () => {
    const source = '@甲\n😀{动作';
    const issues = lintDraMark(parseDraMark(source));
    expect(issues).toHaveLength(1);
    expect(source.slice(issues[0]?.start, issues[0]?.end)).toBe('{');
    expect(issues[0]?.start).toBe(source.indexOf('{'));
  });
});
