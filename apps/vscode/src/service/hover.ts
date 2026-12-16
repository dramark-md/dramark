import type { Block, Inline } from 'remark-dramark/v1';
import type { HoverResult, Snapshot, SongInfo } from '../contracts.js';
import { lineInfoAtOffset } from '../libdramark/index.js';
import type { PluginContribution } from './diagnostics.js';

interface SelectedBlock {
  readonly block: Block;
  readonly index: number;
  readonly wholeLine: number;
  readonly length: number;
}

function findSong(snapshot: Snapshot, songId: number | undefined): SongInfo | undefined {
  if (songId === undefined) return undefined;
  return snapshot.model.songs.find((song) => song.id === songId);
}

function songTitle(song: SongInfo): string {
  return song.title.length > 0 ? song.title : '未命名歌曲';
}

function resolveInlineMode(children: readonly Inline[] | undefined, offset: number): 'song' | 'spoken' | undefined {
  let nearest: 'song' | 'spoken' | undefined;
  const visit = (nodes: readonly Inline[] | undefined, inherited: 'song' | 'spoken' | undefined): void => {
    if (!nodes) return;
    for (const node of nodes) {
      if (!(node.start <= offset && offset < node.end)) continue;
      let current = inherited;
      if (node.type === 'song' || node.type === 'spoken') {
        current = node.type;
        nearest = current;
      }
      if (node.children) visit(node.children, current);
    }
  };
  visit(children, undefined);
  return nearest;
}

function selectBlock(snapshot: Snapshot, lineContentEnd: number, lineBlockStart: number, offset: number): SelectedBlock | undefined {
  const candidates: SelectedBlock[] = [];
  for (let index = 0; index < snapshot.result.blocks.length; index += 1) {
    const block = snapshot.result.blocks[index]!;
    if (block.start === block.end) continue;
    if (block.start > lineContentEnd || block.end <= lineBlockStart) continue;
    if (block.start > lineBlockStart) {
      const containsOffset = offset >= block.start && (offset < block.end || (offset === block.end && offset === lineContentEnd));
      if (!containsOffset) continue;
    }
    candidates.push({
      block,
      index,
      wholeLine: block.start <= lineBlockStart ? 0 : 1,
      length: block.end - block.start,
    });
  }
  candidates.sort((left, right) => (
    left.wholeLine - right.wholeLine ||
    right.length - left.length ||
    left.block.start - right.block.start ||
    left.index - right.index
  ));
  return candidates[0];
}

export function computeHover(
  snapshot: Snapshot,
  contributions: readonly PluginContribution[],
  offset: number,
): HoverResult | undefined {
  if (!Number.isFinite(offset) || offset < 0 || offset > snapshot.source.length) return undefined;
  const source = snapshot.source;
  const frontmatter = snapshot.model.frontmatter;
  if (frontmatter && offset >= frontmatter.span.start && offset < frontmatter.span.end) return undefined;

  const line = lineInfoAtOffset(source, snapshot.model.lineStarts, offset);
  if (frontmatter && line.start >= frontmatter.span.start && line.start < frontmatter.span.end) return undefined;
  if (line.contentEnd <= line.start) return undefined;
  if (offset < line.start || offset > line.contentEnd) return undefined;
  const rawLine = source.slice(line.start, line.contentEnd);
  if (rawLine.trim().length === 0) return undefined;

  const lineBlockStart = line.start === 0 && source.charCodeAt(0) === 0xfeff ? 1 : line.start;
  const selected = selectBlock(snapshot, line.contentEnd, lineBlockStart, offset);
  if (!selected) return undefined;
  const { block, index: blockIndex } = selected;

  const lines: string[] = [];
  const emitted = new Set<string>();
  const add = (value: string): void => {
    if (emitted.has(value)) return;
    emitted.add(value);
    lines.push(value);
  };
  const appendPluginLines = (speakers: readonly string[]): void => {
    for (const speaker of speakers) {
      for (const contribution of contributions) {
        const pluginLines = contribution.analysis.hoverLines.get(speaker);
        if (!pluginLines) continue;
        for (const pluginLine of pluginLines) add(pluginLine);
      }
    }
  };
  const appendSongLine = (): void => {
    const song = findSong(snapshot, block.song);
    if (song) add(`歌曲：${songTitle(song)}`);
  };

  if (block.type === 'character') {
    const declaration = snapshot.model.declarations.find((item) => item.blockIndex === blockIndex);
    const speakers = block.speakers.length > 0
      ? block.speakers
      : declaration?.speakers.map((speaker) => speaker.name) ?? [];
    add(`角色声明：${speakers.join('、')}`);
    const mood = declaration?.mood?.value ?? block.mood;
    if (mood !== undefined) add(`情绪：${mood}`);
    appendSongLine();
    appendPluginLines(speakers);
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (
    block.speakers.length > 0 &&
    (block.type === 'dialogue' || block.type === 'primary' || block.type === 'list' || block.type === 'blockquote')
  ) {
    add(`发声者：${block.speakers.join('、')}`);
    const mode = resolveInlineMode(block.children, offset) ?? (block.mode === 'song' ? 'song' : 'spoken');
    add(mode === 'song' ? '方式：演唱' : '方式：念白');
    appendSongLine();
    appendPluginLines(block.speakers);
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (block.type === 'reference') {
    add(`发声者：${block.speakers.join('、')}`);
    const referenceText = block.value ?? source.slice(line.start, line.contentEnd);
    add(`文本：${referenceText}`);
    appendSongLine();
    appendPluginLines(block.speakers);
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (block.type === 'scene') {
    add('场景');
    appendSongLine();
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (block.type === 'heading') {
    const heading = snapshot.model.headings.find((item) => item.blockIndex === blockIndex);
    add(`标题：${heading?.title ?? ''}`);
    appendSongLine();
    if (block.speakers.length > 0) appendPluginLines(block.speakers);
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (block.type === 'song-start' || block.type === 'song-end') {
    const song = findSong(snapshot, block.song);
    if (song) add(`歌曲：${songTitle(song)}`);
    else if (block.type === 'song-start') {
      const title = (block.value ?? '').trim();
      add(`歌曲：${title.length > 0 ? title : '未命名歌曲'}`);
    } else {
      add('歌曲：未命名歌曲');
    }
    if (block.speakers.length > 0) appendPluginLines(block.speakers);
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (block.type === 'cue' || block.type === 'comment') {
    add(block.type === 'cue' ? '技术提示' : '注释');
    appendSongLine();
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  if (block.type === 'list' || block.type === 'blockquote') {
    add('场景');
    appendSongLine();
    if (block.speakers.length > 0) appendPluginLines(block.speakers);
    return { span: { start: line.start, end: line.contentEnd }, lines };
  }

  add(`文本：${rawLine}`);
  appendSongLine();
  if (block.speakers.length > 0) appendPluginLines(block.speakers);
  return { span: { start: line.start, end: line.contentEnd }, lines };
}
