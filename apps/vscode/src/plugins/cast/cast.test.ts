import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PluginAnalysis, Snapshot } from '../../contracts.js';
import { parseDraMark } from 'remark-dramark/v1';
import { analyzeSource } from '../../libdramark/index.js';
import { castPlugin } from './index.js';

const fixtureSource = fs.readFileSync(new URL('../../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

const expectedKeys = [
  { path: [], keys: ['casting'] },
  { path: ['casting'], keys: ['characters', 'groups'] },
  { path: ['casting', 'characters', '[]'], keys: ['name', 'aliases', 'actor'] },
  { path: ['casting', 'groups', '[]'], keys: ['name', 'members'] },
];

function analyze(source: string, locale = 'zh-CN'): PluginAnalysis {
  const analyzed = analyzeSource(source, locale);
  const snapshot: Snapshot = {
    uri: 'file:///cast-test.dramark',
    version: 1,
    source,
    result: analyzed.result,
    lint: analyzed.lint,
    model: analyzed.model,
  };
  return castPlugin.analyze(snapshot, locale);
}

describe('cast plugin', () => {
  it('registers as the built-in Cast plugin', () => {
    expect(castPlugin.id).toBe('cast');
    expect(castPlugin.source).toBe('dramark-cast');
  });

  it('maps the shared acceptance fixture without conflicts', () => {
    const analysis = analyze(fixtureSource);

    expect(analysis.diagnostics).toEqual([]);
    expect([...analysis.identities.keys()]).toEqual(['船长', '阿岚']);

    const captain = analysis.identities.get('船长');
    const alias = analysis.identities.get('阿岚');
    expect(captain).toHaveLength(1);
    expect(alias).toHaveLength(1);
    expect(captain?.[0]).toMatchObject({
      kind: 'character',
      canonicalName: '船长',
      aliases: ['阿岚'],
      members: [],
    });
    expect(captain?.[0]?.actor).toBeUndefined();
    expect(alias?.[0]).toEqual(captain?.[0]);

    const definitionSpan = captain?.[0]?.definitionSpan;
    expect(definitionSpan && fixtureSource.slice(definitionSpan.start, definitionSpan.end)).toBe('船长');

    expect(
      analysis.completions.map((item) => ({
        name: item.name,
        insertText: item.insertText,
        kind: item.kind,
        source: item.source,
      })),
    ).toEqual([
      { name: '船长', insertText: '船长', kind: 'character', source: 'dramark-cast' },
      { name: '阿岚', insertText: '阿岚', kind: 'alias', source: 'dramark-cast' },
    ]);
    expect(analysis.completions[0]?.detail).toContain('角色：船长');
    expect(analysis.completions[1]?.detail).toContain('别名 → 船长');

    expect(analysis.hoverLines.get('船长')).toEqual(['规范名：船长']);
    expect(analysis.hoverLines.get('阿岚')).toEqual(['规范名：船长']);
    expect(analysis.hoverLines.has('水手')).toBe(false);
    expect(analysis.frontmatterKeys).toEqual(expectedKeys);
  });

  it('reports conflicts at both definitions, refuses to pick a hover candidate, and clears after a fix', () => {
    const ambiguous = fixtureSource.replace(
      '      aliases: [阿岚]\n',
      '      aliases: [阿岚]\n    - name: 新船员\n      aliases: [阿岚]\n',
    );
    const analysis = analyze(ambiguous);

    expect(analysis.diagnostics).toHaveLength(2);
    for (const diagnostic of analysis.diagnostics) {
      expect(diagnostic.source).toBe('dramark-cast');
      expect(diagnostic.code).toBe('CAST_AMBIGUOUS_NAME');
      expect(diagnostic.severity).toBe('warning');
      expect(diagnostic.message).toContain('阿岚');
      expect(diagnostic.message).toContain('船长');
      expect(diagnostic.message).toContain('新船员');
      expect(ambiguous.slice(diagnostic.start, diagnostic.end)).toBe('阿岚');
    }
    expect(new Set(analysis.diagnostics.map((diagnostic) => `${diagnostic.start}:${diagnostic.end}`)).size).toBe(2);

    const hover = analysis.hoverLines.get('阿岚');
    expect(hover).toEqual(['候选：船长、新船员']);
    expect(hover?.some((line) => line.startsWith('规范名：') || line.startsWith('演员：'))).toBe(false);
    expect(analysis.hoverLines.get('船长')).toEqual(['规范名：船长']);
    expect(analysis.hoverLines.get('新船员')).toEqual(['规范名：新船员']);

    const aliasCompletions = analysis.completions.filter((item) => item.name === '阿岚');
    expect(aliasCompletions).toHaveLength(1);
    expect(aliasCompletions[0]).toMatchObject({
      name: '阿岚',
      insertText: '阿岚',
      kind: 'alias',
      source: 'dramark-cast',
    });
    expect(aliasCompletions[0]?.detail).toContain('歧义');
    expect(aliasCompletions[0]?.detail).toContain('船长');
    expect(aliasCompletions[0]?.detail).toContain('新船员');
    expect(analysis.completions.some((item) => item.name === '新船员' && item.kind === 'character')).toBe(true);

    const fixed = ambiguous.replace('    - name: 新船员\n      aliases: [阿岚]\n', '    - name: 新船员\n      aliases: [新阿岚]\n');
    const fixedAnalysis = analyze(fixed);
    expect(fixedAnalysis.diagnostics).toEqual([]);
    expect(fixedAnalysis.hoverLines.get('阿岚')).toEqual(['规范名：船长']);
    expect(fixedAnalysis.hoverLines.get('新阿岚')).toEqual(['规范名：新船员']);
  });

  it('completes group names and shows original group members', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 阿岚',
      '  groups:',
      '    - name: 合唱队',
      '      members: [水手, 阿岚, 水手]',
      '    - name: 空组',
      '---',
      '@阿岚',
      '台词',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toEqual([]);
    expect([...analysis.identities.keys()]).toEqual(['阿岚', '合唱队', '空组']);
    expect(analysis.identities.get('合唱队')?.[0]).toMatchObject({
      kind: 'group',
      canonicalName: '合唱队',
      aliases: [],
      members: ['水手', '阿岚', '水手'],
    });
    expect(analysis.identities.has('水手')).toBe(false);
    expect(analysis.hoverLines.get('合唱队')).toEqual(['组合：合唱队', '组合成员：水手、阿岚、水手']);
    expect(analysis.hoverLines.get('空组')).toEqual(['组合：空组', '组合成员：']);

    expect(analysis.completions.map((item) => [item.name, item.insertText, item.kind])).toEqual([
      ['阿岚', '阿岚', 'character'],
      ['合唱队', '合唱队', 'group'],
      ['空组', '空组', 'group'],
    ]);
    expect(analysis.completions[1]?.detail).toBe('分组：合唱队 · 成员：水手、阿岚、水手');
    expect(analysis.completions.every((item) => item.source === 'dramark-cast')).toBe(true);
  });

  it('includes group kind and candidates when a character and group share a name', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 甲',
      '  groups:',
      '    - name: 甲',
      '      members: [乙]',
      '---',
      '@甲',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toHaveLength(2);
    expect(analysis.diagnostics.every((diagnostic) => diagnostic.message.includes('甲（分组）'))).toBe(true);
    expect(analysis.diagnostics.every((diagnostic) => diagnostic.message.includes('甲'))).toBe(true);
    expect(analysis.hoverLines.get('甲')).toEqual(['候选：甲、甲（分组）']);
    const completion = analysis.completions.find((item) => item.name === '甲');
    expect(completion).toMatchObject({ insertText: '甲', kind: 'character', source: 'dramark-cast' });
    expect(completion?.detail).toContain('歧义');
    expect(completion?.detail).toContain('甲（分组）');
  });

  it('shows actor information for canonical names and aliases', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 船长',
      '      aliases: [阿岚]',
      '      actor: 演员甲',
      '---',
      '@阿岚',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.hoverLines.get('船长')).toEqual(['规范名：船长', '演员：演员甲']);
    expect(analysis.hoverLines.get('阿岚')).toEqual(['规范名：船长', '演员：演员甲']);
    expect(analysis.completions.find((item) => item.name === '船长')?.detail).toBe('角色：船长 · 演员：演员甲');
    expect(analysis.completions.find((item) => item.name === '阿岚')?.detail).toBe('别名 → 船长 · 演员：演员甲');
  });

  it('escapes safe punctuation but skips unsafe insertion completions', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: " 阿岚"',
      '      aliases: ["阿\\n岚", "A.B"]',
      '    - name: "安全 名"',
      '---',
      '@阿岚',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.identities.has(' 阿岚')).toBe(true);
    expect(analysis.identities.has('阿\n岚')).toBe(true);
    expect(analysis.completions.map((item) => [item.name, item.insertText, item.kind])).toEqual([
      ['A.B', 'A\\.B', 'alias'],
      ['安全 名', '安全 名', 'character'],
    ]);
    expect(analysis.completions.every((item) => item.name === item.name.trim())).toBe(true);
    expect(analysis.completions.every((item) => !item.name.includes('\n'))).toBe(true);
  });

  it('keeps valid entries when local fields and items are invalid', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 甲',
      '      aliases: 不是序列',
      '      actor: 42',
      '    - 标量条目',
      '    - actor: 无名字',
      '    - name: ""',
      '    - name: 乙',
      '      aliases: [有效, 42, "", " 尾"]',
      '      extra: 保留',
      '  groups: {}',
      '  unknown: 原样',
      '---',
      '@乙',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toHaveLength(8);
    for (const diagnostic of analysis.diagnostics) {
      expect(diagnostic.source).toBe('dramark-cast');
      expect(diagnostic.code).toBe('CAST_INVALID_FIELD');
      expect(diagnostic.severity).toBe('error');
      expect(diagnostic.start).toBeGreaterThanOrEqual(0);
      expect(diagnostic.end).toBeGreaterThan(diagnostic.start);
      expect(diagnostic.end).toBeLessThanOrEqual(source.length);
    }
    expect([...analysis.identities.keys()]).toEqual(['甲', '乙', '有效', ' 尾']);
    expect(analysis.identities.get('甲')?.[0]).toMatchObject({
      kind: 'character',
      canonicalName: '甲',
      aliases: [],
      members: [],
    });
    expect(analysis.identities.get('甲')?.[0]?.actor).toBeUndefined();
    expect(analysis.identities.get('乙')?.[0]?.aliases).toEqual(['有效', ' 尾']);
    expect(analysis.identities.has('42')).toBe(false);
    expect(analysis.identities.has('')).toBe(false);
    expect(analysis.identities.has('无名字')).toBe(false);
    expect(analysis.completions.map((item) => item.name)).toEqual(['甲', '乙', '有效']);
    expect(analysis.hoverLines.get('有效')).toEqual(['规范名：乙']);
  });

  it('reports a non-map casting value and skips casting inference', () => {
    const source = ['---', 'casting: 错误', '---', '@甲', ''].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toHaveLength(1);
    expect(analysis.diagnostics[0]).toMatchObject({
      source: 'dramark-cast',
      code: 'CAST_INVALID_FIELD',
      severity: 'error',
    });
    const diagnostic = analysis.diagnostics[0];
    expect(diagnostic && source.slice(diagnostic.start, diagnostic.end)).toBe('错误');
    expect(analysis.identities.size).toBe(0);
    expect(analysis.completions).toEqual([]);
    expect(analysis.hoverLines.size).toBe(0);
    expect(analysis.frontmatterKeys).toEqual(expectedKeys);
  });

  it('does not infer from non-map roots or malformed YAML', () => {
    for (const source of [
      ['---', '- casting', '---', '@甲', ''].join('\n'),
      ['---', 'casting: [', '---', '@甲', ''].join('\n'),
    ]) {
      const analysis = analyze(source);
      expect(analysis.diagnostics).toEqual([]);
      expect(analysis.identities.size).toBe(0);
      expect(analysis.completions).toEqual([]);
      expect(analysis.hoverLines.size).toBe(0);
      expect(analysis.frontmatterKeys).toEqual(expectedKeys);
    }
  });

  it('returns the schema but no cast data without frontmatter or casting', () => {
    const withoutFrontmatter = analyze('@阿岚\n还等吗？\n');
    expect(withoutFrontmatter.diagnostics).toEqual([]);
    expect(withoutFrontmatter.identities.size).toBe(0);
    expect(withoutFrontmatter.completions).toEqual([]);
    expect(withoutFrontmatter.hoverLines.size).toBe(0);
    expect(withoutFrontmatter.frontmatterKeys).toEqual(expectedKeys);

    const withoutCasting = analyze(['---', 'meta:', '  title: 无人物表', '---', '@甲', ''].join('\n'));
    expect(withoutCasting.diagnostics).toEqual([]);
    expect(withoutCasting.identities.size).toBe(0);
    expect(withoutCasting.completions).toEqual([]);
    expect(withoutCasting.hoverLines.size).toBe(0);
    expect(withoutCasting.frontmatterKeys).toEqual(expectedKeys);
  });

  it('ignores unknown fields and never infers identities from the body', () => {
    const source = [
      '---',
      'casting:',
      '  unknown: 原样',
      '  characters:',
      '    - name: 甲',
      '      extra: 保留',
      '  groups:',
      '    - name: 组合',
      '      extra: 忽略',
      '---',
      '```',
      'casting:',
      '  characters:',
      '    - name: 假角色',
      '```',
      '@甲 @乙',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toEqual([]);
    expect([...analysis.identities.keys()]).toEqual(['甲', '组合']);
    expect(analysis.identities.has('假角色')).toBe(false);
    expect(analysis.identities.has('乙')).toBe(false);
    expect(analysis.hoverLines.has('假角色')).toBe(false);
    expect(analysis.completions.map((item) => item.name)).toEqual(['甲', '组合']);
  });

  it('deduplicates lookup keys within one identity without reporting conflicts', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 甲',
      '      aliases: [甲, 甲, 乙, 乙]',
      '---',
      '@乙',
      '',
    ].join('\n');
    const analysis = analyze(source);

    expect(analysis.diagnostics).toEqual([]);
    expect(analysis.identities.get('甲')).toHaveLength(1);
    expect(analysis.identities.get('乙')).toHaveLength(1);
    expect(analysis.identities.get('甲')?.[0]?.aliases).toEqual(['甲', '甲', '乙', '乙']);
    expect(analysis.completions.map((item) => item.name)).toEqual(['甲', '乙']);
    expect(analysis.hoverLines.get('甲')).toEqual(['规范名：甲']);
    expect(analysis.hoverLines.get('乙')).toEqual(['规范名：甲']);
  });

  it('localizes diagnostics, hover, and completion details with English fallback', () => {
    const source = [
      '---',
      'casting:',
      '  characters:',
      '    - name: 甲',
      '      aliases: [乙]',
      '      actor: 演员',
      '  groups:',
      '    - name: 甲',
      '---',
      '@甲',
      '',
    ].join('\n');
    const english = analyze(source, 'en');
    expect(english.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'Name "甲" matches multiple identities: 甲, 甲 (group).',
      'Name "甲" matches multiple identities: 甲, 甲 (group).',
    ]);
    expect(english.hoverLines.get('甲')).toEqual(['Candidates: 甲, 甲 (group)']);
    expect(english.completions.find((item) => item.name === '甲')?.detail).toBe(
      'Character: 甲 · Actor: 演员 (ambiguous: 甲, 甲 (group))',
    );

    const fallback = analyze(source, 'fr-FR');
    expect(fallback.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(
      english.diagnostics.map((diagnostic) => diagnostic.message),
    );
    expect(fallback.hoverLines.get('甲')).toEqual(english.hoverLines.get('甲'));
    expect(fallback.completions.find((item) => item.name === '甲')?.detail).toBe(
      english.completions.find((item) => item.name === '甲')?.detail,
    );

    const groupSource = [
      '---',
      'casting:',
      '  groups:',
      '    - name: 合唱队',
      '      members: [水手, 阿岚]',
      '---',
      '@合唱队',
      '',
    ].join('\n');
    const group = analyze(groupSource, 'en');
    expect(group.hoverLines.get('合唱队')).toEqual(['Group: 合唱队', 'Members: 水手, 阿岚']);
    expect(group.completions[0]?.detail).toBe('Group: 合唱队 · Members: 水手, 阿岚');
  });

  it('leaves the snapshot, parse result, and source untouched', () => {
    const analyzed = analyzeSource(fixtureSource);
    const parsed = parseDraMark(fixtureSource);
    const snapshot: Snapshot = {
      uri: 'file:///purity.dramark',
      version: 7,
      source: fixtureSource,
      result: analyzed.result,
      lint: analyzed.lint,
      model: analyzed.model,
    };
    const beforeSource = snapshot.source;
    const beforeResult = structuredClone(snapshot.result);
    const beforeLint = structuredClone(snapshot.lint);
    const beforeModel = structuredClone(snapshot.model);

    const analysis = castPlugin.analyze(snapshot);

    expect(analysis.completions).toHaveLength(2);
    expect(snapshot.source).toBe(beforeSource);
    expect(snapshot.result).toEqual(beforeResult);
    expect(snapshot.lint).toEqual(beforeLint);
    expect(snapshot.model).toEqual(beforeModel);
    expect(snapshot.result).toEqual(parsed);
  });
});
