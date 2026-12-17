import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CompletionCandidate, EditorPlugin, Input, PluginAnalysis, ServiceOptions } from '../contracts.js';
import { castPlugin } from '../plugins/cast/index.js';
import { DraMarkService } from './session.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

function createService(
  options: Partial<ServiceOptions> = {},
  plugins: readonly EditorPlugin[] = [castPlugin],
  locale = 'en',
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
  const input = { uri: 'file:///completions-test.dramark', version, source };
  service.openDocument(input);
  return input;
}

function withCursor(template: string): { source: string; offset: number } {
  const marker = '⟦cursor⟧';
  const offset = template.indexOf(marker);
  if (offset < 0) throw new Error('missing cursor marker');
  return { source: template.slice(0, offset) + template.slice(offset + marker.length), offset };
}

function applyCompletion(source: string, span: { start: number; end: number }, item: CompletionCandidate): string {
  return source.slice(0, span.start) + item.insertText + source.slice(span.end);
}

describe('DraMarkService body completions', () => {
  it('completes only the current name token and merges Cast candidates after base names', () => {
    const source = fixtureSource.replace('@阿岚 @水手', '@阿岚 @水');
    const service = createService();
    const input = open(service, source);
    const lineStart = source.indexOf('@阿岚 @水');
    const offset = lineStart + '@阿岚 @水'.length;
    const result = service.getCompletions(input, offset);
    expect(result).toBeDefined();
    if (!result) return;
    expect(source.slice(result.span.start, result.span.end)).toBe('水');
    expect(result.items.map((item) => ({ name: item.name, insertText: item.insertText, kind: item.kind, source: item.source }))).toEqual([
      { name: '水手', insertText: '水手', kind: 'body', source: 'base' },
    ]);
    expect(applyCompletion(source, result.span, result.items[0]!)).toContain('@阿岚 @水手');

    const declarationOffset = fixtureSource.indexOf('@阿岚') + 1;
    const fixtureInput = open(service, fixtureSource, 2);
    const merged = service.getCompletions(fixtureInput, declarationOffset);
    expect(merged?.items.map((item) => [item.name, item.kind, item.source])).toEqual([
      ['阿岚', 'body', 'base'],
      ['水手', 'body', 'base'],
      ['船长', 'character', 'dramark-cast'],
    ]);
    expect(merged?.items.filter((item) => item.name === '阿岚')).toHaveLength(1);
  });

  it('supports incomplete declarations with @ and trailing @', () => {
    const service = createService();
    const baseSource = '@阿岚\n台词\n@水手\n台词\n@';
    const baseInput = open(service, baseSource);
    const baseResult = service.getCompletions(baseInput, baseSource.length);
    expect(baseResult).toEqual({
      span: { start: baseSource.length, end: baseSource.length },
      items: [
        { name: '阿岚', insertText: '阿岚', kind: 'body', source: 'base' },
        { name: '水手', insertText: '水手', kind: 'body', source: 'base' },
      ],
    });

    const trailingSource = '@阿岚\n台词\n@水手\n台词\n@阿岚 @';
    const trailingInput = open(service, trailingSource, 2);
    const trailingResult = service.getCompletions(trailingInput, trailingSource.length);
    expect(trailingResult?.span).toEqual({ start: trailingSource.length, end: trailingSource.length });
    const sailor = trailingResult?.items.find((item) => item.name === '水手');
    expect(sailor).toBeDefined();
    if (!trailingResult || !sailor) return;
    expect(applyCompletion(trailingSource, trailingResult.span, sailor)).toBe(
      '@阿岚\n台词\n@水手\n台词\n@阿岚 @水手',
    );
  });

  it('escapes inserted names and skips names that cannot be safely escaped', () => {
    const source = '@A.B\n台词\n@A\u0001B\n台词\n@';
    const service = createService({ enabledPlugins: [] });
    const input = open(service, source);
    const result = service.getCompletions(input, source.length);
    expect(result?.items.map((item) => [item.name, item.insertText])).toEqual([
      ['A.B', 'A\\.B'],
    ]);
    const candidate = result?.items[0];
    if (!result || !candidate) return;
    expect(applyCompletion(source, result.span, candidate)).toBe('@A.B\n台词\n@A\u0001B\n台词\n@A\\.B');
  });

  it('excludes protected blocks, comments, cues, moods, @@, and dialogue emails', () => {
    const service = createService({ enabledPlugins: [] });

    const fenceSource = '```\n@甲\n```\n@甲\n台词\n';
    const fenceInput = open(service, fenceSource);
    expect(service.getCompletions(fenceInput, fenceSource.indexOf('@甲') + 1)).toBeUndefined();
    expect(service.getCompletions(fenceInput, fenceSource.lastIndexOf('@甲') + 1)).toBeDefined();

    const htmlSource = '<div>\n@甲\n</div>\n\n@甲\n台词\n';
    const htmlInput = open(service, htmlSource, 2);
    expect(service.getCompletions(htmlInput, htmlSource.indexOf('@甲') + 1)).toBeUndefined();
    expect(service.getCompletions(htmlInput, htmlSource.lastIndexOf('@甲') + 1)).toBeDefined();

    const commentBlockSource = '%%\n@甲\n%%\n@甲\n台词\n';
    const commentBlockInput = open(service, commentBlockSource, 3);
    expect(service.getCompletions(commentBlockInput, commentBlockSource.indexOf('@甲') + 1)).toBeUndefined();
    expect(service.getCompletions(commentBlockInput, commentBlockSource.lastIndexOf('@甲') + 1)).toBeDefined();

    const cueBlockSource = '^^\n@甲\n^^\n@甲\n台词\n';
    const cueBlockInput = open(service, cueBlockSource, 4);
    expect(service.getCompletions(cueBlockInput, cueBlockSource.indexOf('@甲') + 1)).toBeUndefined();
    expect(service.getCompletions(cueBlockInput, cueBlockSource.lastIndexOf('@甲') + 1)).toBeDefined();

    const ordinary = '邮箱 foo@bar.com\n@甲\n台词\n';
    const ordinaryInput = open(service, ordinary, 5);
    expect(service.getCompletions(ordinaryInput, ordinary.indexOf('@bar') + 1)).toBeUndefined();

    const doubleAt = '@@\n@甲\n台词\n';
    const doubleAtInput = open(service, doubleAt, 6);
    expect(service.getCompletions(doubleAtInput, doubleAt.indexOf('@@') + 1)).toBeUndefined();

    const quotes = '> @甲\n  @甲\n@甲\n台词\n';
    const quotesInput = open(service, quotes, 7);
    expect(service.getCompletions(quotesInput, quotes.indexOf('@甲') + 1)).toBeUndefined();
    expect(service.getCompletions(quotesInput, quotes.indexOf('  @甲') + 3)).toBeUndefined();
    expect(service.getCompletions(quotesInput, quotes.lastIndexOf('@甲') + 1)).toBeDefined();

    const lineComment = '@甲 % 注释\n台词\n';
    const lineCommentInput = open(service, lineComment, 8);
    expect(service.getCompletions(lineCommentInput, lineComment.indexOf('%') + 1)).toBeUndefined();
    expect(service.getCompletions(lineCommentInput, lineComment.indexOf('@甲') + 2)).toBeDefined();

    const cue = '@甲 ^LX 1^\n台词\n';
    const cueInput = open(service, cue, 9);
    expect(service.getCompletions(cueInput, cue.indexOf('LX'))).toBeUndefined();
    expect(service.getCompletions(cueInput, cue.indexOf('^LX') + '^LX 1^'.length)).toBeUndefined();

    const moodLine = '@甲 [轻声]\n台词\n';
    const moodInput = open(service, moodLine, 10);
    const openIndex = moodLine.indexOf('[');
    expect(service.getCompletions(moodInput, openIndex + 2)).toBeUndefined();
    expect(service.getCompletions(moodInput, openIndex + 4)).toBeUndefined();
  });
});

describe('DraMarkService frontmatter completions', () => {
  it('completes hierarchical meta and Cast keys with prefix, colon, and existing-key filtering', () => {
    const service = createService();

    const topTemplate = '---\n⟦cursor⟧\n---\n@阿岚\n台词\n';
    const top = withCursor(topTemplate);
    const topInput = open(service, top.source);
    const topResult = service.getCompletions(topInput, top.offset);
    expect(topResult?.span).toEqual({ start: top.offset, end: top.offset });
    expect(topResult?.items.map((item) => [item.name, item.insertText, item.kind, item.source])).toEqual([
      ['meta', 'meta: ', 'yaml-key', 'base'],
      ['casting', 'casting: ', 'yaml-key', 'dramark-cast'],
    ]);

    const metaTemplate = '---\nmeta:\n  title: 末班渡船\n  ⟦cursor⟧\n---\n@阿岚\n台词\n';
    const meta = withCursor(metaTemplate);
    const metaInput = open(service, meta.source, 2);
    const metaResult = service.getCompletions(metaInput, meta.offset);
    expect(metaResult?.items.map((item) => [item.name, item.insertText, item.source])).toEqual([
      ['author', 'author: ', 'base'],
      ['locale', 'locale: ', 'base'],
      ['version', 'version: ', 'base'],
    ]);
    expect(metaResult?.span).toEqual({ start: meta.offset, end: meta.offset });

    const prefixTemplate = '---\nmeta:\n  title: 末班渡船\n  au⟦cursor⟧\n---\n@阿岚\n';
    const prefix = withCursor(prefixTemplate);
    const prefixInput = open(service, prefix.source, 3);
    const prefixResult = service.getCompletions(prefixInput, prefix.offset);
    expect(prefixResult).toBeDefined();
    if (!prefixResult) return;
    expect(prefix.source.slice(prefixResult.span.start, prefixResult.span.end)).toBe('au');
    expect(prefixResult.items).toEqual([
      { name: 'author', insertText: 'author: ', kind: 'yaml-key', source: 'base' },
    ]);
    expect(applyCompletion(prefix.source, prefixResult.span, prefixResult.items[0]!)).toContain('  author: \n');

    const colonTemplate = '---\nmeta:\n  title: 末班渡船\n  au⟦cursor⟧:\n---\n@阿岚\n';
    const colon = withCursor(colonTemplate);
    const colonInput = open(service, colon.source, 4);
    const colonResult = service.getCompletions(colonInput, colon.offset);
    expect(colonResult).toBeDefined();
    if (!colonResult) return;
    expect(colon.source.slice(colonResult.span.start, colonResult.span.end)).toBe('au');
    expect(colonResult.items).toEqual([
      { name: 'author', insertText: 'author', kind: 'yaml-key', source: 'base' },
    ]);
    expect(applyCompletion(colon.source, colonResult.span, colonResult.items[0]!)).toContain('  author:\n');
  });

  it('completes Cast casting keys and sequence item fields', () => {
    const service = createService();

    const castingTemplate = '---\ncasting:\n  ⟦cursor⟧\n---\n@阿岚\n';
    const casting = withCursor(castingTemplate);
    const castingInput = open(service, casting.source);
    expect(service.getCompletions(castingInput, casting.offset)?.items.map((item) => [item.name, item.source])).toEqual([
      ['characters', 'dramark-cast'],
      ['groups', 'dramark-cast'],
    ]);

    const itemTemplate = '---\ncasting:\n  characters:\n    - name: 船长\n      aliases: [阿岚]\n      ⟦cursor⟧\n---\n@阿岚\n';
    const item = withCursor(itemTemplate);
    const itemInput = open(service, item.source, 2);
    expect(service.getCompletions(itemInput, item.offset)?.items.map((candidate) => [candidate.name, candidate.insertText])).toEqual([
      ['actor', 'actor: '],
    ]);

    const groupTemplate = '---\ncasting:\n  groups:\n    - name: 合唱队\n      ⟦cursor⟧\n---\n@阿岚\n';
    const group = withCursor(groupTemplate);
    const groupInput = open(service, group.source, 3);
    expect(service.getCompletions(groupInput, group.offset)?.items.map((candidate) => [candidate.name, candidate.insertText])).toEqual([
      ['members', 'members: '],
    ]);

    const newItemTemplate = '---\ncasting:\n  characters:\n    - na⟦cursor⟧\n---\n@阿岚\n';
    const newItem = withCursor(newItemTemplate);
    const newItemInput = open(service, newItem.source, 4);
    const newItemResult = service.getCompletions(newItemInput, newItem.offset);
    expect(newItemResult).toBeDefined();
    if (!newItemResult) return;
    expect(newItem.source.slice(newItemResult.span.start, newItemResult.span.end)).toBe('na');
    expect(newItemResult.items).toEqual([
      { name: 'name', insertText: 'name: ', kind: 'yaml-key', source: 'dramark-cast' },
    ]);
    expect(applyCompletion(newItem.source, newItemResult.span, newItemResult.items[0]!)).toContain('    - name: \n');

    const newGroupTemplate = '---\ncasting:\n  groups:\n    - mem⟦cursor⟧\n---\n@阿岚\n';
    const newGroup = withCursor(newGroupTemplate);
    const newGroupInput = open(service, newGroup.source, 5);
    const newGroupResult = service.getCompletions(newGroupInput, newGroup.offset);
    expect(newGroupResult?.items.map((candidate) => [candidate.name, candidate.insertText])).toEqual([
      ['members', 'members: '],
    ]);

    const colonItemTemplate = '---\ncasting:\n  characters:\n    - na⟦cursor⟧:\n---\n@阿岚\n';
    const colonItem = withCursor(colonItemTemplate);
    const colonItemInput = open(service, colonItem.source, 6);
    const colonItemResult = service.getCompletions(colonItemInput, colonItem.offset);
    expect(colonItemResult?.items).toEqual([
      { name: 'name', insertText: 'name', kind: 'yaml-key', source: 'dramark-cast' },
    ]);
  });

  it('suppresses duplicate keys across base and plugin schemas', () => {
    const extraPlugin: EditorPlugin = {
      id: 'extra',
      source: 'dramark-cast',
      analyze(): PluginAnalysis {
        return {
          diagnostics: [],
          completions: [],
          identities: new Map(),
          hoverLines: new Map(),
          frontmatterKeys: [
            { path: [], keys: ['meta', 'extraTop'] },
            { path: ['meta'], keys: ['title', 'extraMeta'] },
          ],
        };
      },
    };
    const service = createService({ lintEnabled: true, enabledPlugins: ['cast', 'extra'] }, [castPlugin, extraPlugin]);
    const top = withCursor('---\n⟦cursor⟧\n---\n@阿岚\n');
    const topInput = open(service, top.source);
    expect(service.getCompletions(topInput, top.offset)?.items.map((item) => [item.name, item.source])).toEqual([
      ['meta', 'base'],
      ['casting', 'dramark-cast'],
      ['extraTop', 'dramark-cast'],
    ]);

    const meta = withCursor('---\nmeta:\n  ⟦cursor⟧\n---\n@阿岚\n');
    const metaInput = open(service, meta.source, 2);
    expect(service.getCompletions(metaInput, meta.offset)?.items.map((item) => [item.name, item.source])).toEqual([
      ['title', 'base'],
      ['author', 'base'],
      ['locale', 'base'],
      ['version', 'base'],
      ['extraMeta', 'dramark-cast'],
    ]);
  });

  it('removes Cast frontmatter keys but keeps body signature completions when Cast is disabled', () => {
    const service = createService({ enabledPlugins: ['cast'] });
    const yamlTemplate = '---\ncasting:\n  characters:\n    - name: 船长\n      aliases: [阿岚]\n  ⟦cursor⟧\n---\n@阿岚\n';
    const yaml = withCursor(yamlTemplate);
    const yamlInput = open(service, yaml.source);
    expect(service.getCompletions(yamlInput, yaml.offset)?.items.map((item) => item.name)).toEqual(['groups']);

    service.updateOptions({ enabledPlugins: [] });
    const disabledYaml = service.getCompletions(yamlInput, yaml.offset);
    expect(disabledYaml?.items ?? []).toEqual([]);

    const bodySource = '---\ncasting:\n  characters:\n    - name: 船长\n      aliases: [阿岚]\n---\n@阿岚\n@水手\n@';
    const bodyInput = open(service, bodySource, 2);
    const disabledBody = service.getCompletions(bodyInput, bodySource.length);
    expect(disabledBody?.items.map((item) => [item.name, item.source])).toEqual([
      ['阿岚', 'base'],
      ['水手', 'base'],
    ]);

    service.updateOptions({ enabledPlugins: ['cast'] });
    const enabledBody = service.getCompletions(bodyInput, bodySource.length);
    expect(enabledBody?.items.map((item) => item.name)).toEqual(['阿岚', '水手', '船长']);
  });

  it('maps CRLF, BOM, and non-BMP surrogate offsets and handles body with BOM', () => {
    const service = createService();
    const yamlTemplate = '\uFEFF---\r\nmeta:\r\n  title: 😀末班渡船\r\n  ⟦cursor⟧\r\n---\r\n@阿岚\r\n台词\r\n';
    const yaml = withCursor(yamlTemplate);
    const yamlInput = open(service, yaml.source);
    const yamlResult = service.getCompletions(yamlInput, yaml.offset);
    expect(yamlResult?.span).toEqual({ start: yaml.offset, end: yaml.offset });
    expect(yamlResult?.items.map((item) => item.name)).toEqual(['author', 'locale', 'version']);

    const bodySource = '\uFEFF@阿岚\r\n@水手\r\n@阿岚 @水';
    const bodyInput = open(service, bodySource, 2);
    const bodyResult = service.getCompletions(bodyInput, bodySource.length);
    expect(bodyResult).toBeDefined();
    if (!bodyResult) return;
    expect(bodySource.slice(bodyResult.span.start, bodyResult.span.end)).toBe('水');
    expect(bodyResult.items.map((item) => item.name)).toEqual(['水手']);
    expect(applyCompletion(bodySource, bodyResult.span, bodyResult.items[0]!)).toBe('\uFEFF@阿岚\r\n@水手\r\n@阿岚 @水手');
  });

  it('never treats thematic breaks, delimiter lines, or frontmatter-less prose as YAML', () => {
    const service = createService();
    const markdown = '# 标题\n---\n@甲\n台词\n';
    const markdownInput = open(service, markdown);
    const breakEnd = markdown.indexOf('---') + 3;
    expect(service.getCompletions(markdownInput, breakEnd)).toBeUndefined();
    expect(service.getCompletions(markdownInput, breakEnd + 1)).toBeUndefined();

    const prose = 'meta:\n  title: 无头部\n  author: 甲\n';
    const proseInput = open(service, prose, 2);
    expect(service.getCompletions(proseInput, prose.indexOf('author:') + 2)).toBeUndefined();

    const fixtureInput = open(service, fixtureSource, 3);
    expect(service.getCompletions(fixtureInput, 0)).toBeUndefined();
    expect(service.getCompletions(fixtureInput, 1)).toBeUndefined();
    const closingStart = fixtureSource.indexOf('---\n# 码头');
    expect(service.getCompletions(fixtureInput, closingStart + 1)).toBeUndefined();
    expect(service.getCompletions(fixtureInput, fixtureSource.indexOf('@阿岚') + 1)).toBeDefined();
  });

  it('keeps YAML and body contexts mutually exclusive inside frontmatter', () => {
    const service = createService();
    const template = '---\n@⟦cursor⟧\n---\n@阿岚\n台词\n';
    const marked = withCursor(template);
    const input = open(service, marked.source);
    const result = service.getCompletions(input, marked.offset);
    expect(result?.items ?? []).toEqual([]);
    expect(result?.items.some((item) => item.kind === 'body')).toBe(false);
  });

  it('resolves quoted mapping keys and keeps dash-only YAML list completion valid', () => {
    const service = createService();
    for (const quoted of ['"meta":', "'meta':"]) {
      const marked = withCursor(`---\n${quoted}\n  title: x\n  ⟦cursor⟧\n---\n@甲\n`);
      const input = open(service, marked.source);
      expect(service.getCompletions(input, marked.offset)?.items.map((item) => item.name)).toEqual([
        'author',
        'locale',
        'version',
      ]);
    }

    const dash = withCursor('---\ncasting:\n  characters:\n    -⟦cursor⟧\n---\n@甲\n');
    const dashInput = open(service, dash.source);
    const dashResult = service.getCompletions(dashInput, dash.offset);
    expect(dashResult).toEqual({
      span: { start: dash.offset, end: dash.offset },
      items: [
        { name: 'name', insertText: ' name: ', kind: 'yaml-key', source: 'dramark-cast' },
        { name: 'aliases', insertText: ' aliases: ', kind: 'yaml-key', source: 'dramark-cast' },
        { name: 'actor', insertText: ' actor: ', kind: 'yaml-key', source: 'dramark-cast' },
      ],
    });
    expect(applyCompletion(dash.source, dashResult!.span, dashResult!.items[0]!)).toContain('    - name: \n');

    const dashSpace = withCursor('---\ncasting:\n  characters:\n    - ⟦cursor⟧\n---\n@甲\n');
    const dashSpaceInput = open(service, dashSpace.source);
    expect(service.getCompletions(dashSpaceInput, dashSpace.offset)?.items.map((item) => item.insertText)).toEqual([
      'name: ',
      'aliases: ',
      'actor: ',
    ]);
  });
});

describe('DraMarkService completion localization', () => {
  it('localizes Cast completion details and falls back to English', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 船长',
      '      aliases: [阿岚]',
      '      actor: 演员甲',
      '---',
      '@阿',
      '',
    ].join('\n');
    const localized = (locale: string): string | undefined => {
      const service = createService({}, [castPlugin], locale);
      const input = open(service, source);
      return service.getCompletions(input, source.indexOf('@阿') + 2)?.items
        .find((item) => item.name === '阿岚')?.detail;
    };
    expect(localized('en')).toBe('Alias → 船长 · Actor: 演员甲');
    expect(localized('zh-CN')).toBe('别名 → 船长 · 演员：演员甲');
    expect(localized('zh-SG')).toBe('别名 → 船长 · 演员：演员甲');
    expect(localized('fr-FR')).toBe('Alias → 船长 · Actor: 演员甲');
  });
});
