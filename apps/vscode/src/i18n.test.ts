import { describe, expect, it } from 'vitest';
import { formatList, resolveLocale, translate } from './i18n.js';

describe('extension runtime localization', () => {
  it('defaults to English, selects Simplified Chinese variants, and falls back to English', () => {
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(resolveLocale('en-US')).toBe('en');
    expect(resolveLocale('fr-FR')).toBe('en');
    expect(resolveLocale('zh-TW')).toBe('en');
    expect(resolveLocale('zh-Hant')).toBe('en');
    for (const locale of ['zh', 'zh-CN', 'zh-cn', 'zh-SG', 'zh-Hans', 'zh-Hans-CN']) {
      expect(resolveLocale(locale), locale).toBe('zh-CN');
    }
  });

  it('formats messages and lists with the selected catalog and English fallback', () => {
    expect(translate('en', 'hover.characterDeclaration', '阿岚')).toBe('Character declaration: 阿岚');
    expect(translate('zh-CN', 'hover.characterDeclaration', '阿岚')).toBe('角色声明：阿岚');
    expect(translate('fr-FR', 'hover.characterDeclaration', '阿岚')).toBe('Character declaration: 阿岚');
    expect(translate('zh-SG', 'cast.groupCandidate', '甲')).toBe('甲（分组）');
    expect(formatList('en', ['甲', '乙', '丙'])).toBe('甲, 乙, 丙');
    expect(formatList('zh-CN', ['甲', '乙', '丙'])).toBe('甲、乙、丙');
    expect(formatList('fr-FR', ['甲', '乙'])).toBe('甲, 乙');
    expect(formatList('en', [])).toBe('');
  });
});
