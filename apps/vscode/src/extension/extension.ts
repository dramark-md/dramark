import * as vscode from 'vscode';
import type {
  CompletionKind,
  DiagnosticSeverity,
  DiagnosticSource,
  DocumentSymbolNode,
  FoldRange,
  Input,
  ServiceApi,
  ServiceDiagnostic,
  ServiceOptions,
  Span,
} from '../contracts.js';
import { createDefaultService } from '../service/index.js';
import { registerPairing } from './pairing.js';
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

const DIAGNOSTIC_DEBOUNCE_MS = 500;

const SELECTOR: vscode.DocumentSelector = [{ language: 'dramark' }];

const DIAGNOSTIC_SEVERITY: Record<DiagnosticSeverity, vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
  hint: vscode.DiagnosticSeverity.Hint,
};

const COMPLETION_KIND: Record<CompletionKind, vscode.CompletionItemKind> = {
  character: vscode.CompletionItemKind.Variable,
  alias: vscode.CompletionItemKind.Constant,
  group: vscode.CompletionItemKind.Module,
  body: vscode.CompletionItemKind.Variable,
  'yaml-key': vscode.CompletionItemKind.Property,
};

const TOKEN_TYPE_INDEX: ReadonlyMap<string, number> = new Map(
  SEMANTIC_TOKEN_TYPES.map((type, index): [string, number] => [type, index]),
);

interface TrackedDocument {
  generation: number;
  version: number;
  configKey: string;
  timer: ReturnType<typeof setTimeout> | undefined;
  cancellation: vscode.CancellationTokenSource | undefined;
}

interface QueryContext {
  readonly input: Input;
  readonly state: TrackedDocument;
  readonly generation: number;
  readonly configKey: string;
}

interface MappedSemanticToken {
  readonly line: number;
  readonly character: number;
  readonly length: number;
  readonly typeIndex: number;
}

function readExtensionOptions(): ServiceOptions {
  const configuration = vscode.workspace.getConfiguration('dramark');
  return resolveExtensionOptions(
    configuration.get<boolean>('lint.enabled', true),
    configuration.get<boolean>('cast.enabled', true),
  );
}

function readInput(document: vscode.TextDocument): Input {
  return {
    uri: document.uri.toString(),
    version: document.version,
    source: document.getText(),
  };
}

function toRange(document: vscode.TextDocument, span: Span, sourceLength: number): vscode.Range {
  const clamped = clampSpan(span, sourceLength);
  return new vscode.Range(document.positionAt(clamped.start), document.positionAt(clamped.end));
}

function toVscodeDiagnostic(
  document: vscode.TextDocument,
  diagnostic: ServiceDiagnostic,
  sourceLength: number,
): vscode.Diagnostic {
  const result = new vscode.Diagnostic(
    toRange(document, diagnostic, sourceLength),
    diagnostic.message,
    DIAGNOSTIC_SEVERITY[diagnostic.severity],
  );
  result.source = diagnostic.source;
  result.code = diagnostic.code;
  return result;
}

function toDocumentSymbol(
  document: vscode.TextDocument,
  node: DocumentSymbolNode,
  sourceLength: number,
): vscode.DocumentSymbol {
  const span = clampSpan(node.span, sourceLength);
  const selection = clampSelectionToSpan(span, clampSpan(node.selectionSpan, sourceLength));
  const range = new vscode.Range(document.positionAt(span.start), document.positionAt(span.end));
  const selectionRange = new vscode.Range(
    document.positionAt(selection.start),
    document.positionAt(selection.end),
  );
  const kind = node.kind === 'heading' ? vscode.SymbolKind.String : vscode.SymbolKind.Event;
  const symbol = new vscode.DocumentSymbol(node.name, '', kind, range, selectionRange);
  for (const child of node.children) {
    symbol.children.push(toDocumentSymbol(document, child, sourceLength));
  }
  return symbol;
}

function clampLine(line: number, maxLine: number): number {
  if (line < 0) return 0;
  if (line > maxLine) return maxLine;
  return line;
}

function toFoldingRange(
  document: vscode.TextDocument,
  fold: FoldRange,
  sourceLength: number,
  maxLine: number,
): vscode.FoldingRange | undefined {
  const span = clampSpan(fold, sourceLength);
  if (span.end <= span.start) return undefined;
  const startLine = clampLine(document.positionAt(span.start).line, maxLine);
  const endLine = clampLine(document.positionAt(span.end - 1).line, maxLine);
  if (endLine <= startLine) return undefined;
  const kind =
    fold.kind === 'comment'
      ? vscode.FoldingRangeKind.Comment
      : fold.kind === 'region'
        ? vscode.FoldingRangeKind.Region
        : undefined;
  if (kind === undefined) return new vscode.FoldingRange(startLine, endLine);
  return new vscode.FoldingRange(startLine, endLine, kind);
}

class SemanticTokensProviderAdapter implements vscode.DocumentSemanticTokensProvider {
  constructor(
    private readonly controller: ExtensionController,
    private readonly legend: vscode.SemanticTokensLegend,
  ) {}

  provideDocumentSemanticTokens(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): vscode.SemanticTokens {
    const builder = new vscode.SemanticTokensBuilder(this.legend);
    const query = this.controller.beginQuery(document, token);
    if (query === undefined) return builder.build();
    const tokens = this.controller.service.getSemanticTokens(query.input);
    if (tokens === undefined || !this.controller.isQueryCurrent(query, document, token)) {
      return builder.build();
    }
    const sourceLength = query.input.source.length;
    const mapped: MappedSemanticToken[] = [];
    for (const item of tokens) {
      if (item.type === 'dramarkScene' || item.type === 'dramarkSong' ||
          item.type === 'dramarkSpoken' || item.type === 'dramarkReference') continue;
      const typeIndex = TOKEN_TYPE_INDEX.get(item.type);
      if (typeIndex === undefined) continue;
      const startOffset = clampOffset(item.start, sourceLength);
      const endOffset = Math.max(startOffset, clampOffset(item.end, sourceLength));
      let cursor = startOffset;
      while (cursor < endOffset) {
        const start = document.positionAt(cursor);
        const line = document.lineAt(start.line);
        const lineEndOffset = clampOffset(document.offsetAt(line.range.end), sourceLength);
        const chunkEnd = Math.min(endOffset, Math.max(cursor, lineEndOffset));
        if (chunkEnd > cursor) {
          const end = document.positionAt(chunkEnd);
          if (end.line === start.line && end.character > start.character) {
            mapped.push({
              line: start.line,
              character: start.character,
              length: end.character - start.character,
              typeIndex,
            });
          }
          cursor = chunkEnd;
        }
        if (cursor >= endOffset) break;
        const code = query.input.source.charCodeAt(cursor);
        if (code === 13 && query.input.source.charCodeAt(cursor + 1) === 10) {
          cursor += 2;
        } else if (code === 13 || code === 10) {
          cursor += 1;
        } else {
          const next = document.positionAt(Math.min(sourceLength, cursor + 1));
          const nextOffset = clampOffset(document.offsetAt(next), sourceLength);
          if (nextOffset <= cursor) break;
          cursor = nextOffset;
        }
      }
    }
    mapped.sort(
      (left, right) =>
        left.line - right.line ||
        left.character - right.character ||
        right.length - left.length,
    );
    let lastLine = -1;
    let lastEnd = 0;
    for (const item of mapped) {
      if (item.line === lastLine) {
        if (item.character < lastEnd) continue;
      } else {
        lastLine = item.line;
      }
      lastEnd = item.character + item.length;
      builder.push(item.line, item.character, item.length, item.typeIndex, 0);
    }
    return builder.build();
  }
}

class DocumentSymbolProviderAdapter implements vscode.DocumentSymbolProvider {
  constructor(private readonly controller: ExtensionController) {}

  provideDocumentSymbols(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): vscode.DocumentSymbol[] {
    const query = this.controller.beginQuery(document, token);
    if (query === undefined) return [];
    const nodes = this.controller.service.getDocumentSymbols(query.input);
    if (nodes === undefined || !this.controller.isQueryCurrent(query, document, token)) {
      return [];
    }
    const sourceLength = query.input.source.length;
    return nodes.map((node) => toDocumentSymbol(document, node, sourceLength));
  }
}

class FoldingRangeProviderAdapter implements vscode.FoldingRangeProvider {
  constructor(private readonly controller: ExtensionController) {}

  provideFoldingRanges(
    document: vscode.TextDocument,
    _context: vscode.FoldingContext,
    token: vscode.CancellationToken,
  ): vscode.FoldingRange[] {
    const query = this.controller.beginQuery(document, token);
    if (query === undefined) return [];
    const folds = this.controller.service.getFoldingRanges(query.input);
    if (folds === undefined || !this.controller.isQueryCurrent(query, document, token)) {
      return [];
    }
    const maxLine = document.lineCount - 1;
    const sourceLength = query.input.source.length;
    const result: vscode.FoldingRange[] = [];
    for (const fold of folds) {
      const converted = toFoldingRange(document, fold, sourceLength, maxLine);
      if (converted !== undefined) result.push(converted);
    }
    result.sort((left, right) => left.start - right.start || left.end - right.end);
    return result;
  }
}

class CompletionProviderAdapter implements vscode.CompletionItemProvider {
  constructor(private readonly controller: ExtensionController) {}

  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): vscode.CompletionItem[] {
    const offset = document.offsetAt(position);
    const query = this.controller.beginQuery(document, token);
    if (query === undefined) return [];
    const result = this.controller.service.getCompletions(query.input, offset);
    if (result === undefined || !this.controller.isQueryCurrent(query, document, token)) {
      return [];
    }
    const range = toRange(document, result.span, query.input.source.length);
    const items: vscode.CompletionItem[] = [];
    for (const candidate of result.items) {
      const item = new vscode.CompletionItem(candidate.name, COMPLETION_KIND[candidate.kind]);
      item.range = range;
      item.insertText = candidate.insertText;
      item.filterText = candidate.name;
      if (candidate.detail !== undefined) {
        item.detail = candidate.detail;
        const documentation = new vscode.MarkdownString();
        documentation.supportHtml = false;
        documentation.isTrusted = false;
        documentation.appendText(candidate.detail);
        item.documentation = documentation;
      }
      items.push(item);
    }
    return items;
  }
}

class ExtensionController implements vscode.Disposable {
  readonly service: ServiceApi;

  private readonly collections = new Map<DiagnosticSource, vscode.DiagnosticCollection>();
  private readonly tracked = new Map<string, TrackedDocument>();
  private readonly owned: vscode.Disposable[] = [];
  private optionsKey: string;
  private generationCounter = 0;
  private disposed = false;

  constructor() {
    const options = readExtensionOptions();
    this.optionsKey = optionsKey(options);
    this.service = createDefaultService(options, vscode.env.language);
    for (const source of DIAGNOSTIC_SOURCES) {
      const collection = vscode.languages.createDiagnosticCollection(`dramark-rc1-${source}`);
      this.collections.set(source, collection);
      this.addDisposable(collection);
    }
    const legend = new vscode.SemanticTokensLegend([...SEMANTIC_TOKEN_TYPES], []);
    this.addDisposable(
      vscode.languages.registerDocumentSemanticTokensProvider(
        SELECTOR,
        new SemanticTokensProviderAdapter(this, legend),
        legend,
      ),
    );
    this.addDisposable(
      vscode.languages.registerDocumentSymbolProvider(
        SELECTOR,
        new DocumentSymbolProviderAdapter(this),
      ),
    );
    this.addDisposable(
      vscode.languages.registerFoldingRangeProvider(
        SELECTOR,
        new FoldingRangeProviderAdapter(this),
      ),
    );
    this.addDisposable(
      vscode.languages.registerCompletionItemProvider(
        SELECTOR,
        new CompletionProviderAdapter(this),
        ...COMPLETION_TRIGGER_CHARACTERS,
      ),
    );
    this.addDisposable(
      vscode.workspace.onDidOpenTextDocument((document) => {
        this.runGuarded(() => this.handleOpen(document));
      }),
    );
    this.addDisposable(
      vscode.workspace.onDidChangeTextDocument((event) => {
        this.runGuarded(() => this.handleChange(event.document));
      }),
    );
    this.addDisposable(registerPairing(this.service));
    this.addDisposable(
      vscode.workspace.onDidCloseTextDocument((document) => {
        this.runGuarded(() => this.handleClose(document));
      }),
    );
    this.addDisposable(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('dramark')) {
          this.runGuarded(() => this.handleConfigurationChange());
        }
      }),
    );
  }

  get disposables(): readonly vscode.Disposable[] {
    return this.owned;
  }

  start(): void {
    for (const document of vscode.workspace.textDocuments) {
      if (document.languageId === 'dramark') {
        this.runGuarded(() => this.handleOpen(document));
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const [uri, state] of [...this.tracked]) {
      state.generation = this.nextGeneration();
      this.cancelPending(state);
      this.tracked.delete(uri);
      this.service.closeDocument(uri);
    }
    for (const disposable of this.owned) {
      disposable.dispose();
    }
  }

  beginQuery(document: vscode.TextDocument, token: vscode.CancellationToken): QueryContext | undefined {
    if (
      this.disposed ||
      token.isCancellationRequested ||
      document.isClosed ||
      document.languageId !== 'dramark'
    ) {
      return undefined;
    }
    const uri = document.uri.toString();
    const state = this.tracked.get(uri);
    if (state === undefined || state.version !== document.version) return undefined;
    if (state.configKey !== this.optionsKey) return undefined;
    const input = readInput(document);
    const query: QueryContext = {
      input,
      state,
      generation: state.generation,
      configKey: state.configKey,
    };
    if (!this.service.isCurrent({ uri: input.uri, version: input.version })) return undefined;
    return this.isQueryCurrent(query, document, token) ? query : undefined;
  }

  isQueryCurrent(
    query: QueryContext,
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): boolean {
    if (this.disposed || document.isClosed || document.languageId !== 'dramark') return false;
    const state = this.tracked.get(query.input.uri);
    if (state === undefined || state !== query.state) return false;
    const live: LiveGuard = {
      uri: query.input.uri,
      version: document.version,
      generation: state.generation,
      configKey: state.configKey,
      languageId: document.languageId,
    };
    const request: RequestGuard = {
      uri: query.input.uri,
      version: query.input.version,
      generation: query.generation,
      configKey: query.configKey,
      cancelled: token.isCancellationRequested,
    };
    const serviceCurrent = this.service.isCurrent({
      uri: query.input.uri,
      version: query.input.version,
    });
    return isRequestCurrent(request, live, this.optionsKey, serviceCurrent);
  }

  private addDisposable(disposable: vscode.Disposable): void {
    let done = false;
    this.owned.push({
      dispose: () => {
        if (done) return;
        done = true;
        disposable.dispose();
      },
    });
  }

  private runGuarded(action: () => void): void {
    try {
      action();
    } catch (error) {
      console.error('DraMark RC1:', error);
    }
  }

  private nextGeneration(): number {
    this.generationCounter += 1;
    return this.generationCounter;
  }

  private findOpenDocument(uri: string): vscode.TextDocument | undefined {
    for (const document of vscode.workspace.textDocuments) {
      if (!document.isClosed && document.uri.toString() === uri) return document;
    }
    return undefined;
  }

  private cancelPending(state: TrackedDocument): void {
    if (state.timer !== undefined) {
      clearTimeout(state.timer);
      state.timer = undefined;
    }
    const cancellation = state.cancellation;
    if (cancellation !== undefined) {
      state.cancellation = undefined;
      cancellation.cancel();
      cancellation.dispose();
    }
  }

  private scheduleDiagnostics(state: TrackedDocument, input: Input): void {
    this.cancelPending(state);
    const generation = this.nextGeneration();
    const configKey = this.optionsKey;
    state.generation = generation;
    state.version = input.version;
    state.configKey = configKey;
    const cancellation = new vscode.CancellationTokenSource();
    state.cancellation = cancellation;
    state.timer = setTimeout(() => {
      state.timer = undefined;
      this.runGuarded(() => {
        this.publishDiagnosticsForRequest(state, input, generation, configKey, cancellation);
      });
    }, DIAGNOSTIC_DEBOUNCE_MS);
  }

  private publishDiagnosticsForRequest(
    state: TrackedDocument,
    input: Input,
    generation: number,
    configKey: string,
    cancellation: vscode.CancellationTokenSource,
  ): void {
    try {
      const document = this.liveDocumentForRequest(state, input, generation, configKey, cancellation);
      if (document === undefined) return;
      const diagnostics = this.service.getDiagnostics(input);
      if (diagnostics === undefined) return;
      const currentDocument = this.liveDocumentForRequest(
        state,
        input,
        generation,
        configKey,
        cancellation,
      );
      if (currentDocument === undefined) return;
      this.publishDiagnostics(currentDocument, input, diagnostics);
    } finally {
      if (state.cancellation === cancellation) {
        state.cancellation = undefined;
        cancellation.dispose();
      }
    }
  }

  private liveDocumentForRequest(
    state: TrackedDocument,
    input: Input,
    generation: number,
    configKey: string,
    cancellation: vscode.CancellationTokenSource,
  ): vscode.TextDocument | undefined {
    if (this.disposed) return undefined;
    if (this.tracked.get(input.uri) !== state) return undefined;
    const document = this.findOpenDocument(input.uri);
    if (document === undefined) return undefined;
    const request: RequestGuard = {
      uri: input.uri,
      version: input.version,
      generation,
      configKey,
      cancelled: cancellation.token.isCancellationRequested,
    };
    const live: LiveGuard = {
      uri: input.uri,
      version: document.version,
      generation: state.generation,
      configKey: state.configKey,
      languageId: document.languageId,
    };
    const serviceCurrent = this.service.isCurrent({
      uri: input.uri,
      version: input.version,
    });
    if (!isRequestCurrent(request, live, this.optionsKey, serviceCurrent)) return undefined;
    return document;
  }

  private publishDiagnostics(
    document: vscode.TextDocument,
    input: Input,
    diagnostics: readonly ServiceDiagnostic[],
  ): void {
    const grouped = new Map<DiagnosticSource, ServiceDiagnostic[]>();
    for (const source of DIAGNOSTIC_SOURCES) {
      grouped.set(source, []);
    }
    for (const diagnostic of diagnostics) {
      const group = grouped.get(diagnostic.source);
      if (group !== undefined) group.push(diagnostic);
    }
    const uri = document.uri;
    const sourceLength = input.source.length;
    for (const source of DIAGNOSTIC_SOURCES) {
      const collection = this.collections.get(source);
      if (collection === undefined) continue;
      const entries = grouped.get(source) ?? [];
      if (entries.length === 0) {
        collection.delete(uri);
      } else {
        collection.set(
          uri,
          entries.map((entry) => toVscodeDiagnostic(document, entry, sourceLength)),
        );
      }
    }
  }

  private clearDiagnostics(uri: string): void {
    const resource = vscode.Uri.parse(uri);
    for (const collection of this.collections.values()) {
      collection.delete(resource);
    }
  }

  private openTrackedDocument(document: vscode.TextDocument): void {
    const input = readInput(document);
    const uri = input.uri;
    const existing = this.tracked.get(uri);
    if (existing !== undefined) {
      if (existing.version === input.version && existing.configKey === this.optionsKey) return;
      this.closeDocumentByUri(uri);
    }
    this.clearDiagnostics(uri);
    this.service.openDocument(input);
    const state: TrackedDocument = {
      generation: 0,
      version: input.version,
      configKey: this.optionsKey,
      timer: undefined,
      cancellation: undefined,
    };
    this.tracked.set(uri, state);
    this.scheduleDiagnostics(state, input);
  }

  private handleOpen(document: vscode.TextDocument): void {
    const uri = document.uri.toString();
    if (document.languageId !== 'dramark') {
      if (this.tracked.has(uri)) this.closeDocumentByUri(uri);
      return;
    }
    const existing = this.tracked.get(uri);
    if (existing !== undefined) {
      if (existing.version === document.version && existing.configKey === this.optionsKey) return;
      this.closeDocumentByUri(uri);
    }
    this.openTrackedDocument(document);
  }

  private handleChange(document: vscode.TextDocument): void {
    const uri = document.uri.toString();
    if (document.languageId !== 'dramark') {
      if (this.tracked.has(uri)) this.closeDocumentByUri(uri);
      return;
    }
    const existing = this.tracked.get(uri);
    if (existing === undefined) {
      this.openTrackedDocument(document);
      return;
    }
    const input = readInput(document);
    this.service.updateDocument(input);
    existing.version = input.version;
    this.scheduleDiagnostics(existing, input);
  }

  private handleClose(document: vscode.TextDocument): void {
    const uri = document.uri.toString();
    if (this.tracked.has(uri)) {
      this.closeDocumentByUri(uri);
    }
  }

  private closeDocumentByUri(uri: string): void {
    const state = this.tracked.get(uri);
    if (state !== undefined) {
      state.generation = this.nextGeneration();
      this.cancelPending(state);
      this.tracked.delete(uri);
    }
    this.clearDiagnostics(uri);
    this.service.closeDocument(uri);
  }

  private handleConfigurationChange(): void {
    if (this.disposed) return;
    const nextOptions = readExtensionOptions();
    const nextKey = optionsKey(nextOptions);
    if (nextKey === this.optionsKey) return;
    this.optionsKey = nextKey;
    this.service.updateOptions(nextOptions);
    for (const [uri, state] of [...this.tracked]) {
      if (this.tracked.get(uri) !== state) continue;
      const document = this.findOpenDocument(uri);
      if (document === undefined || document.languageId !== 'dramark') {
        this.closeDocumentByUri(uri);
        continue;
      }
      this.scheduleDiagnostics(state, readInput(document));
    }
  }
}

let activeDispose: (() => void) | undefined;

export function activate(context: vscode.ExtensionContext): void {
  if (activeDispose !== undefined) {
    activeDispose();
  }
  const controller = new ExtensionController();
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    controller.dispose();
    if (activeDispose === dispose) {
      activeDispose = undefined;
    }
  };
  activeDispose = dispose;
  for (const disposable of controller.disposables) {
    context.subscriptions.push(disposable);
  }
  context.subscriptions.push({ dispose });
  controller.start();
}

export function deactivate(): void {
  const dispose = activeDispose;
  activeDispose = undefined;
  if (dispose !== undefined) {
    dispose();
  }
}
