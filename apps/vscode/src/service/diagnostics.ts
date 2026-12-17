import { formatDiagnosticMessage } from 'remark-dramark/v1';
import type {
  EditorPlugin,
  PluginAnalysis,
  ServiceDiagnostic,
  ServiceOptions,
  Snapshot,
} from '../contracts.js';

export interface PluginContribution {
  readonly plugin: EditorPlugin;
  readonly analysis: PluginAnalysis;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function diagnosticKey(diagnostic: ServiceDiagnostic): string {
  return [
    diagnostic.start,
    diagnostic.end,
    diagnostic.source,
    diagnostic.code,
    diagnostic.severity,
    diagnostic.message,
  ].join('\u0000');
}

export function buildDiagnostics(
  snapshot: Snapshot,
  options: ServiceOptions,
  contributions: readonly PluginContribution[],
  locale = 'en',
): readonly ServiceDiagnostic[] {
  const collected: ServiceDiagnostic[] = [];

  for (const diagnostic of snapshot.result.diagnostics) {
    collected.push({
      start: diagnostic.start,
      end: diagnostic.end,
      source: 'dramark',
      code: diagnostic.code,
      severity: diagnostic.severity,
      message: formatDiagnosticMessage(diagnostic, locale),
    });
  }

  if (options.lintEnabled) {
    for (const issue of snapshot.lint) {
      collected.push({
        start: issue.start,
        end: issue.end,
        source: 'dramark-lint',
        code: issue.code,
        severity: issue.severity,
        message: formatDiagnosticMessage(issue, locale),
      });
    }
  }

  const frontmatter = snapshot.model.frontmatter;
  if (frontmatter) {
    for (const diagnostic of frontmatter.diagnostics) {
      collected.push({
        start: diagnostic.start,
        end: diagnostic.end,
        source: diagnostic.source,
        code: diagnostic.code,
        severity: diagnostic.severity,
        message: diagnostic.message,
      });
    }
  }

  for (const contribution of contributions) {
    for (const diagnostic of contribution.analysis.diagnostics) {
      collected.push({
        start: diagnostic.start,
        end: diagnostic.end,
        source: diagnostic.source,
        code: diagnostic.code,
        severity: diagnostic.severity,
        message: diagnostic.message,
      });
    }
  }

  const unique = new Map<string, ServiceDiagnostic>();
  for (const diagnostic of collected) {
    const key = diagnosticKey(diagnostic);
    if (!unique.has(key)) unique.set(key, diagnostic);
  }

  return [...unique.values()].sort((left, right) => (
    left.start - right.start ||
    left.end - right.end ||
    compareText(left.source, right.source) ||
    compareText(left.code, right.code)
  ));
}
