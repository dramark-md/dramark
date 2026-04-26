import { snippet, type Completion } from '@codemirror/autocomplete';

export const dramarkSnippets: Completion[] = [
  {
    label: 'dramark',
    detail: 'New DraMark script with full frontmatter',
    type: 'snippet',
    apply: snippet([
      '---',
      'meta:',
      '  title: ${1:剧本标题}',
      '  author: ${2:作者}',
      '  locale: ${3:zh-CN}',
      'casting:',
      '  characters:',
      '    - name: ${4:角色A}',
      '      aliases: [${5:A}]',
      '      mic: ${6:M1}',
      '    - name: ${7:角色B}',
      '      aliases: [${8:B}]',
      '      mic: ${9:M2}',
      'translation:',
      '  enabled: ${10|true,false|}',
      '  source_lang: ${11:zh-CN}',
      '  target_lang: ${12:en}',
      '  render_mode: ${13|bilingual,source,target,script|}',
      'tech:',
      '  mics:',
      '    - id: ${14:M1}',
      '    - id: ${15:M2}',
      '  sfx:',
      '    color: "${16:#66ccff}"',
      '    entries:',
      '      - id: ${17:SFX_01}',
      '        desc: ${18:音效描述}',
      '  lx:',
      '    color: "${19:#ff66cc}"',
      '    entries:',
      '      - id: ${20:LX_01}',
      '        desc: ${21:灯光描述}',
      '---',
      '',
      '$0'
    ].join('\n'))
  },
  {
    label: 'frontmatter',
    detail: 'Insert a minimal frontmatter block',
    type: 'snippet',
    apply: snippet([
      '---',
      'meta:',
      '  title: ${1:剧本标题}',
      '  author: ${2:作者}',
      'casting:',
      '  characters:',
      '    - name: ${3:角色名}',
      '---'
    ].join('\n'))
  },
  {
    label: 'character',
    detail: 'Character declaration',
    type: 'snippet',
    apply: snippet([
      '@${1:角色名}',
      '$0'
    ].join('\n'))
  },
  {
    label: 'charmood',
    detail: 'Character declaration with mood tag',
    type: 'snippet',
    apply: snippet([
      '@${1:角色名} [${2:情绪}]',
      '$0'
    ].join('\n'))
  },
  {
    label: 'duet',
    detail: 'Multi-character declaration',
    type: 'snippet',
    apply: snippet([
      '@${1:角色A} @${2:角色B}',
      '$0'
    ].join('\n'))
  },
  {
    label: 'exit',
    detail: 'Exit character mode (@@)',
    type: 'snippet',
    apply: snippet([
      '@@',
      '$0'
    ].join('\n'))
  },
  {
    label: 'song',
    detail: 'Song container block ($$ ... $$)',
    type: 'snippet',
    apply: snippet([
      '$$ ${1:歌曲标题}',
      '$0',
      '$$'
    ].join('\n'))
  },
  {
    label: 'spoken',
    detail: 'Spoken passage inside a song (!! ... !!)',
    type: 'snippet',
    apply: snippet([
      '!!',
      '${1:念白内容}',
      '!!',
      '$0'
    ].join('\n'))
  },
  {
    label: 'trans',
    detail: 'Translation pair (= 原文 / 译文)',
    type: 'snippet',
    apply: snippet([
      '= ${1:原文}',
      '  ${2:译文}',
      '$0'
    ].join('\n'))
  },
  {
    label: 'action',
    detail: 'Inline action ({动作})',
    type: 'snippet',
    apply: snippet('{${1:动作描述}}$0')
  },
  {
    label: 'techcue',
    detail: 'Block-level tech cue (<<< ... >>>)',
    type: 'snippet',
    apply: snippet([
      '<<< ${1:SFX 春去秋来}',
      '$0',
      '>>>'
    ].join('\n'))
  },
  {
    label: 'cue',
    detail: 'Inline tech cue (<<cue>>)',
    type: 'snippet',
    apply: snippet('<<${1:BGM_ENTER GO}>>$0')
  },
  {
    label: 'scene',
    detail: 'Scene break (---)',
    type: 'snippet',
    apply: snippet([
      '---',
      '$0'
    ].join('\n'))
  },
  {
    label: 'comment',
    detail: 'Block comment (%% ... %%)',
    type: 'snippet',
    apply: snippet([
      '%%',
      '${1:注释内容}',
      '%%',
      '$0'
    ].join('\n'))
  },
  {
    label: 'char',
    detail: 'Character entry in casting.characters',
    type: 'snippet',
    apply: snippet([
      '- name: ${1:角色名}',
      '  aliases: [${2:别名}]',
      '  mic: ${3:M1}'
    ].join('\n'))
  },
  {
    label: 'mic',
    detail: 'Mic definition in tech.mics',
    type: 'snippet',
    apply: snippet('- id: ${1:M1}')
  },
  {
    label: 'sfx',
    detail: 'SFX entry in tech.sfx.entries',
    type: 'snippet',
    apply: snippet([
      '- id: ${1:SFX_01}',
      '  desc: ${2:音效描述}'
    ].join('\n'))
  },
  {
    label: 'lx',
    detail: 'LX entry in tech.lx.entries',
    type: 'snippet',
    apply: snippet([
      '- id: ${1:LX_01}',
      '  desc: ${2:灯光描述}'
    ].join('\n'))
  },
  {
    label: 'ising',
    detail: 'Inline song ($唱词$)',
    type: 'snippet',
    apply: snippet('\\$${1:唱词}\\$$0')
  }
];
