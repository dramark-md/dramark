import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EditorPlugin, PluginAnalysis, ServiceDiagnostic } from '../contracts.js';
import { analyzeSource } from '../libdramark/index.js';
import { castPlugin } from '../plugins/cast/index.js';
import { DraMarkService } from './session.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

function createService(
  options: Partial<{ lintEnabled: boolean; enabledPlugins: readonly string[] }> = {},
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

function openFixture(service: DraMarkService, source = fixtureSource, version = 1): { uri: string; version: number; source: string } {
  const input = { uri: 'file:///diagnostics-test.dramark', version, source };
  service.openDocument(input);
  return input;
}

function removeLastClosingSong(source: string): string {
  const lines = source.split('\n');
  const index = lines.lastIndexOf('$$');
  if (index < 0) return source;
  return [...lines.slice(0, index), ...lines.slice(index + 1)].join('\n');
}

describe('DraMarkService diagnostics', () => {
  it('formats parser and lint messages from typed issues by locale and English fallback', () => {
    const unclosedSource = removeLastClosingSong(fixtureSource);
    const analyzed = analyzeSource(unclosedSource);
    const parserDiagnostic = analyzed.result.diagnostics[0]!;
    const decoyResult = {
      ...analyzed.result,
      diagnostics: [{ ...parserDiagnostic, message: 'placeholder must not be matched' }],
    };
    const service = new DraMarkService(
      { lintEnabled: true, enabledPlugins: [] },
      {
        analyze: () => ({ result: decoyResult, lint: analyzed.lint, model: analyzed.model }),
        locale: 'en',
      },
    );
    const input = openFixture(service, unclosedSource);
    const diagnostics = service.getDiagnostics(input);
    expect(diagnostics?.find((item) => item.source === 'dramark')?.message).toBe(
      'Unclosed song. Check the opening line.',
    );
    expect(diagnostics?.find((item) => item.source === 'dramark-lint')?.message).toBe(
      'The inline markers match the default delivery. Consider removing them.',
    );

    const chinese = createService({}, [castPlugin], 'zh-CN');
    const chineseInput = openFixture(chinese, unclosedSource);
    const chineseDiagnostics = chinese.getDiagnostics(chineseInput);
    expect(chineseDiagnostics?.find((item) => item.source === 'dramark')?.message).toBe(
      '歌曲未闭合，请检查开启行。',
    );
    expect(chineseDiagnostics?.find((item) => item.source === 'dramark-lint')?.message).toBe(
      '行内唱念标记与所在段落的默认模式相同，可考虑移除。',
    );

    const fallback = createService({}, [castPlugin], 'fr-FR');
    const fallbackInput = openFixture(fallback, unclosedSource);
    const fallbackDiagnostics = fallback.getDiagnostics(fallbackInput);
    expect(fallbackDiagnostics?.find((item) => item.source === 'dramark')?.message).toBe(
      'Unclosed song. Check the opening line.',
    );
    expect(fallbackDiagnostics?.find((item) => item.source === 'dramark-lint')?.message).toBe(
      'The inline markers match the default delivery. Consider removing them.',
    );
  });

  it('localizes YAML and Cast diagnostics through the service locale', () => {
    const yamlSource = '---\n- one\n---\n';
    const yamlEnglish = createService({ lintEnabled: false }, [], 'en');
    const yamlEnglishInput = openFixture(yamlEnglish, yamlSource);
    expect(yamlEnglish.getDiagnostics(yamlEnglishInput)?.[0]?.message).toBe(
      'Frontmatter root must be a mapping.',
    );
    const yamlChinese = createService({ lintEnabled: false }, [], 'zh-CN');
    const yamlChineseInput = openFixture(yamlChinese, yamlSource);
    expect(yamlChinese.getDiagnostics(yamlChineseInput)?.[0]?.message).toBe(
      'Frontmatter 根节点必须是映射。',
    );

    const castSource = '---\ncasting: []\n---\n';
    const castEnglish = createService({ lintEnabled: false }, [castPlugin], 'en');
    const castEnglishInput = openFixture(castEnglish, castSource);
    expect(castEnglish.getDiagnostics(castEnglishInput)?.[0]?.message).toBe('casting must be a mapping.');
    const castChinese = createService({ lintEnabled: false }, [castPlugin], 'zh-CN');
    const castChineseInput = openFixture(castChinese, castSource);
    expect(castChinese.getDiagnostics(castChineseInput)?.[0]?.message).toBe('casting 必须是映射。');
  });

  it('reports base lint from the acceptance fixture and toggles only lint', () => {
    const service = createService();
    const input = openFixture(service);
    const diagnostics = service.getDiagnostics(input);
    expect(diagnostics).toEqual([
      expect.objectContaining({
        start: 114,
        end: 119,
        source: 'dramark-lint',
        code: 'REDUNDANT_MODE',
        severity: 'warning',
      }),
    ]);
    expect(diagnostics?.[0]?.message).toContain('行内唱念标记');

    service.updateOptions({ lintEnabled: false });
    expect(service.getDiagnostics(input)).toEqual([]);
    expect(service.getOptions()).toEqual({ lintEnabled: false, enabledPlugins: ['cast'] });

    service.updateOptions({ lintEnabled: true });
    expect(service.getDiagnostics(input)).toHaveLength(1);
  });

  it('merges parse, lint, YAML, and Cast diagnostics with exact spans in deterministic order', () => {
    const service = createService();
    const unclosed = removeLastClosingSong(fixtureSource);
    const input = openFixture(service, unclosed);
    const diagnostics = service.getDiagnostics(input);
    expect(diagnostics).toBeDefined();
    const parseDiagnostic = diagnostics?.find((item) => item.source === 'dramark');
    expect(parseDiagnostic).toMatchObject({
      start: 100,
      end: 100,
      code: 'UNCLOSED_SONG_CONTAINER',
      severity: 'warning',
    });
    expect(parseDiagnostic?.message.length).toBeGreaterThan(0);
    expect(diagnostics?.find((item) => item.source === 'dramark-lint')).toMatchObject({
      start: 114,
      end: 119,
      code: 'REDUNDANT_MODE',
      severity: 'warning',
    });

    const ambiguous = fixtureSource.replace(
      '      aliases: [阿岚]\n',
      '      aliases: [阿岚]\n    - name: 新船员\n      aliases: [阿岚]\n',
    );
    const combinedInput = openFixture(service, removeLastClosingSong(ambiguous), 2);
    const combined = service.getDiagnostics(combinedInput);
    expect(combined).toBeDefined();
    expect(new Set(combined?.map((item) => item.source))).toEqual(new Set(['dramark', 'dramark-lint', 'dramark-cast']));
    for (let index = 1; index < (combined?.length ?? 0); index += 1) {
      const previous = combined?.[index - 1];
      const current = combined?.[index];
      if (!previous || !current) continue;
      expect(previous.start <= current.start).toBe(true);
      if (previous.start === current.start) expect(previous.end <= current.end).toBe(true);
    }
  });

  it('keeps YAML and Cast diagnostics when lint is disabled', () => {
    const service = createService({ lintEnabled: false });
    const brokenYaml = fixtureSource.replace('  title: 末班渡船', '  title: [');
    const yamlInput = openFixture(service, brokenYaml);
    const yamlDiagnostics = service.getDiagnostics(yamlInput);
    expect(yamlDiagnostics?.some((item) => item.source === 'dramark-lint')).toBe(false);
    const yamlDiagnostic = yamlDiagnostics?.find((item) => item.source === 'dramark-yaml');
    expect(yamlDiagnostic).toMatchObject({
      source: 'dramark-yaml',
      code: 'YAML_SYNTAX',
      severity: 'error',
    });
    expect(yamlDiagnostic?.start).toBeGreaterThanOrEqual(4);
    expect(yamlDiagnostic?.end).toBeLessThanOrEqual(82);
    expect(service.getHover(yamlInput, brokenYaml.indexOf('@阿岚') + 1)?.lines).toContain('角色声明：阿岚');

    const ambiguous = fixtureSource.replace(
      '      aliases: [阿岚]\n',
      '      aliases: [阿岚]\n    - name: 新船员\n      aliases: [阿岚]\n',
    );
    const castInput = openFixture(service, ambiguous, 3);
    const castDiagnostics = service.getDiagnostics(castInput)?.filter((item) => item.source === 'dramark-cast');
    expect(castDiagnostics).toHaveLength(2);
    expect(castDiagnostics?.every((item) => item.code === 'CAST_AMBIGUOUS_NAME')).toBe(true);
    expect(castDiagnostics?.every((item) => ambiguous.slice(item.start, item.end) === '阿岚')).toBe(true);
  });

  it('removes Cast conflict diagnostics when Cast is disabled or fixed', () => {
    const service = createService();
    const ambiguous = fixtureSource.replace(
      '      aliases: [阿岚]\n',
      '      aliases: [阿岚]\n    - name: 新船员\n      aliases: [阿岚]\n',
    );
    const input = openFixture(service, ambiguous);
    expect(service.getDiagnostics(input)?.filter((item) => item.source === 'dramark-cast')).toHaveLength(2);

    service.updateOptions({ enabledPlugins: [] });
    expect(service.getDiagnostics(input)?.some((item) => item.source === 'dramark-cast')).toBe(false);
    expect(service.getDiagnostics(input)?.some((item) => item.source === 'dramark-lint')).toBe(true);

    service.updateOptions({ enabledPlugins: ['cast'] });
    expect(service.getDiagnostics(input)?.filter((item) => item.source === 'dramark-cast')).toHaveLength(2);

    const fixed = ambiguous.replace(
      '    - name: 新船员\n      aliases: [阿岚]\n',
      '    - name: 新船员\n      aliases: [新阿岚]\n',
    );
    service.updateDocument({ ...input, version: 2, source: fixed });
    const fixedInput = { ...input, version: 2, source: fixed };
    expect(service.getDiagnostics(fixedInput)?.some((item) => item.source === 'dramark-cast')).toBe(false);
    expect(service.getDiagnostics(fixedInput)?.some((item) => item.source === 'dramark-lint')).toBe(true);
  });

  it('deduplicates exact duplicates and sorts ties by source and code', () => {
    const duplicate: ServiceDiagnostic = {
      start: 0,
      end: 0,
      source: 'dramark-cast',
      code: 'B_DUP',
      severity: 'warning',
      message: 'duplicate',
    };
    const earlierCode: ServiceDiagnostic = {
      start: 0,
      end: 0,
      source: 'dramark-cast',
      code: 'A_FIRST',
      severity: 'hint',
      message: 'code order',
    };
    const laterSpan: ServiceDiagnostic = {
      start: 1,
      end: 2,
      source: 'dramark-cast',
      code: 'Z_LAST',
      severity: 'warning',
      message: 'later',
    };
    const plugin: EditorPlugin = {
      id: 'tie',
      source: 'dramark-cast',
      analyze(): PluginAnalysis {
        return {
          diagnostics: [duplicate, duplicate, earlierCode, laterSpan],
          completions: [],
          identities: new Map(),
          hoverLines: new Map(),
          frontmatterKeys: [],
        };
      },
    };
    const service = createService({ lintEnabled: true, enabledPlugins: ['tie'] }, [plugin]);
    const input = { uri: 'file:///dedupe.dramark', version: 1, source: '@甲\n台词\n' };
    service.openDocument(input);
    const diagnostics = service.getDiagnostics(input);
    expect(diagnostics?.map((item) => item.code)).toEqual(['A_FIRST', 'B_DUP', 'Z_LAST']);
    expect(diagnostics?.filter((item) => item.code === 'B_DUP')).toHaveLength(1);
    expect(diagnostics?.[1]).toMatchObject({ start: 0, end: 0 });
  });
});
