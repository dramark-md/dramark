import { describe, expect, it } from 'vitest';
import { formatDiagnosticMessage, lintDraMark, parseDraMark } from '../v1/index.js';

describe('RC1 diagnostic messages', () => {
  it('distinguishes an open comment inside a cue without matching the original message', () => {
    const [body] = parseDraMark('%%\nNote').diagnostics;
    const [cue] = parseDraMark('^^\n%%\nNote\n^^').diagnostics;
    expect(body.code).toBe('UNCLOSED_COMMENT_BLOCK');
    expect(cue.code).toBe(body.code);
    expect(body.message).toBe('块注释缺少闭合的 %% 行。');
    expect(cue.message).toBe('Cue 内的块注释缺少闭合的 %% 行。');
    expect(formatDiagnosticMessage(body, 'en')).not.toMatch(/cue/i);
    const translated = { ...cue, message: 'placeholder' };
    expect(formatDiagnosticMessage(translated, 'en-US')).toContain('inside the cue');
    expect(formatDiagnosticMessage(translated, 'zh-Hans')).toBe(cue.message);
  });

  it('can display one lint result in different locales without changing it', () => {
    const result = parseDraMark('@甲\n+你好+');
    const [issue] = lintDraMark(result);
    const before = { ...issue };
    expect(issue.code).toBe('REDUNDANT_MODE');
    expect(formatDiagnosticMessage(issue, 'zh-cn')).toBe(issue.message);
    expect(formatDiagnosticMessage(issue, 'en')).toContain('inline markers');
    expect(formatDiagnosticMessage(issue, 'fr')).toBe(formatDiagnosticMessage(issue, 'en'));
    expect(issue).toEqual(before);
  });
});
