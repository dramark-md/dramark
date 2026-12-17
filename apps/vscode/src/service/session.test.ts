import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EditorPlugin, Input, PluginAnalysis } from '../contracts.js';
import { analyzeSource } from '../libdramark/index.js';
import { castPlugin } from '../plugins/cast/index.js';
import { DraMarkService } from './session.js';

const fixtureSource = fs.readFileSync(new URL('../tests/fixtures/acceptance.dramark', import.meta.url), 'utf8');

function createService(
  options: Partial<{ lintEnabled: boolean; enabledPlugins: readonly string[] }> = { lintEnabled: true, enabledPlugins: ['cast'] },
  plugins: readonly EditorPlugin[] = [castPlugin],
  locale = 'zh-CN',
): { service: DraMarkService; analyzeCalls: () => number } {
  let calls = 0;
  const service = new DraMarkService(options, {
    analyze: (source: string) => {
      calls += 1;
      return analyzeSource(source, locale);
    },
    plugins,
    locale,
  });
  return { service, analyzeCalls: () => calls };
}

function input(source: string, version = 1, uri = 'file:///session-test.dramark'): Input {
  return { uri, version, source };
}

describe('DraMarkService sessions and snapshots', () => {
  it('checks the source and version for pairing without analyzing the intermediate text', () => {
    const { service, analyzeCalls } = createService();
    const current = input('$$ 归航\n', 2);
    service.openDocument(current);
    expect(service.isCurrent(current)).toBe(true);
    expect(service.isCurrent({ ...current, version: 1 })).toBe(false);
    expect(service.isCurrent({ ...current, source: '$$ 旧稿\n' })).toBe(false);
    service.closeDocument(current.uri);
    expect(service.isCurrent(current)).toBe(false);
    expect(analyzeCalls()).toBe(0);
  });

  it('uses defaults without plugins or lint changes', () => {
    const service = new DraMarkService();
    expect(service.getOptions()).toEqual({ lintEnabled: true, enabledPlugins: [] });
    expect(service.getSessionToken('file:///missing.dramark')).toBeUndefined();
    expect(service.isCurrent({ uri: 'file:///missing.dramark', version: 1 })).toBe(false);

    const document = input('@甲\n台词\n');
    service.openDocument(document);
    const snapshot = service.getSnapshot(document);
    expect(snapshot?.source).toBe(document.source);
    expect(snapshot?.uri).toBe(document.uri);
    expect(snapshot?.version).toBe(1);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(service.getDiagnostics(document)).toEqual([]);
    expect(service.getHover(document, document.source.indexOf('@甲') + 1)?.lines).toEqual([
      'Character declaration: 甲',
    ]);
  });

  it('keeps a session token across updates and drops caches only when version or source changes', () => {
    const { service, analyzeCalls } = createService();
    const uri = 'file:///update.dramark';
    const first = input(fixtureSource, 1, uri);
    service.openDocument(first);
    const token = service.getSessionToken(uri);
    expect(token).toBeTypeOf('number');

    const firstSnapshot = service.getSnapshot(first);
    expect(firstSnapshot).toBeDefined();
    expect(analyzeCalls()).toBe(1);
    expect(service.getSnapshot(first)).toBe(firstSnapshot);
    expect(analyzeCalls()).toBe(1);

    const late = input('stale late source', 1, uri);
    expect(service.getSnapshot(late)).toBe(firstSnapshot);
    expect(service.getSnapshot(late)?.source).toBe(fixtureSource);
    expect(analyzeCalls()).toBe(1);

    service.updateDocument(first);
    expect(service.getSessionToken(uri)).toBe(token);
    expect(service.getSnapshot(first)).toBe(firstSnapshot);
    expect(analyzeCalls()).toBe(1);

    const nextSource = '@甲\n新的台词\n';
    service.updateDocument(input(nextSource, 1, uri));
    expect(service.getSessionToken(uri)).toBe(token);
    const updatedSnapshot = service.getSnapshot(input('mismatched', 1, uri));
    expect(updatedSnapshot).not.toBe(firstSnapshot);
    expect(updatedSnapshot?.source).toBe(nextSource);
    expect(analyzeCalls()).toBe(2);

    service.updateDocument(input(nextSource, 2, uri));
    expect(service.getSessionToken(uri)).toBe(token);
    expect(service.isCurrent({ uri, version: 1 })).toBe(false);
    expect(service.isCurrent({ uri, version: 2 })).toBe(true);
    expect(service.getSnapshot(first)).toBeUndefined();
    expect(service.getDiagnostics(first)).toBeUndefined();
    expect(service.getCompletions(first, 0)).toBeUndefined();
    expect(service.getHover(first, 0)).toBeUndefined();
    expect(analyzeCalls()).toBe(2);

    const versionTwo = input(nextSource, 2, uri);
    const secondSnapshot = service.getSnapshot(versionTwo);
    expect(secondSnapshot?.version).toBe(2);
    expect(analyzeCalls()).toBe(3);
  });

  it('treats updates without an active session as opens and close/reopen as a new session', () => {
    const { service, analyzeCalls } = createService();
    const uri = 'file:///reopen.dramark';
    const first = input(fixtureSource, 5, uri);
    service.updateDocument(first);
    const firstToken = service.getSessionToken(uri);
    expect(firstToken).toBeTypeOf('number');
    const firstSnapshot = service.getSnapshot(first);
    expect(analyzeCalls()).toBe(1);

    service.closeDocument(uri);
    expect(service.getSessionToken(uri)).toBeUndefined();
    expect(service.isCurrent({ uri, version: 5 })).toBe(false);
    expect(service.getSnapshot(first)).toBeUndefined();
    expect(service.getDiagnostics(first)).toBeUndefined();

    service.openDocument(first);
    const secondToken = service.getSessionToken(uri);
    expect(secondToken).toBeTypeOf('number');
    expect(secondToken).not.toBe(firstToken);
    const secondSnapshot = service.getSnapshot(first);
    expect(secondSnapshot).not.toBe(firstSnapshot);
    expect(secondSnapshot?.uri).toBe(uri);
    expect(secondSnapshot?.version).toBe(5);
    expect(analyzeCalls()).toBe(2);

    service.closeDocument(uri);
    const reopenedDifferentVersion = input(fixtureSource, 6, uri);
    service.openDocument(reopenedDifferentVersion);
    expect(service.getSnapshot(first)).toBeUndefined();
    expect(service.getSnapshot(reopenedDifferentVersion)).toBeDefined();
    expect(analyzeCalls()).toBe(3);
  });

  it('parses once per version across provider queries and option changes', () => {
    const { service, analyzeCalls } = createService();
    const document = input(fixtureSource, 1, 'file:///providers.dramark');
    service.openDocument(document);
    const declarationOffset = fixtureSource.indexOf('@阿岚') + 1;

    const diagnostics = service.getDiagnostics(document);
    const completions = service.getCompletions(document, declarationOffset);
    const hover = service.getHover(document, declarationOffset);
    const tokens = service.getSemanticTokens(document);
    const symbols = service.getDocumentSymbols(document);
    const folding = service.getFoldingRanges(document);
    const snapshot = service.getSnapshot(document);

    expect(diagnostics).toBeDefined();
    expect(completions).toBeDefined();
    expect(hover).toBeDefined();
    expect(tokens).toBeDefined();
    expect(symbols).toBeDefined();
    expect(folding).toBeDefined();
    expect(snapshot).toBeDefined();
    expect(analyzeCalls()).toBe(1);
    expect(service.getSnapshot(document)).toBe(snapshot);

    service.updateOptions({ lintEnabled: false });
    expect(service.getOptions().lintEnabled).toBe(false);
    const withoutLint = service.getDiagnostics(document);
    expect(withoutLint?.some((diagnostic) => diagnostic.source === 'dramark-lint')).toBe(false);
    expect(service.getSnapshot(document)).toBe(snapshot);
    expect(analyzeCalls()).toBe(1);

    service.updateOptions({ lintEnabled: true });
    const withLint = service.getDiagnostics(document);
    expect(withLint?.some((diagnostic) => diagnostic.source === 'dramark-lint')).toBe(true);
    expect(service.getSnapshot(document)).toBe(snapshot);
    expect(analyzeCalls()).toBe(1);

    service.updateOptions({ enabledPlugins: [] });
    expect(service.getOptions().enabledPlugins).toEqual([]);
    expect(service.getDiagnostics(document)?.some((diagnostic) => diagnostic.source === 'dramark-cast')).toBe(false);
    expect(service.getHover(document, declarationOffset)?.lines).not.toContain('规范名：船长');
    expect(service.getCompletions(document, declarationOffset)?.items.some((item) => item.source === 'dramark-cast')).toBe(false);
    expect(service.getSnapshot(document)).toBe(snapshot);
    expect(analyzeCalls()).toBe(1);
  });

  it('caches plugin analyses per snapshot and ordered enabled ids without analyzing disabled plugins', () => {
    let pluginCalls = 0;
    const countingCast: EditorPlugin = {
      id: 'cast',
      source: 'dramark-cast',
      analyze(snapshot, locale): PluginAnalysis {
        pluginCalls += 1;
        return castPlugin.analyze(snapshot, locale);
      },
    };
    const { service, analyzeCalls } = createService(
      { lintEnabled: true, enabledPlugins: [] },
      [countingCast],
    );
    const uri = 'file:///plugins.dramark';
    const document = input(fixtureSource, 1, uri);
    const declarationOffset = fixtureSource.indexOf('@阿岚') + 1;
    service.openDocument(document);

    expect(service.getDiagnostics(document)?.every((diagnostic) => diagnostic.source === 'dramark-lint')).toBe(true);
    expect(service.getHover(document, declarationOffset)?.lines).toEqual(['角色声明：阿岚']);
    expect(service.getCompletions(document, declarationOffset)?.items.every((item) => item.source === 'base')).toBe(true);
    expect(pluginCalls).toBe(0);
    expect(analyzeCalls()).toBe(1);

    service.updateOptions({ enabledPlugins: ['cast'] });
    const snapshot = service.getSnapshot(document);
    expect(service.getDiagnostics(document)).toBeDefined();
    expect(pluginCalls).toBe(1);
    expect(service.getHover(document, declarationOffset)?.lines).toContain('规范名：船长');
    expect(service.getCompletions(document, declarationOffset)?.items.some((item) => item.source === 'dramark-cast')).toBe(true);
    expect(pluginCalls).toBe(1);

    service.updateOptions({ lintEnabled: false });
    expect(service.getDiagnostics(document)).toBeDefined();
    expect(pluginCalls).toBe(1);
    expect(service.getSnapshot(document)).toBe(snapshot);

    service.updateOptions({ enabledPlugins: [] });
    expect(service.getDiagnostics(document)).not.toContainEqual(expect.objectContaining({ source: 'dramark-cast' }));
    expect(pluginCalls).toBe(1);

    service.updateOptions({ enabledPlugins: ['cast'] });
    expect(service.getHover(document, declarationOffset)?.lines).toContain('规范名：船长');
    expect(pluginCalls).toBe(1);

    service.updateDocument(input('@甲\n新台词\n', 2, uri));
    service.updateOptions({ lintEnabled: true });
    expect(service.getDiagnostics(input('@甲\n新台词\n', 2, uri))).toBeDefined();
    expect(pluginCalls).toBe(2);
    expect(analyzeCalls()).toBe(2);
  });

  it('keeps the snapshot, parse result, lint, and model unchanged across base queries', () => {
    const { service } = createService();
    const document = input(fixtureSource, 1, 'file:///purity.dramark');
    service.openDocument(document);
    const snapshot = service.getSnapshot(document);
    if (!snapshot) throw new Error('expected snapshot');
    const before = structuredClone({
      result: snapshot.result,
      lint: snapshot.lint,
      model: snapshot.model,
    });
    const declarationOffset = fixtureSource.indexOf('@阿岚') + 1;

    service.getDiagnostics(document);
    service.getCompletions(document, declarationOffset);
    service.getHover(document, declarationOffset);
    service.getSemanticTokens(document);
    service.getDocumentSymbols(document);
    service.getFoldingRanges(document);

    expect(snapshot.result).toEqual(before.result);
    expect(snapshot.lint).toEqual(before.lint);
    expect(snapshot.model).toEqual(before.model);
    expect(snapshot.source).toBe(fixtureSource);
  });
});
