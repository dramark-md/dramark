import type {
  CompletionCandidate,
  EditorPlugin,
  FrontmatterKeySchema,
  PluginAnalysis,
  ServiceDiagnostic,
  Snapshot,
  Span,
  SpeakerIdentity,
  YamlEntry,
  YamlMapNode,
  YamlNode,
} from '../../contracts.js';
import { escapeCharacterName } from '../../libdramark/escaping.js';

const source = 'dramark-cast' as const;

interface AliasOccurrence {
  readonly value: string;
  readonly span: Span;
}

interface ParsedCharacter {
  readonly identity: SpeakerIdentity;
  readonly nameSpan: Span;
  readonly aliasOccurrences: readonly AliasOccurrence[];
}

interface ParsedGroup {
  readonly identity: SpeakerIdentity;
  readonly nameSpan: Span;
}

interface KeyEntry {
  readonly identity: SpeakerIdentity;
  readonly spans: readonly Span[];
}

function copySpan(span: Span): Span {
  return { start: span.start, end: span.end };
}

function frontmatterSchema(): readonly FrontmatterKeySchema[] {
  return [
    { path: [], keys: ['casting'] },
    { path: ['casting'], keys: ['characters', 'groups'] },
    { path: ['casting', 'characters', '[]'], keys: ['name', 'aliases', 'actor'] },
    { path: ['casting', 'groups', '[]'], keys: ['name', 'members'] },
  ];
}

function findEntry(map: YamlMapNode, key: string): YamlEntry | undefined {
  return map.entries.find((entry) => entry.key === key);
}

function nonEmptyStringScalar(node: YamlNode): string | undefined {
  if (node.kind !== 'scalar' || typeof node.value !== 'string' || node.value.length === 0) return undefined;
  return node.value;
}

function invalidField(span: Span, message: string): ServiceDiagnostic {
  return {
    ...copySpan(span),
    source,
    code: 'CAST_INVALID_FIELD',
    severity: 'error',
    message,
  };
}

function parseCharacters(node: YamlNode, diagnostics: ServiceDiagnostic[]): ParsedCharacter[] {
  if (node.kind !== 'seq') {
    diagnostics.push(invalidField(node.span, 'casting.characters 必须是序列。'));
    return [];
  }
  const characters: ParsedCharacter[] = [];
  for (const item of node.items) {
    if (item.kind !== 'map') {
      diagnostics.push(invalidField(item.span, '角色条目必须是映射。'));
      continue;
    }
    const nameEntry = findEntry(item, 'name');
    if (!nameEntry) {
      diagnostics.push(invalidField(item.span, '角色条目缺少 name。'));
      continue;
    }
    const canonicalName = nonEmptyStringScalar(nameEntry.value);
    if (canonicalName === undefined) {
      diagnostics.push(invalidField(nameEntry.value.span, '角色 name 必须是非空字符串。'));
      continue;
    }
    const aliasOccurrences: AliasOccurrence[] = [];
    const aliasesEntry = findEntry(item, 'aliases');
    if (aliasesEntry) {
      if (aliasesEntry.value.kind !== 'seq') {
        diagnostics.push(invalidField(aliasesEntry.value.span, '角色 aliases 必须是字符串序列。'));
      } else {
        for (const aliasNode of aliasesEntry.value.items) {
          const alias = nonEmptyStringScalar(aliasNode);
          if (alias === undefined) {
            diagnostics.push(invalidField(aliasNode.span, '角色别名必须是非空字符串。'));
            continue;
          }
          aliasOccurrences.push({ value: alias, span: copySpan(aliasNode.span) });
        }
      }
    }
    let actor: string | undefined;
    const actorEntry = findEntry(item, 'actor');
    if (actorEntry) {
      if (actorEntry.value.kind === 'scalar' && typeof actorEntry.value.value === 'string') {
        actor = actorEntry.value.value;
      } else {
        diagnostics.push(invalidField(actorEntry.value.span, '角色 actor 必须是字符串。'));
      }
    }
    const nameSpan = copySpan(nameEntry.value.span);
    const identity: SpeakerIdentity = {
      kind: 'character',
      canonicalName,
      aliases: aliasOccurrences.map((occurrence) => occurrence.value),
      ...(actor !== undefined ? { actor } : {}),
      members: [],
      definitionSpan: copySpan(nameSpan),
    };
    characters.push({ identity, nameSpan, aliasOccurrences });
  }
  return characters;
}

function parseGroups(node: YamlNode, diagnostics: ServiceDiagnostic[]): ParsedGroup[] {
  if (node.kind !== 'seq') {
    diagnostics.push(invalidField(node.span, 'casting.groups 必须是序列。'));
    return [];
  }
  const groups: ParsedGroup[] = [];
  for (const item of node.items) {
    if (item.kind !== 'map') {
      diagnostics.push(invalidField(item.span, '组合条目必须是映射。'));
      continue;
    }
    const nameEntry = findEntry(item, 'name');
    if (!nameEntry) {
      diagnostics.push(invalidField(item.span, '组合条目缺少 name。'));
      continue;
    }
    const canonicalName = nonEmptyStringScalar(nameEntry.value);
    if (canonicalName === undefined) {
      diagnostics.push(invalidField(nameEntry.value.span, '组合 name 必须是非空字符串。'));
      continue;
    }
    const members: string[] = [];
    const membersEntry = findEntry(item, 'members');
    if (membersEntry) {
      if (membersEntry.value.kind !== 'seq') {
        diagnostics.push(invalidField(membersEntry.value.span, '组合 members 必须是字符串序列。'));
      } else {
        for (const memberNode of membersEntry.value.items) {
          const member = nonEmptyStringScalar(memberNode);
          if (member === undefined) {
            diagnostics.push(invalidField(memberNode.span, '组合成员必须是非空字符串。'));
            continue;
          }
          members.push(member);
        }
      }
    }
    const nameSpan = copySpan(nameEntry.value.span);
    const identity: SpeakerIdentity = {
      kind: 'group',
      canonicalName,
      aliases: [],
      members,
      definitionSpan: copySpan(nameSpan),
    };
    groups.push({ identity, nameSpan });
  }
  return groups;
}

function candidateLabel(identity: SpeakerIdentity): string {
  return identity.kind === 'group' ? `${identity.canonicalName}（分组）` : identity.canonicalName;
}

function hoverLinesFor(identity: SpeakerIdentity): readonly string[] {
  if (identity.kind === 'group') {
    return [`组合：${identity.canonicalName}`, `组合成员：${identity.members.join('、')}`];
  }
  const lines = [`规范名：${identity.canonicalName}`];
  if (identity.actor !== undefined) lines.push(`演员：${identity.actor}`);
  return lines;
}

function completionDetail(kind: CompletionCandidate['kind'], identity: SpeakerIdentity): string {
  if (identity.kind === 'group') {
    return `分组：${identity.canonicalName} · 成员：${identity.members.join('、')}`;
  }
  const base = kind === 'alias' ? `别名 → ${identity.canonicalName}` : `角色：${identity.canonicalName}`;
  return identity.actor !== undefined ? `${base} · 演员：${identity.actor}` : base;
}

function emptyResult(diagnostics: readonly ServiceDiagnostic[], frontmatterKeys: readonly FrontmatterKeySchema[]): PluginAnalysis {
  return {
    diagnostics,
    completions: [],
    identities: new Map<string, readonly SpeakerIdentity[]>(),
    hoverLines: new Map<string, readonly string[]>(),
    frontmatterKeys,
  };
}

export const castPlugin: EditorPlugin = {
  id: 'cast',
  source,
  analyze(snapshot: Snapshot): PluginAnalysis {
    const frontmatterKeys = frontmatterSchema();
    const frontmatter = snapshot.model.frontmatter;
    const root = frontmatter?.root;
    if (root === undefined || root.kind !== 'map') return emptyResult([], frontmatterKeys);
    const castingEntry = findEntry(root, 'casting');
    if (castingEntry === undefined) return emptyResult([], frontmatterKeys);
    const castingNode = castingEntry.value;
    if (castingNode.kind !== 'map') {
      return emptyResult([invalidField(castingNode.span, 'casting 必须是映射。')], frontmatterKeys);
    }

    const diagnostics: ServiceDiagnostic[] = [];
    const charactersEntry = findEntry(castingNode, 'characters');
    const characters = charactersEntry ? parseCharacters(charactersEntry.value, diagnostics) : [];
    const groupsEntry = findEntry(castingNode, 'groups');
    const groups = groupsEntry ? parseGroups(groupsEntry.value, diagnostics) : [];

    const keyEntries = new Map<string, KeyEntry[]>();
    const register = (identity: SpeakerIdentity, contributions: readonly { key: string; span: Span }[]): void => {
      const spansByKey = new Map<string, Span[]>();
      for (const contribution of contributions) {
        const spans = spansByKey.get(contribution.key);
        if (spans) spans.push(contribution.span);
        else spansByKey.set(contribution.key, [contribution.span]);
      }
      for (const [key, spans] of spansByKey) {
        const entry: KeyEntry = { identity, spans };
        const existing = keyEntries.get(key);
        if (existing) existing.push(entry);
        else keyEntries.set(key, [entry]);
      }
    };
    for (const character of characters) {
      register(character.identity, [
        { key: character.identity.canonicalName, span: character.nameSpan },
        ...character.aliasOccurrences.map((occurrence) => ({ key: occurrence.value, span: occurrence.span })),
      ]);
    }
    for (const group of groups) {
      register(group.identity, [{ key: group.identity.canonicalName, span: group.nameSpan }]);
    }

    const seenDiagnostics = new Set<string>();
    for (const [key, entries] of keyEntries) {
      if (entries.length < 2) continue;
      const candidates = entries.map((entry) => candidateLabel(entry.identity)).join('、');
      const message = `名称“${key}”同时匹配多个身份：${candidates}。`;
      for (const entry of entries) {
        for (const span of entry.spans) {
          const dedupeKey = `${span.start}:${span.end}|CAST_AMBIGUOUS_NAME|${message}`;
          if (seenDiagnostics.has(dedupeKey)) continue;
          seenDiagnostics.add(dedupeKey);
          diagnostics.push({
            ...copySpan(span),
            source,
            code: 'CAST_AMBIGUOUS_NAME',
            severity: 'warning',
            message,
          });
        }
      }
    }

    const identities = new Map<string, readonly SpeakerIdentity[]>();
    const completions: CompletionCandidate[] = [];
    const hoverLines = new Map<string, readonly string[]>();
    for (const [key, entries] of keyEntries) {
      const identitiesForKey = entries.map((entry) => entry.identity);
      identities.set(key, identitiesForKey);
      if (identitiesForKey.length === 1 && identitiesForKey[0]) {
        hoverLines.set(key, hoverLinesFor(identitiesForKey[0]));
      } else {
        hoverLines.set(key, [`候选：${identitiesForKey.map(candidateLabel).join('、')}`]);
      }
      const insertText = escapeCharacterName(key);
      const first = identitiesForKey[0];
      if (insertText === undefined || first === undefined) continue;
      const kind: CompletionCandidate['kind'] =
        first.kind === 'group' ? 'group' : key === first.canonicalName ? 'character' : 'alias';
      let detail = completionDetail(kind, first);
      if (identitiesForKey.length > 1) {
        detail += `（歧义：${identitiesForKey.map(candidateLabel).join('、')}）`;
      }
      completions.push({ name: key, insertText, kind, detail, source });
    }

    return { diagnostics, completions, identities, hoverLines, frontmatterKeys };
  },
};
