import { describe, expect, it } from 'vitest';
import {
  clampOffset,
  clampSelectionToSpan,
  clampSpan,
  COMPLETION_TRIGGER_CHARACTERS,
  DIAGNOSTIC_SOURCES,
  isRequestCurrent,
  optionsKey,
  resolveExtensionOptions,
  SEMANTIC_TOKEN_TYPES,
  type LiveGuard,
  type RequestGuard,
} from './state.js';

describe('extension options', () => {
  it('maps settings to service options with enabled defaults', () => {
    expect(resolveExtensionOptions(undefined, undefined)).toEqual({
      lintEnabled: true,
      enabledPlugins: ['cast'],
    });
    expect(resolveExtensionOptions(true, true)).toEqual({
      lintEnabled: true,
      enabledPlugins: ['cast'],
    });
    expect(resolveExtensionOptions(false, true)).toEqual({
      lintEnabled: false,
      enabledPlugins: ['cast'],
    });
    expect(resolveExtensionOptions(true, false)).toEqual({
      lintEnabled: true,
      enabledPlugins: [],
    });
    expect(resolveExtensionOptions(false, false)).toEqual({
      lintEnabled: false,
      enabledPlugins: [],
    });
  });

  it('builds a stable key that changes with either option', () => {
    const base = resolveExtensionOptions(true, true);
    const same = resolveExtensionOptions(true, true);
    const noLint = resolveExtensionOptions(false, true);
    const noCast = resolveExtensionOptions(true, false);
    expect(optionsKey(base)).toBe(optionsKey(same));
    expect(optionsKey(base)).not.toBe(optionsKey(noLint));
    expect(optionsKey(base)).not.toBe(optionsKey(noCast));
    expect(optionsKey(noLint)).not.toBe(optionsKey(noCast));
  });
});

describe('request guard', () => {
  const request: RequestGuard = {
    uri: 'file:///play.dramark',
    version: 3,
    generation: 7,
    configKey: 'config-a',
    cancelled: false,
  };
  const live: LiveGuard = {
    uri: 'file:///play.dramark',
    version: 3,
    generation: 7,
    configKey: 'config-a',
    languageId: 'dramark',
  };

  it('accepts a current request with matching live state', () => {
    expect(isRequestCurrent(request, live, 'config-a', true)).toBe(true);
  });

  it('rejects cancelled, stale, foreign, and service-invalid requests', () => {
    expect(isRequestCurrent({ ...request, cancelled: true }, live, 'config-a', true)).toBe(false);
    expect(isRequestCurrent(request, undefined, 'config-a', true)).toBe(false);
    expect(isRequestCurrent(request, live, 'config-a', false)).toBe(false);
    expect(isRequestCurrent(request, live, 'config-b', true)).toBe(false);
    expect(isRequestCurrent(request, { ...live, uri: 'file:///other.dramark' }, 'config-a', true)).toBe(false);
    expect(isRequestCurrent(request, { ...live, version: 4 }, 'config-a', true)).toBe(false);
    expect(isRequestCurrent(request, { ...live, generation: 8 }, 'config-a', true)).toBe(false);
    expect(isRequestCurrent(request, { ...live, configKey: 'config-b' }, 'config-a', true)).toBe(false);
    expect(isRequestCurrent({ ...request, configKey: 'config-b' }, live, 'config-a', true)).toBe(false);
    expect(isRequestCurrent(request, { ...live, languageId: 'markdown' }, 'config-a', true)).toBe(false);
  });
});

describe('span clamping', () => {
  it('normalizes selection ranges into their symbol span', () => {
    const span = { start: 10, end: 20 };
    expect(clampSelectionToSpan(span, { start: 12, end: 18 })).toEqual({ start: 12, end: 18 });
    expect(clampSelectionToSpan(span, { start: 2, end: 8 })).toEqual({ start: 10, end: 10 });
    expect(clampSelectionToSpan(span, { start: 24, end: 30 })).toEqual({ start: 20, end: 20 });
    expect(clampSelectionToSpan(span, { start: 8, end: 14 })).toEqual({ start: 10, end: 14 });
    expect(clampSelectionToSpan(span, { start: 16, end: 26 })).toEqual({ start: 16, end: 20 });
    expect(clampSelectionToSpan(span, { start: 18, end: 12 })).toEqual({ start: 18, end: 18 });
  });

  it('clamps offsets and spans to document bounds', () => {
    expect(clampOffset(-4, 10)).toBe(0);
    expect(clampOffset(4, 10)).toBe(4);
    expect(clampOffset(44, 10)).toBe(10);
    expect(clampOffset(Number.NaN, 10)).toBe(0);
    expect(clampSpan({ start: -2, end: 40 }, 10)).toEqual({ start: 0, end: 10 });
    expect(clampSpan({ start: 12, end: 8 }, 10)).toEqual({ start: 10, end: 10 });
    expect(clampSpan({ start: 3, end: 3 }, 10)).toEqual({ start: 3, end: 3 });
  });
});

describe('adapter constants', () => {
  it('keeps diagnostic sources and semantic token order aligned with contracts', () => {
    expect(DIAGNOSTIC_SOURCES).toEqual([
      'dramark',
      'dramark-lint',
      'dramark-yaml',
      'dramark-cast',
    ]);
    expect(SEMANTIC_TOKEN_TYPES).toEqual([
      'dramarkCharacter',
      'dramarkMood',
      'dramarkScene',
      'dramarkSong',
      'dramarkSpoken',
      'dramarkAction',
      'dramarkCue',
      'dramarkReference',
      'dramarkComment',
    ]);
    expect(new Set(SEMANTIC_TOKEN_TYPES).size).toBe(SEMANTIC_TOKEN_TYPES.length);
    expect(COMPLETION_TRIGGER_CHARACTERS).toEqual(['@']);
  });
});
