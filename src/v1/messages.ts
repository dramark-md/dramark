import type { LintIssue } from './lint.js';
import type { Diagnostic } from './types.js';

export type MessageLocale = 'en' | 'zh-CN';

type Issue = Omit<Diagnostic, 'message'> | Omit<LintIssue, 'message'>;
type MessageKey = Issue['code'] | 'UNCLOSED_COMMENT_IN_CUE';

const messages = {
  UNCLOSED_SONG_CONTAINER: {
    en: 'Unclosed song. Check the opening line.',
    'zh-CN': '歌曲未闭合，请检查开启行。',
  },
  NESTED_SONG_CONTAINER: {
    en: 'The previous song is still open. This line is treated as plain text.',
    'zh-CN': '歌曲尚未结束；此行按普通文本保留。',
  },
  UNCLOSED_TECH_CUE: {
    en: 'The multiline cue is missing a closing ^^ line.',
    'zh-CN': '多行 Cue 缺少闭合的 ^^ 行。',
  },
  UNCLOSED_COMMENT_BLOCK: {
    en: 'The block comment is missing a closing %% line.',
    'zh-CN': '块注释缺少闭合的 %% 行。',
  },
  UNCLOSED_COMMENT_IN_CUE: {
    en: 'The block comment inside the cue is missing a closing %% line.',
    'zh-CN': 'Cue 内的块注释缺少闭合的 %% 行。',
  },
  INVALID_CHARACTER_DECLARATION: {
    en: 'Invalid character declaration. The current speakers are unchanged.',
    'zh-CN': '角色声明格式无效，未切换当前角色。',
  },
  UNMATCHED_ACTION: {
    en: 'Unmatched action brace. Escape it or add the matching brace.',
    'zh-CN': '动作括号未配对，请转义字面括号或补上对应括号。',
  },
  NESTED_ACTION: {
    en: 'Possible nested action. The first unescaped } ends the action.',
    'zh-CN': '动作括号疑似嵌套，动作按第一个未转义的 } 闭合。',
  },
  NESTED_MODE: {
    en: 'Check for unintended nesting of sung and spoken text.',
    'zh-CN': '检查是否意外嵌套了演唱与念白标记。',
  },
  ARITHMETIC_PLUS: {
    en: 'Escape the plus signs to keep them in the expression.',
    'zh-CN': '若要保留算式中的加号，可将其转义。',
  },
  REDUNDANT_MODE: {
    en: 'The inline markers match the default delivery. Consider removing them.',
    'zh-CN': '行内唱念标记与所在段落的默认模式相同，可考虑移除。',
  },
} satisfies Record<MessageKey, Record<MessageLocale, string>>;

export function resolveMessageLocale(locale?: string): MessageLocale {
  return locale && /^zh(?:$|[-_](?:cn|sg|hans)(?:$|[-_]))/i.test(locale) ? 'zh-CN' : 'en';
}

function messageKey(issue: Issue): MessageKey {
  return issue.code === 'UNCLOSED_COMMENT_BLOCK' && issue.context === 'cue'
    ? 'UNCLOSED_COMMENT_IN_CUE'
    : issue.code;
}

export function formatDiagnosticMessage(issue: Diagnostic | LintIssue, locale: string): string {
  return messages[messageKey(issue)][resolveMessageLocale(locale)];
}

export function withMessage<T extends Issue>(issue: T): T & { message: string } {
  return { ...issue, message: messages[messageKey(issue)]['zh-CN'] };
}
