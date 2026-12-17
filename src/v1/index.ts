import { parseBlocks } from './blocks.js';
import type { Diagnostic, ParseResult } from './types.js';

export type { Block, Diagnostic, Inline, ParseResult, Span } from './types.js';

export function parseDraMark(source: string): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const blocks = parseBlocks(source, diagnostics);
  return { source, blocks, diagnostics };
}

export { lintDraMark } from './lint.js';
export type { LintIssue } from './lint.js';
export { formatDiagnosticMessage, resolveMessageLocale, type MessageLocale } from './messages.js';
