import type {
  AnalyzedDocument,
  DocumentKey,
  DocumentSymbolNode,
  EditorPlugin,
  FoldRange,
  HoverResult,
  Input,
  ServiceApi,
  ServiceDependencies,
  ServiceDiagnostic,
  ServiceOptions,
  Snapshot,
  CompletionResult,
  SemanticToken,
} from '../contracts.js';
import { resolveLocale, type SupportedLocale } from '../i18n.js';
import { analyzeSource } from '../libdramark/index.js';
import { computeCompletions } from './completions.js';
import { buildDiagnostics, type PluginContribution } from './diagnostics.js';
import { computeFoldingRanges } from './folding.js';
import { computeHover } from './hover.js';
import { computeDocumentSymbols } from './symbols.js';
import { computeSemanticTokens } from './tokens.js';

interface Session {
  readonly uri: string;
  readonly token: number;
  version: number;
  source: string;
  snapshot: Snapshot | undefined;
  readonly pluginCache: Map<string, readonly PluginContribution[]>;
}

export class DraMarkService implements ServiceApi {
  private readonly sessions = new Map<string, Session>();
  private readonly analyze: (source: string) => AnalyzedDocument;
  private readonly pluginsById: ReadonlyMap<string, EditorPlugin>;
  private readonly locale: SupportedLocale;
  private options: ServiceOptions;
  private nextToken = 1;

  constructor(options: Partial<ServiceOptions> = {}, dependencies: ServiceDependencies = {}) {
    this.locale = resolveLocale(dependencies.locale);
    this.options = {
      lintEnabled: options.lintEnabled ?? true,
      enabledPlugins: options.enabledPlugins !== undefined ? [...options.enabledPlugins] : [],
    };
    this.analyze = dependencies.analyze ?? ((source) => analyzeSource(source, this.locale));
    const plugins = dependencies.plugins ?? [];
    const pluginsById = new Map<string, EditorPlugin>();
    for (const plugin of plugins) {
      if (!pluginsById.has(plugin.id)) pluginsById.set(plugin.id, plugin);
    }
    this.pluginsById = pluginsById;
  }

  openDocument(input: Input): void {
    const token = this.nextToken;
    this.nextToken += 1;
    this.sessions.set(input.uri, {
      uri: input.uri,
      token,
      version: input.version,
      source: input.source,
      snapshot: undefined,
      pluginCache: new Map(),
    });
  }

  updateDocument(input: Input): void {
    const session = this.sessions.get(input.uri);
    if (!session) {
      this.openDocument(input);
      return;
    }
    if (session.version !== input.version || session.source !== input.source) {
      session.version = input.version;
      session.source = input.source;
      session.snapshot = undefined;
      session.pluginCache.clear();
    }
  }

  closeDocument(uri: string): void {
    this.sessions.delete(uri);
  }

  isCurrent(key: DocumentKey | Input): boolean {
    const session = this.sessions.get(key.uri);
    return session !== undefined && session.version === key.version &&
      (!('source' in key) || session.source === key.source);
  }

  getSessionToken(uri: string): number | undefined {
    return this.sessions.get(uri)?.token;
  }

  updateOptions(options: Partial<ServiceOptions>): void {
    this.options = {
      lintEnabled: options.lintEnabled ?? this.options.lintEnabled,
      enabledPlugins: options.enabledPlugins !== undefined
        ? [...options.enabledPlugins]
        : [...this.options.enabledPlugins],
    };
  }

  getOptions(): ServiceOptions {
    return {
      lintEnabled: this.options.lintEnabled,
      enabledPlugins: [...this.options.enabledPlugins],
    };
  }

  private getCurrent(input: Input): { session: Session; snapshot: Snapshot } | undefined {
    const session = this.sessions.get(input.uri);
    if (!session || session.version !== input.version) return undefined;
    let snapshot = session.snapshot;
    if (!snapshot) {
      const source = session.source;
      const version = session.version;
      const analyzed = this.analyze(source);
      if (this.sessions.get(input.uri) !== session || session.version !== version || session.source !== source) {
        return undefined;
      }
      snapshot = Object.freeze({
        uri: session.uri,
        version,
        source,
        result: analyzed.result,
        lint: analyzed.lint,
        model: analyzed.model,
      });
      session.snapshot = snapshot;
      session.pluginCache.clear();
    }
    return { session, snapshot };
  }

  private enabledContributions(session: Session, snapshot: Snapshot): readonly PluginContribution[] {
    const enabledIds = this.options.enabledPlugins;
    const cacheKey = JSON.stringify(enabledIds);
    const cached = session.pluginCache.get(cacheKey);
    if (cached) return cached;
    const contributions: PluginContribution[] = [];
    const seen = new Set<string>();
    for (const id of enabledIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const plugin = this.pluginsById.get(id);
      if (!plugin) continue;
      const analysis = plugin.analyze(snapshot, this.locale);
      contributions.push({ plugin, analysis });
    }
    session.pluginCache.set(cacheKey, contributions);
    return contributions;
  }

  getSnapshot(input: Input): Snapshot | undefined {
    return this.getCurrent(input)?.snapshot;
  }

  getDiagnostics(input: Input): readonly ServiceDiagnostic[] | undefined {
    const current = this.getCurrent(input);
    if (!current) return undefined;
    const contributions = this.enabledContributions(current.session, current.snapshot);
    return buildDiagnostics(current.snapshot, this.options, contributions, this.locale);
  }

  getCompletions(input: Input, offset: number): CompletionResult | undefined {
    const current = this.getCurrent(input);
    if (!current) return undefined;
    const contributions = this.enabledContributions(current.session, current.snapshot);
    return computeCompletions(current.snapshot, contributions, offset);
  }

  getHover(input: Input, offset: number): HoverResult | undefined {
    const current = this.getCurrent(input);
    if (!current) return undefined;
    const contributions = this.enabledContributions(current.session, current.snapshot);
    return computeHover(current.snapshot, contributions, offset, this.locale);
  }

  getSemanticTokens(input: Input): readonly SemanticToken[] | undefined {
    const current = this.getCurrent(input);
    if (!current) return undefined;
    return computeSemanticTokens(current.snapshot);
  }

  getDocumentSymbols(input: Input): readonly DocumentSymbolNode[] | undefined {
    const current = this.getCurrent(input);
    if (!current) return undefined;
    return computeDocumentSymbols(current.snapshot, this.locale);
  }

  getFoldingRanges(input: Input): readonly FoldRange[] | undefined {
    const current = this.getCurrent(input);
    if (!current) return undefined;
    return computeFoldingRanges(current.snapshot);
  }
}
