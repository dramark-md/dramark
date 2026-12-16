import type {
  DiagnosticSource,
  SemanticTokenType,
  ServiceOptions,
  Span,
} from '../contracts.js';

export const DIAGNOSTIC_SOURCES: readonly DiagnosticSource[] = [
  'dramark',
  'dramark-lint',
  'dramark-yaml',
  'dramark-cast',
];

export const SEMANTIC_TOKEN_TYPES: readonly SemanticTokenType[] = [
  'dramarkCharacter',
  'dramarkMood',
  'dramarkScene',
  'dramarkSong',
  'dramarkSpoken',
  'dramarkAction',
  'dramarkCue',
  'dramarkReference',
  'dramarkComment',
];

export const COMPLETION_TRIGGER_CHARACTERS: readonly string[] = ['@'];

export function resolveExtensionOptions(
  lintEnabled: boolean | undefined,
  castEnabled: boolean | undefined,
): ServiceOptions {
  return {
    lintEnabled: lintEnabled ?? true,
    enabledPlugins: (castEnabled ?? true) ? ['cast'] : [],
  };
}

export function optionsKey(options: ServiceOptions): string {
  return JSON.stringify({
    lintEnabled: options.lintEnabled,
    enabledPlugins: [...options.enabledPlugins],
  });
}

export interface RequestGuard {
  readonly uri: string;
  readonly version: number;
  readonly generation: number;
  readonly configKey: string;
  readonly cancelled: boolean;
}

export interface LiveGuard {
  readonly uri: string;
  readonly version: number;
  readonly generation: number;
  readonly configKey: string;
  readonly languageId: string;
}

export function isRequestCurrent(
  request: RequestGuard,
  live: LiveGuard | undefined,
  currentConfigKey: string,
  serviceCurrent: boolean,
): boolean {
  if (request.cancelled) return false;
  if (live === undefined) return false;
  if (!serviceCurrent) return false;
  if (request.configKey !== currentConfigKey) return false;
  if (live.uri !== request.uri) return false;
  if (live.languageId !== 'dramark') return false;
  if (live.version !== request.version) return false;
  if (live.generation !== request.generation) return false;
  if (live.configKey !== request.configKey) return false;
  return true;
}

export function clampOffset(offset: number, sourceLength: number): number {
  if (!Number.isFinite(offset)) return 0;
  if (offset < 0) return 0;
  if (offset > sourceLength) return sourceLength;
  return offset;
}

export function clampSpan(span: Span, sourceLength: number): Span {
  const start = clampOffset(span.start, sourceLength);
  const end = Math.max(start, clampOffset(span.end, sourceLength));
  return { start, end };
}

export function clampSelectionToSpan(span: Span, selection: Span): Span {
  const spanStart = Math.min(span.start, span.end);
  const spanEnd = Math.max(span.start, span.end);
  const start = Math.max(spanStart, Math.min(selection.start, spanEnd));
  const end = Math.max(start, Math.min(selection.end, spanEnd));
  return { start, end };
}
