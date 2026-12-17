import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EditorPlugin, Input, ServiceOptions } from '../contracts.js';
import { castPlugin } from '../plugins/cast/index.js';
import { DraMarkService } from './session.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

function createService(
  options: Partial<ServiceOptions> = {},
  plugins: readonly EditorPlugin[] = [castPlugin],
  locale = 'zh-CN',
): DraMarkService {
  return new DraMarkService(
    {
      lintEnabled: options.lintEnabled ?? true,
      enabledPlugins: options.enabledPlugins ?? ['cast'],
    },
    { plugins, locale },
  );
}

function open(service: DraMarkService, source: string, version = 1): Input {
  const input = { uri: 'file:///hover-test.dramark', version, source };
  service.openDocument(input);
  return input;
}

function hoverAt(service: DraMarkService, input: Input, source: string, lineText: string, within = 1): { lines: readonly string[]; span: { start: number; end: number }; sourceText: string } {
  const start = source.indexOf(lineText);
  if (start < 0) throw new Error(`missing line: ${lineText}`);
  const result = service.getHover(input, start + within);
  if (!result) throw new Error(`missing hover for: ${lineText}`);
  return {
    lines: result.lines,
    span: result.span,
    sourceText: source.slice(result.span.start, result.span.end),
  };
}

describe('DraMarkService hover', () => {
  it('localizes hover labels and falls back to English for unsupported locales', () => {
    const service = createService({}, [castPlugin], 'en');
    const input = open(service, fixtureSource);
    expect(hoverAt(service, input, fixtureSource, '# 码头', 2).lines).toEqual(['Heading: 码头']);
    expect(hoverAt(service, input, fixtureSource, '@阿岚\n', 2).lines).toEqual([
      'Character declaration: 阿岚',
      'Canonical name: 船长',
    ]);
    expect(hoverAt(service, input, fixtureSource, '$离岸啦$', 2).lines).toEqual([
      'Speakers: 阿岚, 水手',
      'Delivery: sung',
      'Song: 起航',
      'Canonical name: 船长',
    ]);

    const fallback = createService({}, [castPlugin], 'fr-FR');
    const fallbackInput = open(fallback, fixtureSource);
    expect(hoverAt(fallback, fallbackInput, fixtureSource, '@阿岚\n', 2).lines).toEqual([
      'Character declaration: 阿岚',
      'Canonical name: 船长',
    ]);

    const simplifiedChinese = createService({}, [castPlugin], 'zh-SG');
    const zhInput = open(simplifiedChinese, fixtureSource);
    expect(hoverAt(simplifiedChinese, zhInput, fixtureSource, '# 码头', 2).lines).toEqual(['标题：码头']);
  });

  it('reports character declarations, performed text, scene, song context, and Cast lines for the acceptance fixture', () => {
    const service = createService();
    const input = open(service, fixtureSource);

    const heading = hoverAt(service, input, fixtureSource, '# 码头', 2);
    expect(heading.sourceText).toBe('# 码头');
    expect(heading.lines).toContain('标题：码头');
    expect(heading.lines.some((line) => line.includes('演唱') || line.includes('念白') || line.includes('发声者'))).toBe(false);

    const declaration = hoverAt(service, input, fixtureSource, '@阿岚\n', 2);
    expect(declaration.sourceText).toBe('@阿岚');
    expect(declaration.lines).toEqual(['角色声明：阿岚', '规范名：船长']);
    expect(declaration.lines.some((line) => line.includes('方式') || line.includes('演唱') || line.includes('念白'))).toBe(false);

    const dialogue = hoverAt(service, input, fixtureSource, '还等吗？', 1);
    expect(dialogue.span).toEqual({ start: fixtureSource.indexOf('还等吗？'), end: fixtureSource.indexOf('还等吗？') + '还等吗？'.length });
    expect(dialogue.lines).toEqual(['发声者：阿岚', '方式：念白', '规范名：船长']);

    const songStart = hoverAt(service, input, fixtureSource, '$$ 起航', 2);
    expect(songStart.sourceText).toBe('$$ 起航');
    expect(songStart.lines).toEqual(['歌曲：起航']);
    expect(songStart.lines.some((line) => line.includes('演唱') || line.includes('念白') || line.includes('发声者'))).toBe(false);

    const sung = hoverAt(service, input, fixtureSource, '$离岸啦$', 2);
    expect(sung.sourceText).toBe('$离岸啦$');
    expect(sung.lines).toEqual(['发声者：阿岚、水手', '方式：演唱', '歌曲：起航', '规范名：船长']);

    const spokenInSong = hoverAt(service, input, fixtureSource, '再等一分钟。^LX 1^', 2);
    expect(spokenInSong.sourceText).toBe('再等一分钟。^LX 1^');
    expect(spokenInSong.lines).toEqual(['发声者：水手', '方式：念白', '歌曲：起航']);

    const scene = hoverAt(service, input, fixtureSource, '天亮了', 1);
    expect(scene.sourceText).toBe('天亮了');
    expect(scene.lines).toEqual(['场景', '歌曲：起航']);
    expect(scene.lines.some((line) => line.includes('演唱') || line.includes('念白') || line.includes('发声者') || line.includes('规范名'))).toBe(false);

    const closing = hoverAt(service, input, fixtureSource, '\n$$\n', 2);
    expect(closing.lines).toEqual(['歌曲：起航']);

    service.updateOptions({ enabledPlugins: [] });
    const withoutCast = hoverAt(service, input, fixtureSource, '@阿岚\n', 2);
    expect(withoutCast.lines).toEqual(['角色声明：阿岚']);
    expect(withoutCast.lines.join('\n')).not.toContain('船长');
    const withoutCastSung = hoverAt(service, input, fixtureSource, '$离岸啦$', 2);
    expect(withoutCastSung.lines).toEqual(['发声者：阿岚、水手', '方式：演唱', '歌曲：起航']);

    service.updateOptions({ enabledPlugins: ['cast'] });
    expect(hoverAt(service, input, fixtureSource, '@阿岚\n', 2).lines).toEqual(['角色声明：阿岚', '规范名：船长']);
  });

  it('resolves inline mode overrides and inherits block defaults through inline nodes', () => {
    const source = [
      '@甲',
      '他$局部唱$了。',
      '$$ 起航',
      '@乙',
      '他+局部说+了。',
      '$$',
      '',
    ].join('\n');
    const service = createService({ enabledPlugins: [] });
    const input = open(service, source);

    const lineOne = '他$局部唱$了。';
    const insideLocalSong = source.indexOf(lineOne) + lineOne.indexOf('局');
    expect(service.getHover(input, insideLocalSong)?.lines).toEqual(['发声者：甲', '方式：演唱']);
    const outsideLocalSong = source.indexOf(lineOne);
    expect(service.getHover(input, outsideLocalSong)?.lines).toEqual(['发声者：甲', '方式：念白']);

    const lineTwo = '他+局部说+了。';
    const insideLocalSpoken = source.indexOf(lineTwo) + lineTwo.indexOf('局');
    expect(service.getHover(input, insideLocalSpoken)?.lines).toEqual(['发声者：乙', '方式：念白', '歌曲：起航']);
    const outsideLocalSpoken = source.indexOf(lineTwo);
    expect(service.getHover(input, outsideLocalSpoken)?.lines).toEqual(['发声者：乙', '方式：演唱', '歌曲：起航']);

    const nestedSource = [
      '$$ 起航',
      '@乙',
      '他说{看}了。^LX^',
      '$$',
      '',
    ].join('\n');
    const nestedInput = open(service, nestedSource, 2);
    const actionLine = '他说{看}了。^LX^';
    expect(service.getHover(nestedInput, nestedSource.indexOf(actionLine) + actionLine.indexOf('看'))?.lines).toEqual([
      '发声者：乙',
      '方式：演唱',
      '歌曲：起航',
    ]);
    expect(service.getHover(nestedInput, nestedSource.indexOf(actionLine) + actionLine.indexOf('LX'))?.lines).toEqual([
      '发声者：乙',
      '方式：演唱',
      '歌曲：起航',
    ]);
  });

  it('handles moods on declarations, reference text, primary text, and untitled songs', () => {
    const moodSource = '@甲 [轻声]\n台词\n';
    const mutedService = createService({ enabledPlugins: [] });
    const moodInput = open(mutedService, moodSource);
    const moodHover = hoverAt(mutedService, moodInput, moodSource, '@甲 [轻声]', 2);
    expect(moodHover.lines).toEqual(['角色声明：甲', '情绪：轻声']);
    expect(moodHover.lines.some((line) => line.includes('方式') || line.includes('演唱') || line.includes('念白'))).toBe(false);

    const untitledSource = '$$\n@甲\n歌词\n$$\n';
    const untitledInput = open(mutedService, untitledSource, 2);
    expect(hoverAt(mutedService, untitledInput, untitledSource, '$$\n', 1).lines).toEqual(['歌曲：未命名歌曲']);
    expect(hoverAt(mutedService, untitledInput, untitledSource, '歌词', 1).lines).toEqual([
      '发声者：甲',
      '方式：演唱',
      '歌曲：未命名歌曲',
    ]);
    const closingStart = untitledSource.lastIndexOf('$$\n');
    expect(mutedService.getHover(untitledInput, closingStart + 1)?.lines).toEqual(['歌曲：未命名歌曲']);

    const referenceSource = [
      '@甲',
      '= Wait for me.',
      '等等我。',
      '',
    ].join('\n');
    const referenceInput = open(mutedService, referenceSource, 3);
    const reference = hoverAt(mutedService, referenceInput, referenceSource, '= Wait for me.', 4);
    expect(reference.lines).toEqual(['发声者：甲', '文本：Wait for me.']);
    expect(reference.lines.some((line) => line.includes('方式') || line.includes('演唱') || line.includes('念白'))).toBe(false);
    const primary = hoverAt(mutedService, referenceInput, referenceSource, '等等我。', 1);
    expect(primary.lines).toEqual(['发声者：甲', '方式：念白']);

    const referenceInSong = [
      '$$ 起航',
      '@甲',
      '= Ref line',
      '译文',
      '$$',
      '',
    ].join('\n');
    const referenceInSongInput = open(mutedService, referenceInSong, 4);
    expect(hoverAt(mutedService, referenceInSongInput, referenceInSong, '= Ref line', 3).lines).toEqual([
      '发声者：甲',
      '文本：Ref line',
      '歌曲：起航',
    ]);

    const declarationInSong = [
      '$$ 起航',
      '@甲',
      '歌词',
      '$$',
      '',
    ].join('\n');
    const declarationInSongInput = open(mutedService, declarationInSong, 5);
    expect(hoverAt(mutedService, declarationInSongInput, declarationInSong, '@甲\n', 1).lines).toEqual([
      '角色声明：甲',
      '歌曲：起航',
    ]);
  });

  it('reports technical prompts, comments, and non-performed blocks minimally', () => {
    const service = createService({ enabledPlugins: [] });
    const source = [
      '^LX^',
      '% 备注',
      '^^',
      'LX line',
      '^^',
      '%%',
      'note line',
      '%%',
      '- 一项',
      '> 引用',
      '',
    ].join('\n');
    const input = open(service, source);

    const cue = hoverAt(service, input, source, '^LX^', 1);
    expect(cue.lines).toEqual(['技术提示']);
    expect(cue.lines.some((line) => line.includes('演唱') || line.includes('念白') || line.includes('发声者'))).toBe(false);

    const lineComment = hoverAt(service, input, source, '% 备注', 2);
    expect(lineComment.lines).toEqual(['注释']);

    const multilineCue = hoverAt(service, input, source, 'LX line', 2);
    expect(multilineCue.span).toEqual({ start: source.indexOf('LX line'), end: source.indexOf('LX line') + 'LX line'.length });
    expect(multilineCue.lines).toEqual(['技术提示']);

    const multilineComment = hoverAt(service, input, source, 'note line', 2);
    expect(multilineComment.lines).toEqual(['注释']);

    const list = hoverAt(service, input, source, '- 一项', 2);
    expect(list.lines).toEqual(['场景']);
    expect(list.lines.some((line) => line.includes('演唱') || line.includes('念白') || line.includes('发声者'))).toBe(false);
    const quote = hoverAt(service, input, source, '> 引用', 2);
    expect(quote.lines).toEqual(['场景']);

    const songCueSource = '$$ 起航\n^LX^\n$$\n';
    const songCueInput = open(service, songCueSource, 2);
    expect(hoverAt(service, songCueInput, songCueSource, '^LX^', 1).lines).toEqual(['技术提示', '歌曲：起航']);
  });

  it('appends Cast hover candidates and actor/group details only when Cast is enabled', () => {
    const service = createService();
    const ambiguous = fixtureSource.replace(
      '      aliases: [阿岚]\n',
      '      aliases: [阿岚]\n    - name: 新船员\n      aliases: [阿岚]\n',
    );
    const ambiguousInput = open(service, ambiguous);
    const ambiguousHover = hoverAt(service, ambiguousInput, ambiguous, '@阿岚\n', 2);
    expect(ambiguousHover.lines).toEqual(['角色声明：阿岚', '候选：船长、新船员']);
    expect(ambiguousHover.lines.join('\n')).not.toContain('规范名');

    service.updateOptions({ enabledPlugins: [] });
    expect(hoverAt(service, ambiguousInput, ambiguous, '@阿岚\n', 2).lines).toEqual(['角色声明：阿岚']);

    const castSource = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 船长',
      '      aliases: [阿岚]',
      '      actor: 演员甲',
      '  groups:',
      '    - name: 合唱队',
      '      members: [水手, 阿岚]',
      '---',
      '@阿岚',
      '台词',
      '@合唱队',
      '合唱歌词',
      '',
    ].join('\n');
    const castInput = open(service, castSource, 2);
    service.updateOptions({ enabledPlugins: ['cast'] });
    const actorHover = hoverAt(service, castInput, castSource, '台词', 1);
    expect(actorHover.lines).toEqual(['发声者：阿岚', '方式：念白', '规范名：船长', '演员：演员甲']);
    const groupHover = hoverAt(service, castInput, castSource, '合唱歌词', 1);
    expect(groupHover.lines).toEqual(['发声者：合唱队', '方式：念白', '组合：合唱队', '组合成员：水手、阿岚']);
  });

  it('does not attach Cast speaker context to standalone Cue or comment blocks', () => {
    const service = createService();
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 船长',
      '      aliases: [阿岚]',
      '---',
      '@阿岚',
      '^^',
      'LX line',
      '^^',
      '%%',
      'note line',
      '%%',
      '',
    ].join('\n');
    const input = open(service, source, 2);
    expect(hoverAt(service, input, source, 'LX line', 2).lines).toEqual(['技术提示']);
    expect(hoverAt(service, input, source, 'note line', 2).lines).toEqual(['注释']);
  });

  it('returns undefined for frontmatter, empty lines, invalid offsets, and stale sessions', () => {
    const service = createService();
    const input = open(service, fixtureSource);
    expect(service.getHover(input, fixtureSource.indexOf('meta:') + 1)).toBeUndefined();
    expect(service.getHover(input, 0)).toBeUndefined();
    expect(service.getHover(input, -1)).toBeUndefined();
    expect(service.getHover(input, fixtureSource.length + 1)).toBeUndefined();

    const stale = { ...input, version: 99 };
    expect(service.getHover(stale, fixtureSource.indexOf('@阿岚') + 2)).toBeUndefined();
    service.closeDocument(input.uri);
    expect(service.getHover(input, fixtureSource.indexOf('@阿岚') + 2)).toBeUndefined();

    const emptySource = '@甲\n\n台词\n';
    const emptyInput = open(service, emptySource, 2);
    const emptyOffset = emptySource.indexOf('\n\n') + 1;
    expect(service.getHover(emptyInput, emptyOffset)).toBeUndefined();
  });
});
