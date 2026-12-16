import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SemanticToken, SemanticTokenType, Snapshot } from '../contracts.js';
import { analyzeSource } from '../libdramark/index.js';
import { computeSemanticTokens } from './tokens.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

const tokenTypes: readonly SemanticTokenType[] = [
  'dramarkCharacter',
  'dramarkMood',
  'dramarkScene',
  'dramarkSong',
  'dramarkSpoken',
  'dramarkAction',
  'dramarkCue',
  'dramarkReference',
  'dramarkComment',
];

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

function expectTokenInvariants(source: string, tokens: readonly SemanticToken[]): void {
  const seen = new Set<string>();
  let previousEnd = 0;
  let previousStart = -1;
  let previousEndWithinStart = -1;
  for (const token of tokens) {
    expect(tokenTypes).toContain(token.type);
    expect(Number.isInteger(token.start)).toBe(true);
    expect(Number.isInteger(token.end)).toBe(true);
    expect(token.start).toBeGreaterThanOrEqual(0);
    expect(token.start).toBeLessThan(token.end);
    expect(token.end).toBeLessThanOrEqual(source.length);
    expect(source.slice(token.start, token.end)).not.toMatch(/[\r\n]/);
    expect(token.start).toBeGreaterThanOrEqual(previousEnd);
    if (token.start === previousStart) expect(token.end).toBeGreaterThanOrEqual(previousEndWithinStart);
    previousStart = token.start;
    previousEndWithinStart = token.end;
    previousEnd = token.end;
    const key = `${token.start}:${token.end}:${token.type}`;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
  }
}

function tokensCovering(tokens: readonly SemanticToken[], start: number, end: number): SemanticToken[] {
  return tokens.filter((token) => token.start <= start && token.end >= end);
}

function expectTokenTypeAt(
  source: string,
  tokens: readonly SemanticToken[],
  needle: string,
  type: SemanticTokenType,
  occurrence = 0,
): SemanticToken {
  let offset = -1;
  let from = 0;
  for (let index = 0; index <= occurrence; index += 1) {
    offset = source.indexOf(needle, from);
    if (offset < 0) throw new Error(`missing occurrence of ${needle}`);
    from = offset + 1;
  }
  const matches = tokensCovering(tokens, offset, offset + needle.length);
  expect(matches.length).toBeGreaterThan(0);
  for (const match of matches) expect(match.type).toBe(type);
  return matches[0]!;
}

function expectNoTokenOverlapping(tokens: readonly SemanticToken[], start: number, end: number): void {
  expect(tokens.filter((token) => token.start < end && token.end > start)).toEqual([]);
}

describe('acceptance fixture semantic tokens', () => {
  it('tokenizes characters, modes, scenes, cues, and comments with exact protected ranges', () => {
    const snapshot = makeSnapshot(fixtureSource);
    const tokens = computeSemanticTokens(snapshot);
    expectTokenInvariants(fixtureSource, tokens);

    expect(fixtureSource.length).toBe(150);
    expect(tokens.every((token) => token.start >= 86)).toBe(true);
    for (const [start, end] of [[0, 86], [86, 91], [100, 106], [120, 123], [140, 143], [147, 150]]) {
      expectNoTokenOverlapping(tokens, start!, end!);
    }

    expect(tokens.filter((token) => token.type === 'dramarkCharacter')).toEqual([
      { start: 91, end: 94, type: 'dramarkCharacter' },
      { start: 106, end: 109, type: 'dramarkCharacter' },
      { start: 110, end: 113, type: 'dramarkCharacter' },
      { start: 123, end: 126, type: 'dramarkCharacter' },
    ]);
    expect(tokens.filter((token) => token.type === 'dramarkCharacter').map((token) => fixtureSource.slice(token.start, token.end)))
      .toEqual(['@阿岚', '@阿岚', '@水手', '@水手']);

    const songToken = expectTokenTypeAt(fixtureSource, tokens, '离岸啦', 'dramarkSong');
    expect(songToken).toEqual({ start: 114, end: 119, type: 'dramarkSong' });
    expect(fixtureSource.slice(songToken.start, songToken.end)).toBe('$离岸啦$');

    const spokenToken = expectTokenTypeAt(fixtureSource, tokens, '再等一分钟。', 'dramarkSpoken');
    expect(spokenToken).toEqual({ start: 127, end: 133, type: 'dramarkSpoken' });
    const cueTokens = tokens.filter((token) => token.type === 'dramarkCue');
    expect(cueTokens).toEqual([{ start: 133, end: 139, type: 'dramarkCue' }]);
    expect(fixtureSource.slice(cueTokens[0]!.start, cueTokens[0]!.end)).toBe('^LX 1^');

    expect(tokens).toContainEqual({ start: 143, end: 146, type: 'dramarkScene' });
    expect(tokensCovering(tokens, 143, 146)).toEqual([{ start: 143, end: 146, type: 'dramarkScene' }]);
    expect(tokens.some((token) => token.type === 'dramarkSong' && token.start < 146 && token.end > 143)).toBe(false);
    expect(fixtureSource.slice(143, 146)).toBe('天亮了');
  });

  it('is deterministic and leaves the snapshot untouched', () => {
    const snapshot = makeSnapshot(fixtureSource);
    const before = JSON.stringify({ source: snapshot.source, result: snapshot.result, model: snapshot.model });
    const first = computeSemanticTokens(snapshot);
    const second = computeSemanticTokens(snapshot);
    expect(first).toEqual(second);
    expect(JSON.stringify({ source: snapshot.source, result: snapshot.result, model: snapshot.model })).toBe(before);
    expect(computeSemanticTokens(makeSnapshot(''))).toEqual([]);
  });
});

describe('semantic token inline overrides and protected content', () => {
  it('applies inline song and spoken overrides against block defaults', () => {
    const dialogue = '@甲\n$局部唱$ 和 台词\n';
    const dialogueSnapshot = makeSnapshot(dialogue);
    const dialogueTokens = computeSemanticTokens(dialogueSnapshot);
    expectTokenInvariants(dialogue, dialogueTokens);
    const songStart = dialogue.indexOf('$局部唱$');
    expect(dialogueTokens).toContainEqual({ start: songStart, end: songStart + 5, type: 'dramarkSong' });
    expectTokenTypeAt(dialogue, dialogueTokens, '和', 'dramarkSpoken');
    expectTokenTypeAt(dialogue, dialogueTokens, '台词', 'dramarkSpoken');
    expect(dialogueTokens.some((token) => token.type === 'dramarkScene')).toBe(false);

    const song = '$$ 歌\n@甲\n普通 +局部说+ 词\n$$\n';
    const songSnapshot = makeSnapshot(song);
    const songTokens = computeSemanticTokens(songSnapshot);
    expectTokenInvariants(song, songTokens);
    const spokenStart = song.indexOf('+局部说+');
    expect(songTokens).toContainEqual({ start: spokenStart, end: spokenStart + 5, type: 'dramarkSpoken' });
    expectTokenTypeAt(song, songTokens, '普通', 'dramarkSong');
    expectTokenTypeAt(song, songTokens, '词', 'dramarkSong');
  });

  it('tokenizes actions including braces and splits them around protected and cue children', () => {
    const source = '@甲\n{看表} ｛看表｝\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    expectTokenTypeAt(source, tokens, '{看表}', 'dramarkAction');
    expectTokenTypeAt(source, tokens, '｛看表｝', 'dramarkSpoken');

    const nested = '@甲\n{动作^提示^}\n';
    const nestedTokens = computeSemanticTokens(makeSnapshot(nested));
    expectTokenInvariants(nested, nestedTokens);
    const cueStart = nested.indexOf('^提示^');
    expect(nestedTokens).toContainEqual({ start: cueStart, end: cueStart + 4, type: 'dramarkCue' });
    expectTokenTypeAt(nested, nestedTokens, '动作', 'dramarkAction');
    expect(nestedTokens.some((token) => token.start < cueStart && token.end > cueStart + 4)).toBe(false);

    const protectedAction = '@甲\n{看 `code` 和 [链接](http://x) 与 ^cue^}\n';
    const protectedTokens = computeSemanticTokens(makeSnapshot(protectedAction));
    expectTokenInvariants(protectedAction, protectedTokens);
    const codeStart = protectedAction.indexOf('`code`');
    const codeEnd = codeStart + '`code`'.length;
    expectNoTokenOverlapping(protectedTokens, codeStart, codeEnd);
    const linkStart = protectedAction.indexOf('[链接]');
    const visibleStart = protectedAction.indexOf('链接');
    const visibleEnd = visibleStart + '链接'.length;
    const linkEnd = protectedAction.indexOf(')', linkStart) + 1;
    expectNoTokenOverlapping(protectedTokens, linkStart, visibleStart);
    expectNoTokenOverlapping(protectedTokens, visibleEnd, linkEnd);
    const visibleToken = tokensCovering(protectedTokens, visibleStart, visibleEnd);
    expect(visibleToken.length).toBeGreaterThan(0);
    expect(visibleToken.every((token) => token.type === 'dramarkAction')).toBe(true);
    const cueToken = expectTokenTypeAt(protectedAction, protectedTokens, '^cue^', 'dramarkCue');
    expect(cueToken.end - cueToken.start).toBe(5);
    expectTokenTypeAt(protectedAction, protectedTokens, '看', 'dramarkAction');
  });

  it('protects autolink visible targets as well as regular link targets', () => {
    const source = '@甲\n<https://example.com/a>\n<foo@bar.com>\n普通\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    const urlStart = source.indexOf('<https://example.com/a>');
    expectNoTokenOverlapping(tokens, urlStart, urlStart + '<https://example.com/a>'.length);
    const mailStart = source.indexOf('<foo@bar.com>');
    expectNoTokenOverlapping(tokens, mailStart, mailStart + '<foo@bar.com>'.length);
    expectTokenTypeAt(source, tokens, '普通', 'dramarkSpoken');
  });

  it('protects inline code, link targets, emphasis markers, images, and headings', () => {
    const source = '# 标题\n@甲\n前 `代码` [链接](http://example.com) *强调* **粗体** ![图](u) 后\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    const headingEnd = source.indexOf('\n');
    expectNoTokenOverlapping(tokens, 0, headingEnd + 1);

    const codeStart = source.indexOf('`代码`');
    expectNoTokenOverlapping(tokens, codeStart, codeStart + '`代码`'.length);

    const linkStart = source.indexOf('[链接]');
    const visibleStart = source.indexOf('链接');
    const visibleEnd = visibleStart + '链接'.length;
    const linkEnd = source.indexOf(')', linkStart) + 1;
    expectNoTokenOverlapping(tokens, linkStart, visibleStart);
    expectNoTokenOverlapping(tokens, visibleEnd, linkEnd);
    expect(tokensCovering(tokens, visibleStart, visibleEnd)).toEqual([
      { start: visibleStart, end: visibleEnd, type: 'dramarkSpoken' },
    ]);

    const emphasisStart = source.indexOf('*强调*');
    expectNoTokenOverlapping(tokens, emphasisStart, emphasisStart + 1);
    expectNoTokenOverlapping(tokens, emphasisStart + 3, emphasisStart + 4);
    expect(tokensCovering(tokens, emphasisStart + 1, emphasisStart + 3)).toEqual([
      { start: emphasisStart + 1, end: emphasisStart + 3, type: 'dramarkSpoken' },
    ]);

    const strongStart = source.indexOf('**粗体**');
    expectNoTokenOverlapping(tokens, strongStart, strongStart + 2);
    expectNoTokenOverlapping(tokens, strongStart + 4, strongStart + 6);
    expect(tokensCovering(tokens, strongStart + 2, strongStart + 4)).toEqual([
      { start: strongStart + 2, end: strongStart + 4, type: 'dramarkSpoken' },
    ]);

    const imageStart = source.indexOf('![图](u)');
    expectNoTokenOverlapping(tokens, imageStart, imageStart + '![图](u)'.length);
    expectTokenTypeAt(source, tokens, '后', 'dramarkSpoken');
  });

  it('uses reference defaults for translation references and spoken defaults for primary text', () => {
    const source = '@甲\n= 原文 ^灯^\n译文 {动作} % 注\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    expectTokenTypeAt(source, tokens, '原文', 'dramarkReference');
    expectTokenTypeAt(source, tokens, '^灯^', 'dramarkCue');
    expectTokenTypeAt(source, tokens, '译文', 'dramarkSpoken');
    expectTokenTypeAt(source, tokens, '{动作}', 'dramarkAction');
    expectTokenTypeAt(source, tokens, '% 注', 'dramarkComment');
    const translationTextTokens = tokens.filter((token) => token.type === 'dramarkSpoken');
    expect(translationTextTokens.every((token) => token.start >= source.indexOf('译文'))).toBe(true);
  });
});

describe('declarations, cues, comments, and fences', () => {
  it('tokenizes character braces through name spans, moods, and declaration suffix cues and comments', () => {
    const source = '@少女【未来】 [低声] ^LX 1^ % 备注\n台词\n';
    const snapshot = makeSnapshot(source);
    const tokens = computeSemanticTokens(snapshot);
    expectTokenInvariants(source, tokens);
    const characterTokens = tokens.filter((token) => token.type === 'dramarkCharacter');
    expect(characterTokens).toHaveLength(1);
    expect(source.slice(characterTokens[0]!.start, characterTokens[0]!.end)).toBe('@少女【未来】');
    expectTokenTypeAt(source, tokens, '[低声]', 'dramarkMood');
    expect(tokens.filter((token) => token.type === 'dramarkCue')).toHaveLength(1);
    expect(tokens.filter((token) => token.type === 'dramarkCue')[0]).toEqual({
      start: source.indexOf('^LX 1^'),
      end: source.indexOf('^LX 1^') + 6,
      type: 'dramarkCue',
    });
    expect(tokens.filter((token) => token.type === 'dramarkComment')).toHaveLength(1);
    expectTokenTypeAt(source, tokens, '% 备注', 'dramarkComment');
  });

  it('does not color invalid declarations as character or mood', () => {
    const source = '@甲 [先] 后\n台词\n';
    const analyzed = analyzeSource(source);
    expect(analyzed.result.diagnostics.some((diagnostic) => diagnostic.code === 'INVALID_CHARACTER_DECLARATION')).toBe(true);
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    expect(tokens.some((token) => token.type === 'dramarkCharacter' || token.type === 'dramarkMood')).toBe(false);
  });

  it('tokens multi-line cue and block comments per physical line and deduplicates duplicated attachments', () => {
    const source = '^^\n灯暗\n^^\n%%\n注释\n%%\n';
    const analyzed = analyzeSource(source);
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    expect(tokens).toEqual([
      { start: 0, end: 2, type: 'dramarkCue' },
      { start: 3, end: 5, type: 'dramarkCue' },
      { start: 6, end: 8, type: 'dramarkCue' },
      { start: 9, end: 11, type: 'dramarkComment' },
      { start: 12, end: 14, type: 'dramarkComment' },
      { start: 15, end: 17, type: 'dramarkComment' },
    ]);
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
    expect(computeSemanticTokens(duplicated)).toEqual(tokens);

    const transparent = '@甲\n= 原文\n^提示^ % 注\n译文\n';
    const transparentAnalyzed = analyzeSource(transparent);
    const transparentTokens = computeSemanticTokens(makeSnapshot(transparent));
    expectTokenInvariants(transparent, transparentTokens);
    expect(transparentTokens.filter((token) => token.type === 'dramarkCue')).toEqual([
      { start: transparent.indexOf('^提示^'), end: transparent.indexOf('^提示^') + 4, type: 'dramarkCue' },
    ]);
    expect(transparentTokens.filter((token) => token.type === 'dramarkComment')).toEqual([
      {
        start: transparent.indexOf('% 注'),
        end: transparent.indexOf('% 注') + 3,
        type: 'dramarkComment',
      },
    ]);
    const transparentDuplicated: Snapshot = {
      uri: 'file:///duplicate-transparent.dramark',
      version: 1,
      source: transparent,
      result: {
        source: transparentAnalyzed.result.source,
        blocks: [
          ...transparentAnalyzed.result.blocks,
          ...transparentAnalyzed.result.blocks.filter((block) => block.type === 'cue' || block.type === 'comment'),
        ],
        diagnostics: transparentAnalyzed.result.diagnostics,
      },
      lint: transparentAnalyzed.lint,
      model: transparentAnalyzed.model,
    };
    expect(computeSemanticTokens(transparentDuplicated)).toEqual(transparentTokens);
  });

  it('keeps comments whole even when they contain code-like characters', () => {
    const source = '@甲\n台词 % `代码` ^不是cue^\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    const commentStart = source.indexOf('%');
    const commentEnd = source.lastIndexOf('\n');
    expect(tokensCovering(tokens, commentStart, commentEnd)).toEqual([
      { start: commentStart, end: commentEnd, type: 'dramarkComment' },
    ]);
    expect(tokens.some((token) => token.type === 'dramarkCue')).toBe(false);
  });

  it('creates no tokens inside fenced code blocks or flat frontmatter', () => {
    const source = '```\n@甲\n$$ 歌\n唱\n$$\n```\n# 标题\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    expect(tokens).toEqual([]);
    expect(tokens.some((token) => token.type === 'dramarkCharacter' || token.type === 'dramarkSong')).toBe(false);
  });
});

describe('line endings, encodings, and offsets', () => {
  it('preserves offsets and splits by physical lines for CRLF with BOM', () => {
    const source = `\uFEFF${fixtureSource.replace(/\n/g, '\r\n')}`;
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    const firstBodyToken = tokens[0]!;
    expect(firstBodyToken.start).toBeGreaterThanOrEqual(source.indexOf('# 码头') + '# 码头\r\n'.length);

    const songStart = source.indexOf('$离岸啦$');
    const songToken = expectTokenTypeAt(source, tokens, '离岸啦', 'dramarkSong');
    expect(songToken).toEqual({ start: songStart, end: songStart + '$离岸啦$'.length, type: 'dramarkSong' });

    const cueStart = source.indexOf('^LX 1^');
    const cueTokens = tokens.filter((token) => token.type === 'dramarkCue');
    expect(cueTokens).toEqual([{ start: cueStart, end: cueStart + '^LX 1^'.length, type: 'dramarkCue' }]);

    const sceneStart = source.indexOf('天亮了');
    expect(tokens).toContainEqual({ start: sceneStart, end: sceneStart + 3, type: 'dramarkScene' });
    expect(tokens.some((token) => token.type === 'dramarkSong' && token.start < sceneStart + 3 && token.end > sceneStart))
      .toBe(false);
    expect(tokens.filter((token) => token.type === 'dramarkCharacter').map((token) => source.slice(token.start, token.end)))
      .toEqual(['@阿岚', '@阿岚', '@水手', '@水手']);
  });

  it('tracks absolute UTF-16 offsets around non-BMP characters and BOM without frontmatter', () => {
    const source = '# 标题😀\n@甲\n台词😀 $唱😀$ {看😀} ^提😀^\n';
    const tokens = computeSemanticTokens(makeSnapshot(source));
    expectTokenInvariants(source, tokens);
    const characterStart = source.indexOf('@甲');
    expect(tokens).toContainEqual({ start: characterStart, end: characterStart + 2, type: 'dramarkCharacter' });
    const songStart = source.indexOf('$唱😀$');
    expect(tokens).toContainEqual({ start: songStart, end: songStart + '$唱😀$'.length, type: 'dramarkSong' });
    const actionStart = source.indexOf('{看😀}');
    expect(tokens).toContainEqual({ start: actionStart, end: actionStart + '{看😀}'.length, type: 'dramarkAction' });
    const cueStart = source.indexOf('^提😀^');
    expect(tokens).toContainEqual({ start: cueStart, end: cueStart + '^提😀^'.length, type: 'dramarkCue' });
    expectTokenTypeAt(source, tokens, '台词😀', 'dramarkSpoken');

    const bomSource = '\uFEFF# 标题\n@甲\n台词\n';
    const bomTokens = computeSemanticTokens(makeSnapshot(bomSource));
    expectTokenInvariants(bomSource, bomTokens);
    const bomCharacterStart = bomSource.indexOf('@甲');
    expect(bomTokens).toContainEqual({
      start: bomCharacterStart,
      end: bomCharacterStart + 2,
      type: 'dramarkCharacter',
    });
    expectTokenTypeAt(bomSource, bomTokens, '台词', 'dramarkSpoken');
    expect(bomTokens.every((token) => token.start >= bomCharacterStart)).toBe(true);
  });
});
