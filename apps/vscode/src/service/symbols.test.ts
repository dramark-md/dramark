import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DocumentSymbolNode, Snapshot, Span } from '../contracts.js';
import { analyzeSource } from '../libdramark/index.js';
import { computeDocumentSymbols } from './symbols.js';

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

function collectSymbols(snapshot: Snapshot, locale = 'zh-CN'): readonly DocumentSymbolNode[] {
  return computeDocumentSymbols(snapshot, locale);
}

function expectSymbolInvariants(snapshot: Snapshot, nodes: readonly DocumentSymbolNode[]): void {
  const sourceLength = snapshot.source.length;
  const visit = (node: DocumentSymbolNode, parentSpan: Span | undefined): void => {
    expect(node.kind === 'heading' || node.kind === 'song').toBe(true);
    expect(node.name.length).toBeGreaterThan(0);
    expect(node.span.start).toBeGreaterThanOrEqual(0);
    expect(node.span.start).toBeLessThanOrEqual(node.span.end);
    expect(node.span.end).toBeLessThanOrEqual(sourceLength);
    expect(node.selectionSpan.start).toBeGreaterThanOrEqual(node.span.start);
    expect(node.selectionSpan.end).toBeLessThanOrEqual(node.span.end);
    expect(node.selectionSpan.start).toBeLessThanOrEqual(node.selectionSpan.end);
    if (parentSpan !== undefined) {
      expect(node.span.start).toBeGreaterThanOrEqual(parentSpan.start);
      expect(node.span.end).toBeLessThanOrEqual(parentSpan.end);
    }
    let previousStart = -1;
    for (const child of node.children) {
      expect(child.span.start).toBeGreaterThanOrEqual(previousStart);
      previousStart = child.span.start;
      visit(child, node.span);
    }
  };
  let previousStart = -1;
  for (const node of nodes) {
    expect(node.span.start).toBeGreaterThanOrEqual(previousStart);
    previousStart = node.span.start;
    visit(node, undefined);
  }
}

describe('document symbols from headings and songs', () => {
  it('localizes untitled placeholders and falls back to English', () => {
    const source = '#\n$$\n唱\n$$\n';
    const snapshot = makeSnapshot(source);
    expect(collectSymbols(snapshot, 'en').map((node) => node.name)).toEqual(['Untitled heading']);
    expect(collectSymbols(snapshot, 'en')[0]?.children.map((node) => node.name)).toEqual(['Untitled song']);
    expect(collectSymbols(snapshot, 'zh-SG')[0]?.children.map((node) => node.name)).toEqual(['未命名歌曲']);
    expect(collectSymbols(snapshot, 'fr-FR')[0]?.children.map((node) => node.name)).toEqual(['Untitled song']);
  });

  it('builds the acceptance outline with a heading and its child song', () => {
    const snapshot = makeSnapshot(fixtureSource);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    expect(nodes).toHaveLength(1);
    const heading = nodes[0]!;
    expect(heading).toMatchObject({
      name: '码头',
      kind: 'heading',
      span: { start: 86, end: 150 },
      selectionSpan: { start: 88, end: 90 },
    });
    expect(heading.children).toHaveLength(1);
    expect(heading.children[0]).toEqual({
      name: '起航',
      kind: 'song',
      span: { start: 100, end: 150 },
      selectionSpan: { start: 103, end: 105 },
      children: [],
    });
    expect(fixtureSource.slice(heading.selectionSpan.start, heading.selectionSpan.end)).toBe('码头');
    expect(fixtureSource.slice(heading.children[0]!.selectionSpan.start, heading.children[0]!.selectionSpan.end)).toBe('起航');
  });

  it('uses stable readable placeholders for untitled headings and songs', () => {
    const untitledSong = '$$\n唱\n$$\n';
    const songSnapshot = makeSnapshot(untitledSong);
    const songNodes = collectSymbols(songSnapshot);
    expectSymbolInvariants(songSnapshot, songNodes);
    expect(songNodes).toEqual([
      {
        name: '未命名歌曲',
        kind: 'song',
        span: { start: 0, end: untitledSong.length },
        selectionSpan: { start: 0, end: 2 },
        children: [],
      },
    ]);

    const emptyHeading = '#\n';
    const headingSnapshot = makeSnapshot(emptyHeading);
    const headingNodes = collectSymbols(headingSnapshot);
    expectSymbolInvariants(headingSnapshot, headingNodes);
    expect(headingNodes).toHaveLength(1);
    expect(headingNodes[0]).toMatchObject({
      name: '未命名标题',
      kind: 'heading',
      span: { start: 0, end: emptyHeading.length },
      selectionSpan: { start: 1, end: 1 },
    });
  });

  it('keeps songs before the first heading at top level and nests songs that follow headings', () => {
    const source = '$$ 前\n唱\n$$\n# A\n@甲\n台词\n';
    const snapshot = makeSnapshot(source);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    expect(nodes.map((node) => [node.kind, node.name])).toEqual([
      ['song', '前'],
      ['heading', 'A'],
    ]);
    expect(nodes[0]!.span).toEqual({ start: 0, end: source.indexOf('# A') });
    expect(nodes[1]!.span).toEqual({ start: source.indexOf('# A'), end: source.length });

    const closedByHeading = '$$ 前\n唱\n# A\n@甲\n台词\n';
    const closedSnapshot = makeSnapshot(closedByHeading);
    const closedNodes = collectSymbols(closedSnapshot);
    expectSymbolInvariants(closedSnapshot, closedNodes);
    expect(closedNodes.map((node) => [node.kind, node.name])).toEqual([
      ['song', '前'],
      ['heading', 'A'],
    ]);
    expect(closedNodes[0]!.span).toEqual({ start: 0, end: closedByHeading.indexOf('# A') });
  });

  it('nests headings by level and places songs inside the deepest active heading section', () => {
    const source = '# 一\n## 二\n### 三\n## 四\n# 五\n';
    const snapshot = makeSnapshot(source);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    expect(nodes.map((node) => node.name)).toEqual(['一', '五']);
    expect(nodes[0]!.children.map((node) => node.name)).toEqual(['二', '四']);
    expect(nodes[0]!.children[0]!.children.map((node) => node.name)).toEqual(['三']);
    expect(nodes[1]!.children).toEqual([]);
    expect(nodes[0]!.span).toEqual({ start: 0, end: source.indexOf('# 五') });
    expect(nodes[0]!.children[0]!.span).toEqual({
      start: source.indexOf('## 二'),
      end: source.indexOf('## 四'),
    });
    expect(nodes[0]!.children[0]!.children[0]!.span).toEqual({
      start: source.indexOf('### 三'),
      end: source.indexOf('## 四'),
    });
    expect(nodes[0]!.children[0]!.selectionSpan).toEqual({
      start: source.indexOf('二'),
      end: source.indexOf('二') + 1,
    });

    const withSongs = '# A\n$$ 一\n唱\n$$\n## B\n$$ 二\n唱\n$$\n# C\n';
    const songSnapshot = makeSnapshot(withSongs);
    const songNodes = collectSymbols(songSnapshot);
    expectSymbolInvariants(songSnapshot, songNodes);
    expect(songNodes.map((node) => node.name)).toEqual(['A', 'C']);
    expect(songNodes[0]!.children.map((node) => [node.kind, node.name])).toEqual([
      ['song', '一'],
      ['heading', 'B'],
    ]);
    expect(songNodes[0]!.children[1]!.children.map((node) => [node.kind, node.name])).toEqual([['song', '二']]);
    expect(songNodes[0]!.children[0]!.span.end).toBeLessThanOrEqual(withSongs.indexOf('## B'));
    expect(songNodes[0]!.children[1]!.span.end).toBe(withSongs.indexOf('# C'));
  });

  it('ends songs at root headings without including the heading and extends unclosed songs to EOF', () => {
    const source = '# A\n$$ 歌\n唱\n# B\n@甲\n台词\n';
    const snapshot = makeSnapshot(source);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    expect(nodes.map((node) => node.name)).toEqual(['A', 'B']);
    const headingA = nodes[0]!;
    const headingB = nodes[1]!;
    const song = headingA.children[0]!;
    const headingBStart = source.indexOf('# B');
    expect(song).toEqual({
      name: '歌',
      kind: 'song',
      span: { start: source.indexOf('$$ 歌'), end: headingBStart },
      selectionSpan: { start: source.indexOf('歌'), end: source.indexOf('歌') + 1 },
      children: [],
    });
    expect(song.span.end).toBe(headingB.span.start);
    expect(song.span.end).toBeLessThanOrEqual(headingB.span.end);
    expect(song.span.end).not.toBeGreaterThan(headingB.span.start);
    expect(headingB.span).toEqual({ start: headingBStart, end: source.length });

    const unclosed = '# A\n$$ 未完\n唱\n';
    const unclosedSnapshot = makeSnapshot(unclosed);
    const unclosedNodes = collectSymbols(unclosedSnapshot);
    expectSymbolInvariants(unclosedSnapshot, unclosedNodes);
    const unclosedSong = unclosedNodes[0]!.children[0]!;
    expect(unclosedSong.name).toBe('未完');
    expect(unclosedSong.span).toEqual({ start: unclosed.indexOf('$$ 未完'), end: unclosed.length });
    expect(unclosedSong.selectionSpan).toEqual({
      start: unclosed.indexOf('未完'),
      end: unclosed.indexOf('未完') + 2,
    });
  });

  it('keeps every untitled song in source order', () => {
    const source = '$$\n一\n$$\n$$\n二\n$$\n';
    const snapshot = makeSnapshot(source);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    const firstClose = source.indexOf('$$', 2);
    const secondStart = source.indexOf('$$', firstClose + 2);
    expect(nodes).toEqual([
      {
        name: '未命名歌曲',
        kind: 'song',
        span: { start: 0, end: secondStart },
        selectionSpan: { start: 0, end: 2 },
        children: [],
      },
      {
        name: '未命名歌曲',
        kind: 'song',
        span: { start: secondStart, end: source.length },
        selectionSpan: { start: secondStart, end: secondStart + 2 },
        children: [],
      },
    ]);
  });

  it('handles CRLF, BOM, and non-BMP offsets', () => {
    const source = '\uFEFF# 标题\r\n@甲\r\n$$ 歌\r\n唱\r\n$$\r\n';
    const snapshot = makeSnapshot(source);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    expect(nodes).toHaveLength(1);
    const heading = nodes[0]!;
    expect(heading.span).toEqual({ start: source.indexOf('# 标题'), end: source.length });
    expect(heading.selectionSpan).toEqual({
      start: source.indexOf('标题'),
      end: source.indexOf('标题') + '标题'.length,
    });
    expect(source.slice(heading.selectionSpan.start, heading.selectionSpan.end)).toBe('标题');
    const song = heading.children[0]!;
    expect(song.span).toEqual({ start: source.indexOf('$$ 歌'), end: source.length });
    expect(song.selectionSpan).toEqual({
      start: source.indexOf('歌'),
      end: source.indexOf('歌') + 1,
    });
    expect(source.slice(song.selectionSpan.start, song.selectionSpan.end)).toBe('歌');

    const emoji = '# 标题😀\n$$ 歌😀\n唱😀\n$$\n';
    const emojiSnapshot = makeSnapshot(emoji);
    const emojiNodes = collectSymbols(emojiSnapshot);
    expectSymbolInvariants(emojiSnapshot, emojiNodes);
    const emojiHeading = emojiNodes[0]!;
    expect(emojiHeading.span).toEqual({ start: 0, end: emoji.length });
    expect(emojiHeading.selectionSpan).toEqual({
      start: emoji.indexOf('标题😀'),
      end: emoji.indexOf('标题😀') + '标题😀'.length,
    });
    const emojiSong = emojiHeading.children[0]!;
    expect(emojiSong.span).toEqual({ start: emoji.indexOf('$$ 歌😀'), end: emoji.length });
    expect(emojiSong.selectionSpan).toEqual({
      start: emoji.indexOf('歌😀'),
      end: emoji.indexOf('歌😀') + '歌😀'.length,
    });
    expect(emoji.slice(emojiHeading.selectionSpan.start, emojiHeading.selectionSpan.end)).toBe('标题😀');
    expect(emoji.slice(emojiSong.selectionSpan.start, emojiSong.selectionSpan.end)).toBe('歌😀');
  });

  it('does not include scenes, cues, or comments in the outline', () => {
    const source = '# 场景\n@甲\n台词 ^提示^\n%%\n注释\n%%\n';
    const snapshot = makeSnapshot(source);
    const nodes = collectSymbols(snapshot);
    expectSymbolInvariants(snapshot, nodes);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]!.name).toBe('场景');
    expect(nodes[0]!.children).toEqual([]);

    const withoutHeadingsOrSongs = '@甲\n台词 ^提示^\n%%\n注释\n%%\n';
    expect(collectSymbols(makeSnapshot(withoutHeadingsOrSongs))).toEqual([]);
  });

  it('handles an empty document', () => {
    const snapshot = makeSnapshot('');
    expect(collectSymbols(snapshot)).toEqual([]);
  });
});
