import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDraMark } from '../v1/index.js';
import { parseInline, parseCue } from '../v1/inline.js';
import type { Block, Inline } from '../v1/types.js';

interface Vector {
  id: string;
  input: string;
  expected: string;
}

interface SemanticExpectation {
  speakers: string[][];
  blocks: string[];
  inline: string[];
  diagnostics: string[];
}

const semantics: Record<string, SemanticExpectation> = {
  'scene-action': { speakers: [['演员']], blocks: ['scene', 'character', 'dialogue'], inline: ['action'], diagnostics: [] },
  'speaker-paragraphs': { speakers: [['甲'], ['乙']], blocks: ['dialogue', 'blank'], inline: [], diagnostics: [] },
  'joint-speakers': { speakers: [['Peter Pan', '小塔']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'literal-name': { speakers: [['John "Johnny" Smith'], ['少女【未来】']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'pasted-name': { speakers: [['甲 你好吗？']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'root-only': { speakers: [['甲']], blocks: ['blockquote', 'list'], inline: [], diagnostics: [] },
  'inline-code': { speakers: [['甲']], blocks: ['dialogue'], inline: ['code'], diagnostics: [] },
  'fenced-code': { speakers: [['甲']], blocks: ['code'], inline: [], diagnostics: [] },
  'budget': { speakers: [['制作人']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'escaped-directives': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'plus-collisions': { speakers: [['老师']], blocks: ['list', 'dialogue'], inline: ['spoken'], diagnostics: [] },
  'inline-modes': { speakers: [['甲'], ['乙']], blocks: ['song-start', 'song-end'], inline: ['song', 'spoken'], diagnostics: [] },
  'song-scope': { speakers: [['甲'], ['乙'], ['甲']], blocks: ['song-start', 'song-end', 'scene'], inline: [], diagnostics: [] },
  'spoken-toggle': { speakers: [['甲'], ['乙'], ['丙']], blocks: ['reference', 'primary', 'spoken-start', 'spoken-end'], inline: ['song'], diagnostics: [] },
  'song-rule': { speakers: [['甲'], ['乙']], blocks: ['reference', 'primary', 'thematic-break', 'scene'], inline: [], diagnostics: [] },
  'heading-exit': { speakers: [['甲'], ['乙']], blocks: ['heading', 'reference', 'primary', 'song-end'], inline: [], diagnostics: [] },
  'song-exit-spoken': { speakers: [['甲'], ['乙']], blocks: ['song-start', 'song-end', 'spoken-start', 'spoken-end', 'scene'], inline: [], diagnostics: [] },
  'native-translation': { speakers: [['甲']], blocks: ['reference', 'primary', 'translation-end'], inline: [], diagnostics: [] },
  'frontmatter-isolation': { speakers: [['丽娘']], blocks: ['frontmatter', 'reference', 'primary'], inline: [], diagnostics: [] },
  'hanging-source': { speakers: [['甲']], blocks: ['reference', 'primary'], inline: [], diagnostics: [] },
  'indented-mistake': { speakers: [['甲'], ['乙']], blocks: ['reference', 'translation-end', 'dialogue'], inline: [], diagnostics: [] },
  'pending-units': { speakers: [['甲']], blocks: ['reference', 'primary'], inline: [], diagnostics: [] },
  'paragraph-exit': { speakers: [['甲']], blocks: ['reference', 'primary', 'dialogue'], inline: [], diagnostics: [] },
  'equal-literal': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'comment-percent': { speakers: [['甲']], blocks: ['dialogue'], inline: ['comment'], diagnostics: [] },
  'comment-mask': { speakers: [['甲']], blocks: ['reference', 'primary', 'comment'], inline: [], diagnostics: [] },
  'cue-anchor': { speakers: [['甲']], blocks: ['reference', 'primary', 'cue', 'comment'], inline: ['strong'], diagnostics: [] },
  'cue-stripped': { speakers: [['甲']], blocks: ['song-start', 'song-end', 'reference', 'primary'], inline: [], diagnostics: [] },
  'cue-blank-line': { speakers: [['甲']], blocks: ['song-start', 'song-end', 'reference', 'primary'], inline: [], diagnostics: [] },
  'cue-no-crossing': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'cue-local-close': { speakers: [['甲']], blocks: ['cue', 'dialogue'], inline: [], diagnostics: [] },
  'extension-fallback': { speakers: [['甲']], blocks: ['reference', 'primary'], inline: ['action', 'cue'], diagnostics: [] },
  'legacy-markers': { speakers: [['甲']], blocks: ['song-start', 'song-end', 'dialogue'], inline: ['song'], diagnostics: [] },
  'open-fences': { speakers: [['甲'], ['乙'], ['丙']], blocks: ['dialogue'], inline: [], diagnostics: ['UNCLOSED_TECH_CUE', 'UNCLOSED_COMMENT_BLOCK'] },
  'budget-spacing': { speakers: [['制作人']], blocks: ['dialogue'], inline: ['song'], diagnostics: [] },
  'name-suffix': { speakers: [['林 森', '乙']], blocks: ['dialogue'], inline: ['cue', 'comment'], diagnostics: [] },
  'invalid-heading': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: ['INVALID_CHARACTER_DECLARATION'] },
  'no-nested-song': { speakers: [['甲']], blocks: ['song-start', 'dialogue'], inline: [], diagnostics: ['NESTED_SONG_CONTAINER'] },
  'reference-gap': { speakers: [['甲']], blocks: ['reference', 'primary', 'list', 'cue', 'comment'], inline: [], diagnostics: [] },
  'nesting': { speakers: [['甲']], blocks: ['dialogue'], inline: ['song', 'action', 'cue'], diagnostics: [] },
  'inner-comment': { speakers: [['甲']], blocks: ['dialogue'], inline: ['cue', 'comment'], diagnostics: [] },
  'cue-raw-crlf': { speakers: [['甲']], blocks: ['cue', 'dialogue'], inline: [], diagnostics: [] },
  'frontmatter-open': { speakers: [['甲']], blocks: ['thematic-break', 'dialogue'], inline: [], diagnostics: [] },
  'markup-protected': { speakers: [['甲']], blocks: ['dialogue'], inline: ['link', 'html'], diagnostics: [] },
  'reference-fence': { speakers: [['甲'], ['乙']], blocks: ['reference', 'primary', 'dialogue'], inline: [], diagnostics: [] },
  'cue-neighbors': { speakers: [['甲']], blocks: ['cue'], inline: [], diagnostics: [] },
  'html-block': { speakers: [['甲']], blocks: ['html', 'dialogue'], inline: [], diagnostics: [] },
  'html-comment': { speakers: [['甲']], blocks: ['html', 'dialogue'], inline: [], diagnostics: [] },
  'setext': { speakers: [['甲']], blocks: ['reference', 'heading'], inline: [], diagnostics: [] },
  'cue-code-span': { speakers: [['甲']], blocks: ['cue'], inline: ['code'], diagnostics: [] },
  'literal-mood': { speakers: [['甲'], ['乙']], blocks: ['dialogue'], inline: ['cue', 'comment'], diagnostics: [] },
  'reference-anchor': { speakers: [['甲']], blocks: ['reference', 'cue', 'primary'], inline: [], diagnostics: [] },
  'spoken-outside-song': { speakers: [['甲']], blocks: ['reference', 'primary'], inline: [], diagnostics: [] },
  'unmatched-inline': { speakers: [['小帕']], blocks: ['dialogue'], inline: ['cue'], diagnostics: [] },
  'cue-resembles-dialogue': { speakers: [['丙']], blocks: ['cue', 'dialogue'], inline: [], diagnostics: [] },
  'cue-fixture-dsl': { speakers: [['丙']], blocks: ['cue', 'dialogue'], inline: [], diagnostics: [] },
  'lint-nested-modes': { speakers: [['甲']], blocks: ['dialogue'], inline: ['song', 'spoken'], diagnostics: [] },
  'lint-literal-modes': { speakers: [['甲']], blocks: ['dialogue'], inline: ['song'], diagnostics: [] },
  'arithmetic-lint': { speakers: [['甲']], blocks: ['song-start', 'song-end', 'dialogue'], inline: ['spoken'], diagnostics: [] },
  'equal-outside-pair': { speakers: [['甲']], blocks: ['dialogue', 'translation-end'], inline: [], diagnostics: [] },
  'comment-hard-break': { speakers: [['甲']], blocks: ['dialogue'], inline: ['break', 'comment'], diagnostics: [] },
  'action-cue-mode': { speakers: [['甲']], blocks: ['dialogue'], inline: ['song', 'action', 'cue'], diagnostics: [] },
  'action-first-close': { speakers: [['甲']], blocks: ['dialogue'], inline: ['action'], diagnostics: [] },
  'markdown-composition': { speakers: [['甲']], blocks: ['dialogue'], inline: ['strong', 'song', 'action', 'code'], diagnostics: [] },
  'quoted-nickname': { speakers: [['"John "Johnny" Smith"']], blocks: [], inline: [], diagnostics: [] },
  'double-backslash-nickname': { speakers: [['"John \\"Johnny\\" Smith"']], blocks: [], inline: [], diagnostics: [] },
  'single-mood': { speakers: [['甲', '乙']], blocks: ['dialogue'], inline: [], diagnostics: ['INVALID_CHARACTER_DECLARATION'] },
  'empty-containers': { speakers: [['甲']], blocks: ['cue', 'comment', 'song-start', 'song-end'], inline: ['action'], diagnostics: [] },
  'empty-speaker': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: ['INVALID_CHARACTER_DECLARATION'] },
  'reference-action': { speakers: [['甲']], blocks: ['reference', 'primary'], inline: ['action'], diagnostics: [] },
  'translation-blocks': { speakers: [['甲']], blocks: ['reference', 'primary', 'list', 'code', 'dialogue'], inline: [], diagnostics: [] },
  'wide-space': { speakers: [['甲　乙']], blocks: ['dialogue'], inline: ['comment'], diagnostics: [] },
  'tab-reference': { speakers: [['甲']], blocks: ['reference', 'code'], inline: [], diagnostics: [] },
  'directive-comments': { speakers: [['甲']], blocks: ['song-start', 'spoken-start', 'reference', 'translation-end', 'song-end'], inline: [], diagnostics: [] },
  'strict-fences': { speakers: [['甲']], blocks: ['scene', 'comment'], inline: [], diagnostics: [] },
  'link-visible': { speakers: [['甲']], blocks: ['dialogue'], inline: ['link', 'song'], diagnostics: [] },
  'bad-yaml': { speakers: [['甲']], blocks: ['frontmatter', 'dialogue'], inline: [], diagnostics: [] },
  'action-lint': { speakers: [], blocks: ['scene', 'comment', 'cue'], inline: [], diagnostics: [] },
  'setext-in-song': { speakers: [['甲']], blocks: ['song-start', 'dialogue', 'heading'], inline: [], diagnostics: [] },
  'heading-closes-spoken': { speakers: [['甲']], blocks: ['song-start', 'spoken-start', 'song-end', 'scene'], inline: [], diagnostics: [] },
  'same-speaker-again': { speakers: [['甲'], ['甲']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'isolated-inline-markers': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: [] },
  'isolated-action-braces': { speakers: [['甲']], blocks: ['dialogue'], inline: ['action'], diagnostics: [] },
  'delimiter-inner-space': { speakers: [['甲']], blocks: ['dialogue'], inline: [], diagnostics: [] },
};

const vectors = JSON.parse(
  readFileSync(new URL('../../spec/conformance-v1.json', import.meta.url), 'utf8'),
) as Vector[];

function inlineNodes(nodes: Inline[] = []): Inline[] {
  return nodes.flatMap((node) => [node, ...inlineNodes(node.children)]);
}

function visible(nodes: Inline[] = []): string {
  return nodes.map((node) => node.value ?? visible(node.children)).join('');
}

function assertSourceCoordinates(source: string, blocks: Block[]): void {
  let previousStart = -1;
  for (const block of blocks) {
    expect(block.start).toBeGreaterThanOrEqual(previousStart);
    expect(block.start).toBeGreaterThanOrEqual(0);
    expect(block.end).toBeGreaterThanOrEqual(block.start);
    expect(block.end).toBeLessThanOrEqual(source.length);
    previousStart = block.start;
    for (const node of inlineNodes(block.children)) {
      expect(node.start).toBeGreaterThanOrEqual(block.start);
      expect(node.end).toBeGreaterThanOrEqual(node.start);
      expect(node.end).toBeLessThanOrEqual(block.end);
    }
  }
}

describe('v1 conformance vectors', () => {
  it('contains every independently specified vector exactly once', () => {
    expect(vectors).toHaveLength(84);
    expect(new Set(vectors.map(({ id }) => id)).size).toBe(vectors.length);
  });

  it.each(vectors)('$id', ({ id, input, expected }) => {
    const result = parseDraMark(input);
    expect(result.source, `${id}: source must remain available losslessly`).toBe(input);
    expect(result.blocks.length, `${id}: must produce a semantic event`).toBeGreaterThan(0);
    assertSourceCoordinates(input, result.blocks);
    for (const diagnostic of result.diagnostics) {
      expect(diagnostic.start, `${id}: diagnostic start`).toBeGreaterThanOrEqual(0);
      expect(diagnostic.end, `${id}: diagnostic end`).toBeGreaterThanOrEqual(diagnostic.start);
      expect(diagnostic.end, `${id}: diagnostic source bound`).toBeLessThanOrEqual(input.length);
    }

    const allNodes = result.blocks.flatMap((block) => inlineNodes(block.children));
    const semantic = semantics[id];
    if (!semantic) throw new Error(`${id}: missing explicit semantic expectations`);
    expect(result.blocks.filter(({ type }) => type === 'character').map(({ speakers }) => speakers), `${id}: character declaration order`).toEqual(semantic.speakers);
    const blockTypes = result.blocks.map(({ type }) => type);
    for (const type of semantic.blocks) {
      expect(blockTypes, `${id}: expected block event ${type}`).toContain(type);
    }
    const inlineTypes = allNodes.map(({ type }) => type);
    for (const type of semantic.inline) {
      expect(inlineTypes, `${id}: expected inline node ${type}`).toContain(type);
    }
    expect(result.diagnostics.map(({ code }) => code).sort(), `${id}: diagnostic codes`).toEqual([...semantic.diagnostics].sort());
    const spokenLines = result.blocks.filter(({ type }) => type === 'dialogue' || type === 'primary');

    if (id === 'speaker-paragraphs') {
      expect(spokenLines.map(({ value }) => value)).toEqual(['第一句。', '第二句。', '收到。']);
      expect(spokenLines[0]?.paragraph).not.toBe(spokenLines[1]?.paragraph);
      expect(spokenLines[1]?.speakers).toEqual(['甲']);
      expect(spokenLines[2]?.speakers).toEqual(['乙']);
    } else if (id === 'inline-modes') {
      expect(spokenLines.map(({ value, mode, speakers }) => [value, mode, speakers])).toEqual([
        ['说$唱$+念+完', 'spoken', ['甲']],
        ['唱$再唱$+说+完', 'song', ['乙']],
      ]);
      expect(allNodes.filter(({ type }) => type === 'song' || type === 'spoken').map(({ type }) => type)).toEqual(['song', 'spoken', 'song', 'spoken']);
    } else if (id === 'native-translation') {
      const references = result.blocks.filter(({ type }) => type === 'reference');
      const primaries = result.blocks.filter(({ type }) => type === 'primary');
      expect(references.map(({ value }) => value)).toEqual(['Je t’aime.', 'Ti amo.']);
      expect(primaries.map(({ value }) => value)).toEqual(['我爱你。', '我也爱你。']);
      expect(references.map(({ pair }) => pair)).toEqual(primaries.map(({ pair }) => pair));
      expect(new Set(references.map(({ pair }) => pair)).size).toBe(2);
    } else if (id === 'pending-units') {
      expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['One', 'Two', 'Three']);
      expect(result.blocks.filter(({ type }) => type === 'primary').map(({ value }) => value)).toEqual(['二']);
    } else if (id === 'paragraph-exit') {
      expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['A', 'B']);
      expect(result.blocks.filter(({ type }) => type === 'primary').map(({ value }) => value)).toEqual(['甲一', '甲二', '甲四']);
      expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ value }) => value)).toEqual(['甲三', '甲五']);
    } else if (id === 'reference-fence') {
      expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['A', '~~~']);
      expect(result.blocks.filter(({ type }) => type === 'primary').map(({ value }) => value)).toEqual(['译文。']);
      expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ speakers, value }) => [speakers, value])).toEqual([[['乙'], '收到。']]);
    } else if (id === 'spoken-outside-song' || id === 'equal-outside-pair') {
      expect(spokenLines).toHaveLength(2);
      expect(spokenLines[0].paragraph).toBe(spokenLines[1].paragraph);
      expect(blockTypes).not.toContain('scene');
      if (id === 'spoken-outside-song') {
        expect(spokenLines.map(line => line.value)).toEqual(['等', '我。']);
        const pair = result.blocks.find(b => b.type === 'reference')?.pair;
        expect(pair).toBeDefined();
        expect(spokenLines.map(line => line.pair)).toEqual([pair, pair]);
      }
    } else if (id === 'setext') {
      expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['A']);
      expect(result.blocks.filter(({ type }) => type === 'primary')).toHaveLength(0);
      expect(result.blocks.filter(({ type }) => type === 'heading').map(({ value }) => value)).toEqual(['译', '===']);
    } else if (id === 'cue-anchor' || id === 'cue-stripped') {
      expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['Stay']);
      expect(result.blocks.filter(({ type }) => type === 'primary').map(({ value }) => value)).toEqual(['别', '走。']);
      if (id === 'cue-stripped') {
        expect(result.blocks.filter(({ type }) => type === 'primary').every(({ pair }) => pair === result.blocks.find(({ type }) => type === 'reference')?.pair)).toBe(true);
      }
      expect(result.blocks.filter(({ type }) => type === 'cue')).toHaveLength(id === 'cue-anchor' ? 2 : 0);
      expect(result.blocks.filter(({ type }) => type === 'comment')).toHaveLength(id === 'cue-anchor' ? 1 : 0);
      if (id === 'cue-anchor') {
        expect(result.blocks.filter(({ type }) => type === 'cue').map(({ value }) => value)).toEqual(['追光', '**灯光** 渐暗\n% 两秒\n@乙\n']);
      }
    } else if (id === 'cue-blank-line') {
      const references = result.blocks.filter(({ type }) => type === 'reference');
      const primaries = result.blocks.filter(({ type }) => type === 'primary');
      expect(primaries.map(({ value }) => value)).toEqual(['别']);
      expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ value }) => value)).toEqual(['走。']);
      expect(primaries[0]?.pair).toBe(references[0]?.pair);
    } else if (id === 'cue-local-close') {
      expect(result.blocks.filter(({ type }) => type === 'cue').map(({ value }) => value)).toEqual(['灯暗\n', '灯亮\n']);
      expect(spokenLines.map(({ value, speakers }) => [value, speakers])).toEqual([
        ['等。', ['甲']],
        ['走。', ['甲']],
      ]);
    } else if (id === 'cue-neighbors') {
      expect(result.blocks.filter(b => b.type === 'cue').map(b => b.value)).toEqual(['甲', '乙', '甲^^乙']);
    } else if (id === 'inline-code' || id === 'fenced-code') {
      expect(allNodes.some(({ type }) => ['song', 'spoken', 'action', 'cue', 'comment'].includes(type))).toBe(false);
    } else if (id === 'root-only') {
      expect(result.blocks.filter(({ type }) => type === 'character').map(({ speakers }) => speakers)).toEqual([['甲']]);
      expect(spokenLines.at(-1)?.speakers).toEqual(['甲']);
    } else if (id === 'comment-mask') {
      const primaries = result.blocks.filter(({ type }) => type === 'primary');
      expect(primaries.map(({ value }) => value)).toEqual(['我', '回家。']);
      expect(primaries[0]?.pair).toBe(primaries[1]?.pair);
      expect(result.blocks.filter(({ type }) => type === 'comment').length + primaries.flatMap(({ children }) => inlineNodes(children)).filter(({ type }) => type === 'comment').length).toBeGreaterThan(0);
      expect(result.blocks.some(({ speakers }) => speakers.includes('乙'))).toBe(false);
      expect(allNodes.some(({ type }) => type === 'song' || type === 'cue')).toBe(false);
    } else if (id === 'reference-gap') {
      expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['Hold', 'on.']);
      expect(result.blocks.filter(({ type }) => type === 'primary').map(({ value }) => value)).toEqual(['等。']);
      expect(result.blocks.filter(({ type }) => type === 'cue').map(({ value }) => value)).toEqual(['灯暗']);
      expect(result.blocks.filter(({ type }) => type === 'comment').map(({ value }) => value)).toEqual(['% 注']);
      expect(result.blocks.some(({ type }) => type === 'list')).toBe(true);
    } else if (id === 'comment-hard-break') {
      const dialogue = result.blocks.filter(({ type }) => type === 'dialogue');
      expect(dialogue.map(({ value }) => value)).toEqual(['你好。  % 备注', '世界。']);
      expect(dialogue[0]?.paragraph).toBe(dialogue[1]?.paragraph);
      expect(inlineNodes(dialogue[0]?.children).some(({ type }) => type === 'break')).toBe(true);
    } else if (id === 'joint-speakers') {
      expect(spokenLines[0]?.speakers).toEqual(['Peter Pan', '小塔']);
    } else if (id === 'link-visible') {
      const link = allNodes.find(({ type }) => type === 'link');
      expect(visible(link?.children)).toBe('唱');
      expect(link?.url).toBe('https://example.org/$a$');
    } else if (id === 'markup-protected') {
      const link = allNodes.find(({ type }) => type === 'link');
      expect(visible(link?.children)).toBe('走');
      expect(inlineNodes(link?.children).some(({ type }) => type === 'spoken')).toBe(true);
      expect(link?.url).toBe('https://example.org/$day$');
      expect(allNodes.filter(({ type }) => type === 'cue')).toHaveLength(0);
    } else if (id === 'empty-containers') {
      expect(result.blocks.filter(({ type }) => type === 'cue').map(({ value }) => value)).toEqual(['']);
      expect(result.blocks.filter(({ type }) => type === 'comment').map(({ value }) => value)).toEqual(['']);
      expect(allNodes.find(({ type }) => type === 'action')?.children).toEqual([]);
    }
    const semanticCorpus = [
      ...result.blocks.map(({ type, value }) => `${type} ${value ?? ''}`),
      ...allNodes.map(({ type, value }) => `${type} ${value ?? ''}`),
    ].join('\n');

    if (id === 'scene-action') {
      expect(result.blocks.filter(({ type }) => type === 'scene')).toHaveLength(2);
      expect(allNodes.map(({ type }) => type)).toContain('action');
    } else if (id === 'inline-code') {
      expect(allNodes.some(({ type }) => type === 'code')).toBe(true);
      expect(allNodes.some(({ type }) => type === 'song' || type === 'spoken' || type === 'action' || type === 'cue' || type === 'comment')).toBe(false);
    } else if (id === 'cue-stripped') {
      expect(allNodes.some(({ type }) => type === 'cue' || type === 'comment')).toBe(false);
      expect(result.blocks.some(({ type }) => type === 'song-start')).toBe(true);
    } else if (id === 'cue-code-span') {
      expect(result.blocks.filter(b => b.type === 'cue').map(b => b.value)).toEqual(['a`^ ^b`']);
    } else if (id === 'joint-speakers') {
      expect(result.blocks.find(({ type }) => type === 'dialogue')?.speakers).toEqual(['Peter Pan', '小塔']);
    } else if (id === 'literal-name') {
      expect(result.blocks.filter(b => b.type === 'character').at(-1)?.mood).toBeUndefined();
      expect(allNodes.some(node => node.type === 'action')).toBe(false);
      expect(allNodes.some(node => node.type === 'text' && node.value === '｛挥手｝在。')).toBe(true);
      expect(result.blocks.filter(({ type }) => type === 'character').map(({ speakers }) => speakers)).toEqual([
        ['John "Johnny" Smith'],
        ['少女【未来】'],
      ]);
    } else if (id === 'pasted-name') {
      expect(result.blocks.find(({ type }) => type === 'character')?.speakers).toEqual(['甲 你好吗？']);
    } else if (id === 'budget') {
      expect(semanticCorpus).toContain('租金 $20，押金 $50。');
      expect(allNodes.some(({ type }) => type === 'song')).toBe(false);
    } else if (id === 'equal-literal') {
      expect(result.blocks.filter(({ type }) => type === 'reference')).toHaveLength(0);
      expect(semanticCorpus).toContain('一加一 = 二');
    } else if (id === 'legacy-markers') {
      expect(allNodes.some(({ type }) => type === 'cue' || type === 'spoken')).toBe(false);
    } else if (id === 'frontmatter-open') {
      expect(result.blocks.some(({ type }) => type === 'frontmatter')).toBe(false);
    } else if (id === 'directive-comments') {
      expect(result.blocks.find(b => b.type === 'song-start')?.value).toBe('歌名');
      expect(result.blocks.find(b => b.type === 'translation-end')?.mode).toBe('spoken');
      expect(allNodes.filter(n => n.type === 'comment').map(n => n.value)).toEqual([
        '% 备注', '% 说', '% 结束译配', '% 退出', '% 唱', '% 结束',
      ]);
    } else if (id === 'literal-mood') {
      expect(result.blocks.filter(b => b.type === 'character').at(-1)?.mood).toBe('低 % 声');
      expect(spokenLines.map(b => [b.speakers, b.value])).toEqual([[['乙'], '走']]);
      expect(allNodes.find(n => n.type === 'cue')?.value).toBe('灯');
      expect(allNodes.find(n => n.type === 'comment')?.value).toBe('% 备注');
    } else if (id === 'quoted-nickname') {
      expect(result.blocks.find(({ type }) => type === 'character')?.speakers).toEqual(['"John "Johnny" Smith"']);
    } else if (id === 'empty-speaker') {
      expect(result.blocks.some(({ type }) => type === 'character')).toBe(true);
      expect(semanticCorpus).toContain('@');
    } else if (id === 'link-visible') {
      expect(allNodes.some(({ type }) => type === 'link')).toBe(true);
      expect(allNodes.some(({ type }) => type === 'song')).toBe(true);
    } else if (id === 'delimiter-inner-space') {
      expect(allNodes.some(({ type }) => type === 'song' || type === 'spoken' || type === 'cue')).toBe(false);
    }
    expect(expected.length, `${id}: vector describes the expected semantics`).toBeGreaterThan(0);
  });
});

describe('v1 inline semantics', () => {
  it.each([
    ['{转身}爱你', ['action', 'text']],
    ['｛坐下｝继续', ['text']],
    ['$唱$+念+', ['song', 'spoken']],
    ['^LX01 GO^', ['cue']],
    ['%%备注%%', ['comment']],
    ['`$唱$`', ['code']],
    ['\\$字面美元', ['text']],
  ] as const)('recognizes %s as %j', (source, expectedTypes) => {
    const nodes = parseInline(source, 0);
    expect(nodes.map(({ type }) => type)).toEqual(expectedTypes);
  });

  it('keeps marker payloads and UTF-16 source spans exact', () => {
    const source = '😀{转身}^LX01 GO^';
    const nodes = parseInline(source, 10);
    expect(nodes.map(({ type, start, end }) => [type, start, end])).toEqual([
      ['text', 10, 12],
      ['action', 12, 16],
      ['cue', 16, 25],
    ]);
    expect(nodes[1]?.children?.map(({ value }) => value).join('')).toBe('转身');
    expect(nodes[2]?.value).toBe('LX01 GO');
  });

  it('disables drama syntax in reference and cue content while preserving comments in cues', () => {
    const reference = parseInline('$唱$ {动作} ^cue^', 0, 'reference');
    expect(reference.some(({ type }) => type === 'song' || type === 'spoken')).toBe(false);
    expect(reference.some(({ type }) => type === 'action' || type === 'cue')).toBe(true);
    const cue = parseCue('$唱$ %%注%%', 20);
    expect(cue.some(({ type }) => type === 'song')).toBe(false);
    expect(cue.some(({ type }) => type === 'comment')).toBe(true);
  });

  it('keeps an inline Cue nested inside an action', () => {
    const nodes = parseInline('{a^LX }^b}', 0);
    expect(nodes.map(({ type }) => type)).toEqual(['action']);
    expect(inlineNodes(nodes[0]?.children).map(({ type }) => type)).toEqual(['text', 'cue', 'text', 'text']);
    expect(inlineNodes(nodes[0]?.children).find(({ type }) => type === 'cue')?.value).toBe('LX }');
  });

  it('does not treat an unseparated percent after code as a comment', () => {
    const nodes = parseInline('`aa`%abc', 0);
    expect(nodes.map(({ type }) => type)).toEqual(['code', 'text']);
    expect(nodes.map(({ value }) => value)).toEqual(['aa', '%abc']);
  });

  it('preserves backslashes before Unicode brackets', () => {
    const nodes = parseInline('\\｛转身\\｝', 0);
    expect(nodes.map(({ type }) => type)).toEqual(['text']);
    expect(nodes[0]?.value).toBe('\\｛转身\\｝');
  });

  it('protects performance markers inside an autolink URL', () => {
    const nodes = parseInline('<https://ex.com/$a$>', 0);
    expect(nodes.map(({ type }) => type)).toEqual(['link']);
    expect(nodes[0]?.url).toBe('https://ex.com/$a$');
    expect(inlineNodes(nodes[0]?.children).some(({ type }) => type === 'song')).toBe(false);
  });
});

describe('v1 block boundary regressions', () => {
  it('keeps fenced code opaque to character directives', () => {
    const result = parseDraMark('@甲\n~~~\n@乙\n~~~\nB');
    expect(result.blocks.filter(({ type }) => type === 'character').map(({ speakers }) => speakers)).toEqual([['甲']]);
    expect(result.blocks.filter(({ type }) => type === 'code').map(({ value }) => value)).toEqual(['~~~', '@乙', '~~~']);
    expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ value }) => value)).toEqual(['B']);
  });

  it('keeps a multi-line Cue opaque to fenced code and later speakers', () => {
    const result = parseDraMark('@甲\n^^\n~~~\n^^\n@乙\nB');
    expect(result.blocks.filter(({ type }) => type === 'character').map(({ speakers }) => speakers)).toEqual([['甲'], ['乙']]);
    expect(result.blocks.find(({ type }) => type === 'cue')?.value).toBe('~~~\n');
    expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ speakers, value }) => [speakers, value])).toEqual([[['乙'], 'B']]);
  });

  it('keeps a hanging fenced reference line inside its translation unit', () => {
    const result = parseDraMark('@甲\n= A\n  ~~~\nB\n@乙\nC');
    expect(result.blocks.filter(({ type }) => type === 'reference').map(({ value }) => value)).toEqual(['A', '~~~']);
    expect(result.blocks.filter(({ type }) => type === 'primary').map(({ speakers, value }) => [speakers, value])).toEqual([[['甲'], 'B']]);
    expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ speakers, value }) => [speakers, value])).toEqual([[['乙'], 'C']]);
  });

  it('changes paragraph identity only at blank lines', () => {
    const result = parseDraMark('@甲\nA\n\nB\nC');
    const dialogue = result.blocks.filter(({ type }) => type === 'dialogue');
    expect(dialogue.map(({ value }) => value)).toEqual(['A', 'B', 'C']);
    expect(dialogue[0]?.paragraph).not.toBe(dialogue[1]?.paragraph);
    expect(dialogue[1]?.paragraph).toBe(dialogue[2]?.paragraph);
  });

  it('closes a translation at a blank line', () => {
    const result = parseDraMark('@甲\n= A\n\n后');
    expect(result.blocks.filter(({ type }) => type === 'primary')).toHaveLength(0);
    expect(result.blocks.filter(({ type }) => type === 'dialogue').map(({ value }) => value)).toEqual(['后']);
  });

  it('preserves spaces around Markdown emphasis text', () => {
    const result = parseDraMark('@甲\n你 **好** 啊');
    const nodes = result.blocks.find(({ type }) => type === 'dialogue')?.children ?? [];
    expect(nodes.map(({ type }) => type)).toEqual(['text', 'strong', 'text']);
    expect(visible(nodes)).toBe('你 好 啊');
    expect(nodes[1]?.type).toBe('strong');
    expect(visible(nodes[1]?.children)).toBe('好');
  });
});
