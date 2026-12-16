import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FoldRange, Snapshot } from '../contracts.js';
import { analyzeSource, lineInfoAtOffset } from '../libdramark/index.js';
import { computeFoldingRanges } from './folding.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

function makeSnapshot(source: string): Snapshot {
  const analyzed = analyzeSource(source);
  return {
    uri: 'file:///test.dramark',
    version: 1,
    source,
    result: analyzed.result,
    lint: analyzed.lint,
    model: analyzed.model,
  };
}

function expectFoldInvariants(snapshot: Snapshot, folds: readonly FoldRange[]): void {
  const sourceLength = snapshot.source.length;
  const seen = new Set<string>();
  for (let index = 0; index < folds.length; index += 1) {
    const fold = folds[index]!;
    expect(fold.start).toBeGreaterThanOrEqual(0);
    expect(fold.start).toBeLessThan(fold.end);
    expect(fold.end).toBeLessThanOrEqual(sourceLength);
    const startLine = lineInfoAtOffset(snapshot.source, snapshot.model.lineStarts, fold.start).line;
    const endLine = lineInfoAtOffset(snapshot.source, snapshot.model.lineStarts, fold.end - 1).line;
    expect(endLine).toBeGreaterThan(startLine);
    expect(fold.kind === 'comment' || fold.kind === 'region').toBe(true);
    const key = `${fold.start}:${fold.end}`;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
    const previous = folds[index - 1];
    if (previous) {
      expect(previous.start < fold.start || (previous.start === fold.start && previous.end >= fold.end)).toBe(true);
      const disjoint = previous.end <= fold.start;
      const nested = previous.start <= fold.start && fold.end <= previous.end;
      expect(disjoint || nested).toBe(true);
    }
    for (let nextIndex = index + 1; nextIndex < folds.length; nextIndex += 1) {
      const next = folds[nextIndex]!;
      const disjoint = fold.end <= next.start;
      const nested = fold.start <= next.start && next.end <= fold.end;
      expect(disjoint || nested).toBe(true);
    }
  }
}

describe('folding ranges', () => {
  it('folds heading sections and songs in the acceptance fixture', () => {
    const snapshot = makeSnapshot(fixtureSource);
    const folds = computeFoldingRanges(snapshot);
    expectFoldInvariants(snapshot, folds);
    expect(folds).toEqual([
      { start: 86, end: 150, kind: 'region' },
      { start: 100, end: 150, kind: 'region' },
    ]);
  });

  it('folds heading sections through content and songs but excludes the next same-level heading', () => {
    const source = '# A\ntext\n$$ 歌\n唱\n$$\n# B\ntext\n';
    const snapshot = makeSnapshot(source);
    const folds = computeFoldingRanges(snapshot);
    expectFoldInvariants(snapshot, folds);
    const nextHeading = source.indexOf('# B');
    expect(folds).toEqual([
      { start: 0, end: nextHeading, kind: 'region' },
      { start: source.indexOf('$$ 歌'), end: nextHeading, kind: 'region' },
      { start: nextHeading, end: source.length, kind: 'region' },
    ]);

    const singleLine = '# A\n# B\n';
    const singleSnapshot = makeSnapshot(singleLine);
    expect(computeFoldingRanges(singleSnapshot)).toEqual([]);
  });

  it('folds implicit heading ends and unclosed songs to EOF without crossing', () => {
    const implicit = '# A\r\n$$ 歌\r\n唱\r\n# B\r\n@甲\r\n台词\r\n';
    const implicitSnapshot = makeSnapshot(implicit);
    const implicitFolds = computeFoldingRanges(implicitSnapshot);
    expectFoldInvariants(implicitSnapshot, implicitFolds);
    const headingBStart = implicit.indexOf('# B');
    expect(implicitFolds).toEqual([
      { start: 0, end: headingBStart, kind: 'region' },
      { start: implicit.indexOf('$$ 歌'), end: headingBStart, kind: 'region' },
      { start: headingBStart, end: implicit.length, kind: 'region' },
    ]);

    const unclosed = '$$ 未\n唱\n';
    const unclosedSnapshot = makeSnapshot(unclosed);
    const unclosedFolds = computeFoldingRanges(unclosedSnapshot);
    expectFoldInvariants(unclosedSnapshot, unclosedFolds);
    expect(unclosedFolds).toEqual([{ start: 0, end: unclosed.length, kind: 'region' }]);

    const untitled = '$$\n唱\n$$\n';
    const untitledSnapshot = makeSnapshot(untitled);
    const untitledFolds = computeFoldingRanges(untitledSnapshot);
    expectFoldInvariants(untitledSnapshot, untitledFolds);
    expect(untitledFolds).toEqual([{ start: 0, end: untitled.length, kind: 'region' }]);
  });

  it('folds multi-line cues and block comments while ignoring inline attachments', () => {
    const source = '^^\n灯暗\n^^\n%%\n注释\n%%\n';
    const snapshot = makeSnapshot(source);
    const folds = computeFoldingRanges(snapshot);
    expectFoldInvariants(snapshot, folds);
    expect(folds).toEqual([
      { start: 0, end: 9, kind: 'region' },
      { start: 9, end: source.length, kind: 'comment' },
    ]);

    for (const inline of ['@甲\n台词 ^提示^ % 注\n', '^提示^\n', '@甲\n= 原文\n^提示^ % 注\n译文\n']) {
      const inlineSnapshot = makeSnapshot(inline);
      expectFoldInvariants(inlineSnapshot, computeFoldingRanges(inlineSnapshot));
      expect(computeFoldingRanges(inlineSnapshot)).toEqual([]);
    }
  });

  it('deduplicates duplicated cue and comment block attachments', () => {
    const source = '^^\n灯暗\n^^\n%%\n注释\n%%\n';
    const analyzed = analyzeSource(source);
    const duplicated: Snapshot = {
      uri: 'file:///duplicate.dramark',
      version: 1,
      source,
      result: {
        source: analyzed.result.source,
        blocks: [...analyzed.result.blocks, ...analyzed.result.blocks],
        diagnostics: analyzed.result.diagnostics,
      },
      lint: analyzed.lint,
      model: analyzed.model,
    };
    expect(computeFoldingRanges(duplicated)).toEqual(computeFoldingRanges(makeSnapshot(source)));
  });

  it('handles CRLF, BOM, and physical line checks', () => {
    const source = '\uFEFF# 标题\r\n@甲\r\n$$ 歌\r\n唱\r\n$$\r\n';
    const snapshot = makeSnapshot(source);
    const folds = computeFoldingRanges(snapshot);
    expectFoldInvariants(snapshot, folds);
    expect(folds).toEqual([
      { start: source.indexOf('# 标题'), end: source.length, kind: 'region' },
      { start: source.indexOf('$$ 歌'), end: source.length, kind: 'region' },
    ]);

    const singleLineSong = '$$ 单\n';
    expect(computeFoldingRanges(makeSnapshot(singleLineSong))).toEqual([]);
  });

  it('maintains nested or disjoint fold invariants across complex documents', () => {
    const documents = [
      fixtureSource,
      '# 一\n## 二\n$$ 甲\n唱\n$$\n### 三\n$$ 乙\n唱\n$$\n## 四\n%%\n注\n%%\n# 五\n^^\n灯\n^^\n',
      '# A\r\n$$ 未\r\n唱\r\n# B\r\n%%\r\n注\r\n%%\r\n',
      '$$ 开\n^^\n提示\n^^\n%%\n注释\n%%\n# 终\n',
      '^^\n多行\ncue\n^^\n%%\n块注释\n%%\n',
    ];
    for (const source of documents) {
      const snapshot = makeSnapshot(source);
      const folds = computeFoldingRanges(snapshot);
      expectFoldInvariants(snapshot, folds);
    }
  });
});
