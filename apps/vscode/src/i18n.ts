import { resolveMessageLocale as resolveLocale, type MessageLocale as SupportedLocale } from 'remark-dramark/v1';

export { resolveLocale, type SupportedLocale };

const englishMessages = {
  'list.separator': ', ',
  'untitled.heading': 'Untitled heading',
  'untitled.song': 'Untitled song',
  'hover.song': 'Song: {0}',
  'hover.characterDeclaration': 'Character declaration: {0}',
  'hover.mood': 'Mood: {0}',
  'hover.speakers': 'Speakers: {0}',
  'hover.delivery.sung': 'Delivery: sung',
  'hover.delivery.spoken': 'Delivery: spoken',
  'hover.text': 'Text: {0}',
  'hover.scene': 'Scene',
  'hover.heading': 'Heading: {0}',
  'hover.technicalCue': 'Technical cue',
  'hover.comment': 'Comment',
  'cast.invalid.castingNotMap': 'casting must be a mapping.',
  'cast.invalid.charactersNotSequence': 'casting.characters must be a sequence.',
  'cast.invalid.characterEntryNotMap': 'Character entry must be a mapping.',
  'cast.invalid.characterMissingName': 'Character entry is missing name.',
  'cast.invalid.characterNameNotString': 'Character name must be a non-empty string.',
  'cast.invalid.characterAliasesNotSequence': 'Character aliases must be a sequence of strings.',
  'cast.invalid.characterAliasNotString': 'Character alias must be a non-empty string.',
  'cast.invalid.characterActorNotString': 'Character actor must be a string.',
  'cast.invalid.groupsNotSequence': 'casting.groups must be a sequence.',
  'cast.invalid.groupEntryNotMap': 'Group entry must be a mapping.',
  'cast.invalid.groupMissingName': 'Group entry is missing name.',
  'cast.invalid.groupNameNotString': 'Group name must be a non-empty string.',
  'cast.invalid.groupMembersNotSequence': 'Group members must be a sequence of strings.',
  'cast.invalid.groupMemberNotString': 'Group member must be a non-empty string.',
  'cast.ambiguousName': 'Name "{0}" matches multiple identities: {1}.',
  'cast.groupCandidate': '{0} (group)',
  'cast.groupHover': 'Group: {0}',
  'cast.groupMembersHover': 'Members: {0}',
  'cast.canonicalName': 'Canonical name: {0}',
  'cast.actor': 'Actor: {0}',
  'cast.candidates': 'Candidates: {0}',
  'cast.groupCompletion': 'Group: {0} · Members: {1}',
  'cast.aliasCompletion': 'Alias → {0}',
  'cast.characterCompletion': 'Character: {0}',
  'cast.completionActor': '{0} · Actor: {1}',
  'cast.completionAmbiguous': ' (ambiguous: {0})',
  'yaml.rootMapping': 'Frontmatter root must be a mapping.',
  'yaml.metaMapping': 'meta must be a mapping.',
  'yaml.metaFieldString': 'meta.{0} must be a string.',
} as const;

type MessageKey = keyof typeof englishMessages;

const simplifiedChineseMessages: Record<MessageKey, string> = {
  'list.separator': '、',
  'untitled.heading': '未命名标题',
  'untitled.song': '未命名歌曲',
  'hover.song': '歌曲：{0}',
  'hover.characterDeclaration': '角色声明：{0}',
  'hover.mood': '情绪：{0}',
  'hover.speakers': '发声者：{0}',
  'hover.delivery.sung': '方式：演唱',
  'hover.delivery.spoken': '方式：念白',
  'hover.text': '文本：{0}',
  'hover.scene': '场景',
  'hover.heading': '标题：{0}',
  'hover.technicalCue': '技术提示',
  'hover.comment': '注释',
  'cast.invalid.castingNotMap': 'casting 必须是映射。',
  'cast.invalid.charactersNotSequence': 'casting.characters 必须是序列。',
  'cast.invalid.characterEntryNotMap': '角色条目必须是映射。',
  'cast.invalid.characterMissingName': '角色条目缺少 name。',
  'cast.invalid.characterNameNotString': '角色 name 必须是非空字符串。',
  'cast.invalid.characterAliasesNotSequence': '角色 aliases 必须是字符串序列。',
  'cast.invalid.characterAliasNotString': '角色别名必须是非空字符串。',
  'cast.invalid.characterActorNotString': '角色 actor 必须是字符串。',
  'cast.invalid.groupsNotSequence': 'casting.groups 必须是序列。',
  'cast.invalid.groupEntryNotMap': '组合条目必须是映射。',
  'cast.invalid.groupMissingName': '组合条目缺少 name。',
  'cast.invalid.groupNameNotString': '组合 name 必须是非空字符串。',
  'cast.invalid.groupMembersNotSequence': '组合 members 必须是字符串序列。',
  'cast.invalid.groupMemberNotString': '组合成员必须是非空字符串。',
  'cast.ambiguousName': '名称“{0}”同时匹配多个身份：{1}。',
  'cast.groupCandidate': '{0}（分组）',
  'cast.groupHover': '组合：{0}',
  'cast.groupMembersHover': '组合成员：{0}',
  'cast.canonicalName': '规范名：{0}',
  'cast.actor': '演员：{0}',
  'cast.candidates': '候选：{0}',
  'cast.groupCompletion': '分组：{0} · 成员：{1}',
  'cast.aliasCompletion': '别名 → {0}',
  'cast.characterCompletion': '角色：{0}',
  'cast.completionActor': '{0} · 演员：{1}',
  'cast.completionAmbiguous': '（歧义：{0}）',
  'yaml.rootMapping': 'Frontmatter 根节点必须是映射。',
  'yaml.metaMapping': 'meta 必须是映射。',
  'yaml.metaFieldString': 'meta.{0} 必须是字符串。',
};

const catalogs: Record<SupportedLocale, Record<MessageKey, string>> = {
  en: englishMessages,
  'zh-CN': simplifiedChineseMessages,
};

export function translate(
  locale: string | undefined,
  key: MessageKey,
  ...args: readonly (string | number)[]
): string {
  const template = catalogs[resolveLocale(locale)][key];
  return template.replace(/\{(\d+)\}/g, (placeholder, index: string) => {
    const value = args[Number(index)];
    return value === undefined ? placeholder : String(value);
  });
}

export function formatList(locale: string | undefined, items: readonly string[]): string {
  return items.join(translate(locale, 'list.separator'));
}
