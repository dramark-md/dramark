import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type JsonObject = Record<string, unknown>;

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asObject(value: unknown, label: string): JsonObject {
  if (!isObject(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be a JSON array`);
  }
  return value;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  return value;
}

function readJson(relativePath: string): JsonObject {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(packageRoot, relativePath), 'utf8'));
  return asObject(parsed, relativePath);
}

function normalizeRegex(pattern: string): string {
  return pattern.replaceAll('\\A', '^').replaceAll('\\x{FEFF}', '\\uFEFF');
}

function compileRegex(pattern: string): RegExp {
  return new RegExp(normalizeRegex(pattern));
}

function collectRegexes(value: unknown, label: string, result: Array<{ label: string; pattern: string }>): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectRegexes(item, `${label}[${index}]`, result));
    return;
  }
  if (!isObject(value)) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if ((key === 'match' || key === 'begin' || key === 'end' || key === 'while') && typeof child === 'string') {
      result.push({ label: `${label}.${key}`, pattern: child });
    } else {
      collectRegexes(child, `${label}.${key}`, result);
    }
  }
}

function collectIncludes(value: unknown, result: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectIncludes(item, result));
    return;
  }
  if (!isObject(value)) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'include' && typeof child === 'string') {
      result.push(child);
    } else {
      collectIncludes(child, result);
    }
  }
}

function collectScopeNames(value: unknown, result: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((item) => collectScopeNames(item, result));
    return;
  }
  if (!isObject(value)) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if ((key === 'name' || key === 'contentName') && typeof child === 'string') {
      result.add(child);
    } else {
      collectScopeNames(child, result);
    }
  }
}

interface SnippetEntry {
  key: string;
  prefix: string;
  body: string;
  description: string;
}

function validateSnippetDollarSyntax(body: string): void {
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char !== '$') {
      continue;
    }
    const next = body[index + 1];
    if (next === undefined) {
      throw new Error(`dangling $ in snippet body: ${body}`);
    }
    if (next === '{') {
      let depth = 0;
      let cursor = index + 1;
      for (; cursor < body.length; cursor += 1) {
        const current = body[cursor];
        if (current === '\\') {
          cursor += 1;
          continue;
        }
        if (current === '{') {
          depth += 1;
        } else if (current === '}') {
          depth -= 1;
          if (depth === 0) {
            break;
          }
        }
      }
      if (depth !== 0 || cursor >= body.length) {
        throw new Error(`unbalanced \${ placeholder in snippet body: ${body}`);
      }
      index = cursor;
      continue;
    }
    if (next >= '0' && next <= '9') {
      let cursor = index + 1;
      while (cursor < body.length && body[cursor] >= '0' && body[cursor] <= '9') {
        cursor += 1;
      }
      index = cursor - 1;
      continue;
    }
    throw new Error(`unescaped literal $ in snippet body: ${body}`);
  }
}

function decodeSnippetEscapes(body: string): string {
  let result = '';
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char === '\\' && index + 1 < body.length) {
      const next = body[index + 1];
      if (next === '$' || next === '}' || next === '\\') {
        result += next;
        index += 1;
        continue;
      }
    }
    result += char;
  }
  return result;
}

function parseSnippets(source: JsonObject): Map<string, SnippetEntry> {
  const prefixes = new Set<string>();
  const entries = new Map<string, SnippetEntry>();
  for (const [key, value] of Object.entries(source)) {
    const item = asObject(value, `snippet ${key}`);
    const rawPrefix = item.prefix;
    const prefixValues: string[] = typeof rawPrefix === 'string'
      ? [rawPrefix]
      : asArray(rawPrefix, `snippet ${key}.prefix`).map((prefix, index) => asString(prefix, `snippet ${key}.prefix[${index}]`));
    expect(prefixValues.length, `snippet ${key} must have a prefix`).toBeGreaterThan(0);
    const firstPrefix = prefixValues[0];
    if (firstPrefix === undefined) {
      throw new Error(`snippet ${key} is missing a prefix`);
    }
    for (const prefix of prefixValues) {
      expect(prefix.length, `snippet ${key} has an empty prefix`).toBeGreaterThan(0);
      expect(prefixes.has(prefix), `duplicate snippet prefix ${prefix}`).toBe(false);
      prefixes.add(prefix);
    }
    const rawBody = item.body;
    const lines = typeof rawBody === 'string'
      ? [rawBody]
      : asArray(rawBody, `snippet ${key}.body`).map((line, index) => asString(line, `snippet ${key}.body[${index}]`));
    const description = asString(item.description, `snippet ${key}.description`);
    expect(description.trim().length, `snippet ${key} must have a description`).toBeGreaterThan(0);
    const body = lines.join('\n');
    validateSnippetDollarSyntax(body);
    entries.set(firstPrefix, { key, prefix: firstPrefix, body, description });
  }
  return entries;
}

function localRule(grammar: JsonObject, include: string): JsonObject | undefined {
  if (!include.startsWith('#')) {
    return undefined;
  }
  const repository = asObject(grammar.repository, 'grammar.repository');
  const rule = repository[include.slice(1)];
  return rule === undefined ? undefined : asObject(rule, `grammar.repository.${include.slice(1)}`);
}

function firstTopLevelIncludeForLine(grammar: JsonObject, line: string): string | undefined {
  const patterns = asArray(grammar.patterns, 'grammar.patterns');
  for (const rawPattern of patterns) {
    const pattern = asObject(rawPattern, 'top-level pattern');
    const include = asString(pattern.include, 'top-level pattern.include');
    if (!include.startsWith('#')) {
      return include;
    }
    const rule = localRule(grammar, include);
    if (rule === undefined) {
      throw new Error(`unresolved include ${include}`);
    }
    const expression = typeof rule.match === 'string'
      ? rule.match
      : typeof rule.begin === 'string'
        ? rule.begin
        : undefined;
    if (expression !== undefined) {
      if (compileRegex(expression).test(line)) {
        return include;
      }
      continue;
    }
    if (Array.isArray(rule.patterns)) {
      for (const nested of rule.patterns) {
        if (isObject(nested) && typeof nested.match === 'string' && compileRegex(nested.match).test(line)) {
          return include;
        }
      }
    }
  }
  return undefined;
}

describe('DraMark VS Code static assets', () => {
  const manifest = readJson('package.json');
  const contributes = asObject(manifest.contributes, 'manifest.contributes');

  it('declares language, grammar and snippet paths that exist', () => {
    const languages = asArray(contributes.languages, 'contributes.languages');
    const dramarkLanguage = languages
      .map((entry, index) => asObject(entry, `contributes.languages[${index}]`))
      .find((entry) => entry.id === 'dramark');
    expect(dramarkLanguage).toBeDefined();
    const languageConfigurationPath = asString(dramarkLanguage?.configuration, 'dramark configuration path');
    expect(languageConfigurationPath).toBe('./language-configuration.json');
    expect(fs.existsSync(path.join(packageRoot, languageConfigurationPath))).toBe(true);

    const grammars = asArray(contributes.grammars, 'contributes.grammars');
    const dramarkGrammar = grammars
      .map((entry, index) => asObject(entry, `contributes.grammars[${index}]`))
      .find((entry) => entry.language === 'dramark');
    expect(dramarkGrammar).toBeDefined();
    expect(dramarkGrammar?.scopeName).toBe('source.dramark');
    const grammarPath = asString(dramarkGrammar?.path, 'dramark grammar path');
    expect(grammarPath).toBe('./syntaxes/dramark.tmLanguage.json');
    expect(fs.existsSync(path.join(packageRoot, grammarPath))).toBe(true);
    const embeddedLanguages = asObject(dramarkGrammar?.embeddedLanguages, 'dramark embeddedLanguages');
    expect(embeddedLanguages['meta.embedded.block.frontmatter.dramark']).toBe('yaml');

    const snippets = asArray(contributes.snippets, 'contributes.snippets');
    const dramarkSnippets = snippets
      .map((entry, index) => asObject(entry, `contributes.snippets[${index}]`))
      .find((entry) => entry.language === 'dramark');
    expect(dramarkSnippets).toBeDefined();
    const snippetPath = asString(dramarkSnippets?.path, 'dramark snippet path');
    expect(snippetPath).toBe('%snippets.path%');
    for (const file of ['package.nls.json', 'package.nls.zh-cn.json']) {
      const resource = readJson(file);
      const keys = [...JSON.stringify(manifest).matchAll(/"%([\w.]+)%"/g)].map(match => match[1]);
      expect(Object.keys(resource).sort()).toEqual(keys.sort());
      for (const key of Object.keys(resource)) expect(asString(resource[key], key).trim()).not.toBe('');
      const relative = asString(resource['snippets.path'], 'localized snippet path');
      expect(fs.existsSync(path.join(packageRoot, relative))).toBe(true);
    }
  });

  it('keeps language-configuration valid and focused on DraMark delimiters', () => {
    const configuration = readJson('language-configuration.json');
    const allowedKeys = new Set([
      'comments',
      'brackets',
      'autoCloseBefore',
      'autoClosingPairs',
      'surroundingPairs',
      'wordPattern',
      'indentationRules',
    ]);
    for (const key of Object.keys(configuration)) {
      expect(allowedKeys.has(key), `unexpected language-configuration key ${key}`).toBe(true);
    }

    const comments = asObject(configuration.comments, 'comments');
    expect(comments.lineComment).toBe('%');
    const blockComment = asArray(comments.blockComment, 'comments.blockComment');
    expect(blockComment).toEqual(['%%', '%%']);

    const brackets = asArray(configuration.brackets, 'brackets').map((entry, index) => {
      const pair = asArray(entry, `brackets[${index}]`);
      expect(pair).toHaveLength(2);
      return [asString(pair[0], `brackets[${index}][0]`), asString(pair[1], `brackets[${index}][1]`)] as const;
    });
    for (const pair of [['[', ']'], ['{', '}']] as const) {
      expect(brackets).toContainEqual(pair);
    }

    const autoClosingPairs = asArray(configuration.autoClosingPairs, 'autoClosingPairs').map((entry, index) => {
      const item = asObject(entry, `autoClosingPairs[${index}]`);
      return {
        open: asString(item.open, `autoClosingPairs[${index}].open`),
        close: asString(item.close, `autoClosingPairs[${index}].close`),
      };
    });
    const surroundingPairs = asArray(configuration.surroundingPairs, 'surroundingPairs').map((entry, index) => {
      const pair = asArray(entry, `surroundingPairs[${index}]`);
      expect(pair).toHaveLength(2);
      return [asString(pair[0], `surroundingPairs[${index}][0]`), asString(pair[1], `surroundingPairs[${index}][1]`)] as const;
    });
    for (const pair of [['[', ']'], ['{', '}'], ['$', '$'], ['+', '+'], ['^', '^']] as const) {
      expect(autoClosingPairs).toContainEqual({ open: pair[0], close: pair[1] });
      expect(surroundingPairs).toContainEqual(pair);
    }
    expect(autoClosingPairs.map((pair) => pair.open)).not.toContain('%');
    const autoCloseBefore = asString(configuration.autoCloseBefore, 'autoCloseBefore');
    for (const character of '，。！？') {
      expect(autoCloseBefore).toContain(character);
    }

    const wordPattern = asObject(configuration.wordPattern, 'wordPattern');
    const wordRegex = new RegExp(
      asString(wordPattern.pattern, 'wordPattern.pattern'),
      asString(wordPattern.flags, 'wordPattern.flags'),
    );
    for (const word of ['阿岚', 'Peter', '水手2', 'Élodie', 'Jose\u0301', 'Андрей', 'ليلى', '𠮷野', 'O’Neill']) {
      expect(('@' + word + '[stage]').match(wordRegex)?.[0]).toBe(word);
    }
    expect(wordRegex.test('   ')).toBe(false);

    const indentationRules = asObject(configuration.indentationRules, 'indentationRules');
    const increase = asString(indentationRules.increaseIndentPattern, 'indentationRules.increaseIndentPattern');
    const decrease = asString(indentationRules.decreaseIndentPattern, 'indentationRules.decreaseIndentPattern');
    expect(() => new RegExp(increase)).not.toThrow();
    expect(() => new RegExp(decrease)).not.toThrow();
  });

  it('provides RC1 snippets with unique prefixes and escaped literal dollars', () => {
    const loadSnippets = (file: string): Map<string, SnippetEntry> => {
      const resource = readJson(file);
      return parseSnippets(readJson(asString(resource['snippets.path'], 'localized snippet path')));
    };
    const snippets = loadSnippets('package.nls.zh-cn.json');
    const english = loadSnippets('package.nls.json');
    expect([...english.keys()].sort()).toEqual([...snippets.keys()].sort());
    const structure = (body: string): string => body.replace(/:[A-Za-z\p{Script=Han}]+(?=\})/gu, '');
    for (const [prefix, entry] of english) {
      expect(entry.body + entry.description).not.toMatch(/\p{Script=Han}/u);
      expect(structure(entry.body)).toBe(structure(snippets.get(prefix)!.body));
    }
    const byPrefix = new Map<string, SnippetEntry>();
    for (const entry of snippets.values()) {
      byPrefix.set(entry.prefix, entry);
    }
    const decoded = (prefix: string): string => {
      const entry = byPrefix.get(prefix);
      expect(entry, `missing snippet ${prefix}`).toBeDefined();
      if (entry === undefined) {
        return '';
      }
      return decodeSnippetEscapes(entry.body);
    };

    for (const prefix of [
      'dm-char',
      'dm-song',
      'dm-spoken-block',
      'dm-translation',
      'dm-translation-end',
      'dm-cue',
      'dm-cue-block',
      'dm-action',
      'dm-comment',
    ]) {
      expect(byPrefix.has(prefix), `missing snippet ${prefix}`).toBe(true);
    }

    const character = decoded('dm-char');
    expect(character).toContain('@${1:角色}');
    expect(character).toContain('[${3:情绪}]');

    const songLines = decoded('dm-song').split('\n');
    expect(songLines.some((line) => line.startsWith('$$ '))).toBe(true);
    expect(songLines).toContain('$$');
    expect(songLines).toContain('@${2:角色}');

    const spokenLines = decoded('dm-spoken-block').split('\n');
    expect(spokenLines.filter((line) => line === '++')).toHaveLength(2);
    expect(spokenLines).toContain('@${1:角色}');

    const translation = decoded('dm-translation');
    expect(translation).toContain('@${1:角色}');
    expect(translation).toContain('= ${2:原文}');
    expect(decoded('dm-translation-end').split('\n')[0]).toBe('=');

    expect(decoded('dm-cue')).toContain('^${1:提示内容}^');
    expect(decoded('dm-cue-block').split('\n').filter((line) => line === '^^')).toHaveLength(2);
    expect(decoded('dm-action')).toContain('{${1:动作}}');
    expect(decoded('dm-comment')).toContain('% ${1:备注}');

    for (const entry of snippets.values()) {
      const body = decodeSnippetEscapes(entry.body);
      expect(body).not.toContain(':::');
      expect(body).not.toContain('$$$');
    }
  });

  it('defines a source.dramark grammar that embeds YAML frontmatter and defers to built-in Markdown', () => {
    const grammar = readJson('syntaxes/dramark.tmLanguage.json');
    expect(grammar.scopeName).toBe('source.dramark');
    const repository = asObject(grammar.repository, 'grammar.repository');

    const frontmatter = asObject(repository.frontmatter, 'repository.frontmatter');
    expect(frontmatter.name).toBe('meta.embedded.block.frontmatter.dramark');
    expect(frontmatter.contentName).toBe('meta.embedded.block.frontmatter.dramark');
    const frontmatterPatterns = asArray(frontmatter.patterns, 'frontmatter.patterns').map((pattern, index) => asObject(pattern, `frontmatter.patterns[${index}]`));
    expect(frontmatterPatterns).toContainEqual({ include: 'source.yaml' });
    const beginSource = asString(frontmatter.begin, 'frontmatter.begin');
    const endSource = asString(frontmatter.end, 'frontmatter.end');
    expect(beginSource).toContain('\\A');
    expect(beginSource).toContain('---');
    expect(endSource).toContain('---');
    const beginRegex = compileRegex(beginSource);
    expect(beginRegex.test('---')).toBe(true);
    expect(beginRegex.test('\uFEFF---')).toBe(true);
    expect(beginRegex.test('---   ')).toBe(true);
    expect(beginRegex.test('正文\n---')).toBe(false);
    expect(beginRegex.test(' ---')).toBe(false);
    expect(compileRegex(endSource).test('---')).toBe(true);

    const topLevelPatterns = asArray(grammar.patterns, 'grammar.patterns').map((pattern, index) => asString(asObject(pattern, `patterns[${index}]`).include, `patterns[${index}].include`));
    const firstMarkdownInclude = topLevelPatterns.findIndex((include) => include.startsWith('text.html.markdown#'));
    expect(firstMarkdownInclude).toBeGreaterThan(0);
    for (const required of [
      '#frontmatter',
      '#block-comment',
      '#cue-block',
      '#song-marker',
      '#spoken-block-marker',
      '#cast-exit',
      '#translation-exit',
      '#translation-reference',
      '#character-declaration',
      '#line-comment',
    ]) {
      expect(topLevelPatterns.indexOf(required), `top-level include ${required}`).toBeGreaterThanOrEqual(0);
      expect(topLevelPatterns.indexOf(required), `top-level precedence of ${required}`).toBeLessThan(firstMarkdownInclude);
    }

    for (const required of [
      'text.html.markdown#separator',
      'text.html.markdown#heading',
      'text.html.markdown#fenced_code_block',
    ]) {
      expect(topLevelPatterns).toContain(required);
    }

    const allIncludes: string[] = [];
    collectIncludes(grammar, allIncludes);
    expect(allIncludes).toContain('text.html.markdown#inline');
    expect(allIncludes).not.toContain('text.html.markdown');
    expect(allIncludes.some((include) => include.includes('markdown.math'))).toBe(false);
    expect(JSON.stringify(grammar)).not.toMatch(/markup\.math|meta\.embedded\.math/);

    for (const include of allIncludes) {
      if (include.startsWith('#')) {
        expect(repository[include.slice(1)], `missing local include ${include}`).toBeDefined();
      } else if (include !== 'source.yaml' && include !== 'text.html.derivative') {
        expect(include).toMatch(/^text\.html\.markdown#[A-Za-z0-9_-]+$/);
      }
    }

    const paragraph = asObject(repository.paragraph, 'repository.paragraph');
    const paragraphPatterns = asArray(paragraph.patterns, 'paragraph.patterns').map((pattern, index) => asString(asObject(pattern, `paragraph.patterns[${index}]`).include, `paragraph.patterns[${index}].include`));
    const markdownInline = paragraphPatterns.indexOf('text.html.markdown#inline');
    expect(paragraphPatterns).toContain('text.html.derivative');
    expect(paragraphPatterns).toContain('text.html.markdown#heading-setext');
    const continues = compileRegex(asString(paragraph.while, 'paragraph.while'));
    for (const line of ['===', '----', '    续行']) expect(continues.test(line), line).toBe(true);
    for (const line of ['---', '=', '@甲', '$$ 歌', '++', '[place]: ./a.md']) expect(continues.test(line), line).toBe(false);
    expect(markdownInline).toBeGreaterThan(0);
    for (const inlinePattern of ['#escape', '#inline-cue', '#line-comment', '#action', '#inline-song', '#inline-spoken']) {
      expect(paragraphPatterns.indexOf(inlinePattern), `inline precedence of ${inlinePattern}`).toBeGreaterThanOrEqual(0);
      expect(paragraphPatterns.indexOf(inlinePattern), `inline precedence of ${inlinePattern}`).toBeLessThan(markdownInline);
    }
  });

  it('matches DraMark block constructs before Markdown and protects song markers from math', () => {
    const grammar = readJson('syntaxes/dramark.tmLanguage.json');
    const repository = asObject(grammar.repository, 'grammar.repository');

    expect(firstTopLevelIncludeForLine(grammar, '$$ 起航')).toBe('#song-marker');
    expect(firstTopLevelIncludeForLine(grammar, '$$')).toBe('#song-marker');
    expect(firstTopLevelIncludeForLine(grammar, '++')).toBe('#spoken-block-marker');
    expect(firstTopLevelIncludeForLine(grammar, '@@')).toBe('#cast-exit');
    expect(firstTopLevelIncludeForLine(grammar, '= Hold the door.')).toBe('#translation-reference');
    expect(firstTopLevelIncludeForLine(grammar, '=')).toBe('#translation-exit');
    expect(firstTopLevelIncludeForLine(grammar, '@阿岚 [低声]')).toBe('#character-declaration');
    expect(firstTopLevelIncludeForLine(grammar, '^^')).toBe('#cue-block');
    expect(firstTopLevelIncludeForLine(grammar, '%%')).toBe('#block-comment');
    expect(firstTopLevelIncludeForLine(grammar, '% 备注')).toBe('#line-comment');

    const songMarker = new RegExp(asString(asObject(repository['song-marker'], 'song-marker').match, 'song-marker.match'));
    expect(songMarker.test('$$ 起航')).toBe(true);
    expect(songMarker.test('$$')).toBe(true);
    expect(songMarker.test('$$ % 备注')).toBe(true);
    expect(songMarker.test('$$$')).toBe(false);
    expect(songMarker.test('$$标题')).toBe(false);

    const inlineSong = new RegExp(asString(asObject(repository['inline-song'], 'inline-song').match, 'inline-song.match'));
    expect(inlineSong.test('$离岸啦$')).toBe(true);
    expect(inlineSong.test('$甲^灯光 $1^乙$')).toBe(true);
    expect(inlineSong.test('$$')).toBe(false);
    expect(inlineSong.test('$5和$8')).toBe(true);

    const inlineSpoken = new RegExp(asString(asObject(repository['inline-spoken'], 'inline-spoken').match, 'inline-spoken.match'));
    expect(inlineSpoken.test('+念白+')).toBe(true);
    expect(inlineSpoken.test('C++')).toBe(false);
    expect(inlineSpoken.test('++')).toBe(false);

    const inlineCue = new RegExp(asString(asObject(repository['inline-cue'], 'inline-cue').match, 'inline-cue.match'));
    expect(inlineCue.test('^LX 1^')).toBe(true);
    expect(inlineCue.test('^^')).toBe(false);

    const lineComment = new RegExp(asString(asObject(repository['line-comment'], 'line-comment').match, 'line-comment.match'));
    expect(lineComment.test('% 备注')).toBe(true);
    expect(lineComment.test('20 % 试排')).toBe(true);
    expect(lineComment.test('20%')).toBe(false);

    const cueBlockBegin = new RegExp(asString(asObject(repository['cue-block'], 'cue-block').begin, 'cue-block.begin'));
    expect(cueBlockBegin.test('^^')).toBe(true);
    expect(cueBlockBegin.test('^^ % 说明')).toBe(false);

    const blockCommentBegin = new RegExp(asString(asObject(repository['block-comment'], 'block-comment').begin, 'block-comment.begin'));
    expect(blockCommentBegin.test('%%')).toBe(true);
    expect(blockCommentBegin.test('%% 备注')).toBe(false);

    const translationReference = new RegExp(asString(asObject(repository['translation-reference'], 'translation-reference').match, 'translation-reference.match'));
    expect(translationReference.test('= Hold the door.')).toBe(true);
    expect(translationReference.test('=ja')).toBe(false);
    const translationExit = new RegExp(asString(asObject(repository['translation-exit'], 'translation-exit').match, 'translation-exit.match'));
    expect(translationExit.test('=')).toBe(true);
    expect(translationExit.test('= % 备注')).toBe(true);
    expect(translationExit.test('= Hold the door.')).toBe(false);

    const actions = asArray(asObject(repository.action, 'action').patterns, 'action.patterns').map((pattern, index) => new RegExp(asString(asObject(pattern, `action.patterns[${index}]`).match, `action.patterns[${index}].match`)));
    expect(actions.some((regex) => regex.test('{看表}'))).toBe(true);
    expect(actions.some((regex) => regex.test('｛看表｝'))).toBe(false);

    const moods = asArray(asObject(repository.mood, 'mood').patterns, 'mood.patterns').map((pattern, index) => new RegExp(asString(asObject(pattern, `mood.patterns[${index}]`).match, `mood.patterns[${index}].match`)));
    expect(moods.some((regex) => regex.test('[低声]'))).toBe(true);
    expect(moods.some((regex) => regex.test('【齐声】'))).toBe(false);
  });

  it('leaves local performance text to Markdown and emphasizes only the delimiters', () => {
    const grammar = readJson('syntaxes/dramark.tmLanguage.json');
    const repository = asObject(grammar.repository, 'repository');
    for (const key of ['inline-song', 'inline-spoken']) {
      const rule = asObject(repository[key], key);
      const captures = asObject(rule.captures, 'captures');
      const body = asObject(captures['2'], 'body');
      expect(body.name).toMatch(/^meta\./);
      expect(body.patterns).toContainEqual({ include: 'text.html.markdown#inline' });
      for (const delimiter of ['1', '3']) {
        expect(asObject(captures[delimiter], delimiter).name).toMatch(/^keyword\.control\./);
      }
    }
  });

  it('keeps all grammar regexes valid and exposes manifest fallback scopes', () => {
    const grammar = readJson('syntaxes/dramark.tmLanguage.json');
    const regexes: Array<{ label: string; pattern: string }> = [];
    collectRegexes(grammar, 'grammar', regexes);
    expect(regexes.length).toBeGreaterThan(0);
    for (const { label, pattern } of regexes) {
      expect(() => compileRegex(pattern), `invalid regex at ${label}: ${pattern}`).not.toThrow();
    }

    const scopes = new Set<string>();
    collectScopeNames(grammar, scopes);
    const semanticScopes = asArray(contributes.semanticTokenScopes, 'contributes.semanticTokenScopes');
    const dramarkScopes = semanticScopes
      .map((entry, index) => asObject(entry, `semanticTokenScopes[${index}]`))
      .find((entry) => entry.language === 'dramark');
    expect(dramarkScopes).toBeDefined();
    const fallbackMap = asObject(dramarkScopes?.scopes, 'semanticTokenScopes.scopes');
    for (const [tokenType, rawFallbacks] of Object.entries(fallbackMap)) {
      const fallbacks = asArray(rawFallbacks, `semantic fallbacks for ${tokenType}`).map((fallback, index) => asString(fallback, `semantic fallback ${tokenType}[${index}]`));
      expect(fallbacks.some((fallback) => scopes.has(fallback)), `grammar has no fallback scope for ${tokenType}`).toBe(true);
    }
  });
});
