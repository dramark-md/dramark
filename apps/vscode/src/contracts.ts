import type { LintIssue, ParseResult } from 'remark-dramark/v1';

export type DocumentKey = {
  readonly uri: string;
  readonly version: number;
};

export type Input = DocumentKey & {
  readonly source: string;
};

export type Span = {
  start: number;
  end: number;
};

export interface AnalyzedDocument {
  readonly result: ParseResult;
  readonly lint: readonly LintIssue[];
  readonly model: DocumentModel;
}

export interface Snapshot extends Readonly<Input> {
  readonly result: ParseResult;
  readonly lint: readonly LintIssue[];
  readonly model: DocumentModel;
}

export interface YamlScalarNode {
  kind: 'scalar';
  span: Span;
  value: string | number | boolean | null;
  raw: string;
}

export interface YamlEntry {
  key: string;
  keySpan: Span;
  span: Span;
  value: YamlNode;
}

export interface YamlMapNode {
  kind: 'map';
  span: Span;
  entries: readonly YamlEntry[];
}

export interface YamlSeqNode {
  kind: 'seq';
  span: Span;
  items: readonly YamlNode[];
}

export interface YamlUnknownNode {
  kind: 'unknown';
  span: Span;
}

export type YamlNode = YamlScalarNode | YamlMapNode | YamlSeqNode | YamlUnknownNode;

export interface MetaField {
  value: string;
  valueSpan: Span;
}

export interface MetaInfo {
  title?: MetaField;
  author?: MetaField;
  locale?: MetaField;
  version?: MetaField;
}

export interface FrontmatterModel {
  span: Span;
  contentSpan: Span;
  raw: string;
  root?: YamlNode;
  meta: MetaInfo;
  diagnostics: readonly ServiceDiagnostic[];
}

export interface SpeakerNameOccurrence {
  name: string;
  raw: string;
  span: Span;
  blockIndex: number;
  declarationSpan: Span;
  sequence: number;
}

export interface CharacterDeclarationInfo {
  blockIndex: number;
  span: Span;
  contentSpan: Span;
  speakers: readonly SpeakerNameOccurrence[];
  mood?: {
    value: string;
    span: Span;
  };
}

export interface SongInfo {
  id: number;
  ordinal: number;
  title: string;
  titleSpan?: Span;
  span: Span;
  startSpan: Span;
  endSpan?: Span;
  unclosed: boolean;
}

export interface HeadingInfo {
  blockIndex: number;
  level: number;
  title: string;
  span: Span;
  contentSpan: Span;
  titleSpan: Span;
}

export interface DocumentModel {
  readonly source: string;
  readonly lineStarts: readonly number[];
  readonly frontmatter?: FrontmatterModel;
  readonly declarations: readonly CharacterDeclarationInfo[];
  readonly speakers: readonly SpeakerNameOccurrence[];
  readonly signatureNames: readonly string[];
  readonly songs: readonly SongInfo[];
  readonly headings: readonly HeadingInfo[];
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info' | 'hint';
export type DiagnosticSource = 'dramark' | 'dramark-lint' | 'dramark-yaml' | 'dramark-cast';

export interface ServiceDiagnostic extends Span {
  source: DiagnosticSource;
  code: string;
  severity: DiagnosticSeverity;
  message: string;
}

export interface ServiceOptions {
  readonly lintEnabled: boolean;
  readonly enabledPlugins: readonly string[];
}

export type CompletionKind = 'character' | 'alias' | 'group' | 'body' | 'yaml-key';

export interface CompletionCandidate {
  name: string;
  insertText: string;
  kind: CompletionKind;
  detail?: string;
  source: DiagnosticSource | 'base';
}

export interface CompletionResult {
  span: Span;
  items: readonly CompletionCandidate[];
}

export interface HoverResult {
  span: Span;
  lines: readonly string[];
}

export type SemanticTokenType =
  | 'dramarkCharacter'
  | 'dramarkMood'
  | 'dramarkScene'
  | 'dramarkSong'
  | 'dramarkSpoken'
  | 'dramarkAction'
  | 'dramarkCue'
  | 'dramarkReference'
  | 'dramarkComment';

export interface SemanticToken extends Span {
  type: SemanticTokenType;
}

export type SymbolNodeKind = 'heading' | 'song';

export interface DocumentSymbolNode {
  name: string;
  kind: SymbolNodeKind;
  span: Span;
  selectionSpan: Span;
  children: readonly DocumentSymbolNode[];
}

export type FoldKind = 'comment' | 'region';

export interface FoldRange extends Span {
  kind?: FoldKind;
}

export interface SpeakerIdentity {
  kind: 'character' | 'group';
  canonicalName: string;
  aliases: readonly string[];
  actor?: string;
  members: readonly string[];
  definitionSpan: Span;
}

export interface FrontmatterKeySchema {
  path: readonly string[];
  keys: readonly string[];
}

export interface PluginAnalysis {
  readonly diagnostics: readonly ServiceDiagnostic[];
  readonly completions: readonly CompletionCandidate[];
  readonly identities: ReadonlyMap<string, readonly SpeakerIdentity[]>;
  readonly hoverLines: ReadonlyMap<string, readonly string[]>;
  readonly frontmatterKeys: readonly FrontmatterKeySchema[];
}

export interface EditorPlugin {
  readonly id: string;
  readonly source: DiagnosticSource;
  analyze(snapshot: Snapshot, locale?: string): PluginAnalysis;
}

export interface ServiceDependencies {
  readonly analyze?: (source: string) => AnalyzedDocument;
  readonly plugins?: readonly EditorPlugin[];
  readonly locale?: string;
}

export interface ServiceApi {
  openDocument(input: Input): void;
  updateDocument(input: Input): void;
  closeDocument(uri: string): void;
  isCurrent(key: DocumentKey | Input): boolean;
  getSessionToken(uri: string): number | undefined;
  updateOptions(options: Partial<ServiceOptions>): void;
  getOptions(): ServiceOptions;
  getSnapshot(input: Input): Snapshot | undefined;
  getDiagnostics(input: Input): readonly ServiceDiagnostic[] | undefined;
  getCompletions(input: Input, offset: number): CompletionResult | undefined;
  getHover(input: Input, offset: number): HoverResult | undefined;
  getSemanticTokens(input: Input): readonly SemanticToken[] | undefined;
  getDocumentSymbols(input: Input): readonly DocumentSymbolNode[] | undefined;
  getFoldingRanges(input: Input): readonly FoldRange[] | undefined;
}
