import type { HeadingInfo, SongInfo, Span } from '../contracts.js';
import type { Block, ParseResult } from 'remark-dramark/v1';
import { contentSpanForBlock } from './lines.js';

const atxOpening = /^( {0,3})(#{1,6})(?=[ \t]|$)/;
const closingHashes = /[ \t]+#+[ \t]*$/;

function locateHeading(
  lineText: string,
  block: Block,
  contentSpan: Span,
): Omit<HeadingInfo, 'blockIndex'> | undefined {
  const opening = atxOpening.exec(lineText);
  if (!opening) return undefined;
  const level = opening[2]!.length;
  const restStart = opening[0].length;
  const rest = lineText.slice(restStart);
  const closing = closingHashes.exec(rest);
  let contentEnd = restStart + (closing ? closing.index : rest.length);
  let titleStart = restStart;
  while (titleStart < contentEnd && (lineText[titleStart] === ' ' || lineText[titleStart] === '\t')) {
    titleStart += 1;
  }
  while (contentEnd > titleStart && (lineText[contentEnd - 1] === ' ' || lineText[contentEnd - 1] === '\t')) {
    contentEnd -= 1;
  }
  const titleSpan = { start: block.start + titleStart, end: block.start + contentEnd };
  return {
    level,
    title: lineText.slice(titleStart, contentEnd),
    span: { start: block.start, end: block.end },
    contentSpan: { start: contentSpan.start, end: contentSpan.end },
    titleSpan,
  };
}

function locateTitleSpan(
  source: string,
  lineStarts: readonly number[],
  block: Block,
  title: string,
): Span | undefined {
  if (title === '') return undefined;
  const contentSpan = contentSpanForBlock(source, lineStarts, block.start);
  const lineText = source.slice(block.start, contentSpan.end);
  const index = lineText.indexOf(title, 2);
  if (index < 0) return undefined;
  return { start: block.start + index, end: block.start + index + title.length };
}

export function buildHeadings(
  source: string,
  result: ParseResult,
  lineStarts: readonly number[],
): HeadingInfo[] {
  const headings: HeadingInfo[] = [];
  for (let blockIndex = 0; blockIndex < result.blocks.length; blockIndex += 1) {
    const block = result.blocks[blockIndex]!;
    if (block.type !== 'heading') continue;
    const contentSpan = contentSpanForBlock(source, lineStarts, block.start);
    const lineText = source.slice(block.start, contentSpan.end);
    const located = locateHeading(lineText, block, contentSpan);
    if (!located) continue;
    headings.push({ blockIndex, ...located });
  }
  return headings;
}

export function buildSongs(
  source: string,
  result: ParseResult,
  lineStarts: readonly number[],
): SongInfo[] {
  const songs: SongInfo[] = [];
  const openSongs = new Map<number, SongInfo>();
  for (const block of result.blocks) {
    if (block.type === 'song-start') {
      const id = block.song ?? block.start;
      const title = (block.value ?? '').trim();
      const startSpan = { start: block.start, end: block.end };
      const titleSpan = locateTitleSpan(source, lineStarts, block, title);
      const song: SongInfo = {
        id,
        ordinal: songs.length + 1,
        title,
        ...(titleSpan === undefined ? {} : { titleSpan }),
        span: { start: block.start, end: source.length },
        startSpan,
        unclosed: true,
      };
      songs.push(song);
      openSongs.set(id, song);
      continue;
    }
    if (block.type === 'song-end') {
      const id = block.song ?? block.start;
      const song = openSongs.get(id);
      if (!song || !song.unclosed) continue;
      song.endSpan = { start: block.start, end: block.end };
      song.span.end = block.start === block.end ? block.start : block.end;
      song.unclosed = false;
      openSongs.delete(id);
    }
  }
  return songs;
}
