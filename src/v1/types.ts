import type { Root } from 'mdast';

export interface Span {
  start: number;
  end: number;
}

export interface Diagnostic extends Span {
  code: 'UNCLOSED_SONG_CONTAINER' | 'NESTED_SONG_CONTAINER' | 'UNCLOSED_TECH_CUE' | 'UNCLOSED_COMMENT_BLOCK' | 'INVALID_CHARACTER_DECLARATION';
  severity: 'warning';
  context?: 'cue';
  message: string;
}

export interface Inline extends Span {
  type: 'text' | 'song' | 'spoken' | 'action' | 'cue' | 'comment' | 'code' | 'html' | 'link' | 'image' | 'emphasis' | 'strong' | 'break';
  value?: string;
  children?: Inline[];
  url?: string;
  title?: string;
}

export interface Block extends Span {
  type: 'frontmatter' | 'character' | 'character-end' | 'song-start' | 'song-end' | 'spoken-start' | 'spoken-end' | 'translation-end' | 'reference' | 'primary' | 'dialogue' | 'scene' | 'cue' | 'comment' | 'heading' | 'thematic-break' | 'code' | 'html' | 'list' | 'blockquote' | 'blank';
  speakers: string[];
  mode: 'song' | 'spoken';
  song?: number;
  pair?: number;
  paragraph?: number;
  mood?: string;
  value?: string;
  children?: Inline[];
  markdown?: Root;
}

export interface ParseResult {
  source: string;
  blocks: Block[];
  diagnostics: Diagnostic[];
}
