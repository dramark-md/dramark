import type {
  AnalyzedDocument,
  DocumentModel,
  FrontmatterModel,
  HeadingInfo,
  SongInfo,
  SpeakerNameOccurrence,
  CharacterDeclarationInfo,
} from '../contracts.js';
import { lintDraMark, parseDraMark, type ParseResult } from 'remark-dramark/v1';
import { buildDeclarations } from './declarations.js';
import { computeLineStarts } from './lines.js';
import { buildHeadings, buildSongs } from './structure.js';
import { buildFrontmatterModel } from './yaml.js';

function deepFreeze<T extends object>(value: T): T {
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) deepFreeze(child);
  }
  return value;
}

export function buildDocumentModel(source: string, result: ParseResult, locale = 'en'): DocumentModel {
  const lineStarts = computeLineStarts(source);
  const frontmatter: FrontmatterModel | undefined = buildFrontmatterModel(source, result, lineStarts, locale);
  const declarationIndex: {
    declarations: CharacterDeclarationInfo[];
    speakers: SpeakerNameOccurrence[];
    signatureNames: string[];
  } = buildDeclarations(source, result, lineStarts);
  const headings: HeadingInfo[] = buildHeadings(source, result, lineStarts);
  const songs: SongInfo[] = buildSongs(source, result, lineStarts);
  const model: DocumentModel = {
    source,
    lineStarts,
    ...(frontmatter === undefined ? {} : { frontmatter }),
    declarations: declarationIndex.declarations,
    speakers: declarationIndex.speakers,
    signatureNames: declarationIndex.signatureNames,
    songs,
    headings,
  };
  return deepFreeze(model);
}

export function analyzeSource(source: string, locale = 'en'): AnalyzedDocument {
  const result = parseDraMark(source);
  const lint = lintDraMark(result);
  const model = buildDocumentModel(source, result, locale);
  const analyzed: AnalyzedDocument = { result, lint, model };
  return deepFreeze(analyzed);
}
