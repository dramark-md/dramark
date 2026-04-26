import { LanguageSupport } from '@codemirror/language';
import { dramarkLanguage } from './dramark-language.js';
import { keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';

const closeBracketsList = [
  { open: '{', close: '}' },
  { open: '[', close: ']' },
  { open: '(', close: ')' },
  { open: '<<<', close: '>>>' },
  { open: '<<', close: '>>' },
  { open: '｛', close: '｝' },
  { open: '$$', close: '$$' },
];

const closeBrackets = ({ state, dispatch }: any) => {
  if (state.readOnly) return false;
  const changes = state.changeByRange((range: any) => {
    const line = state.doc.lineAt(range.head);
    const before = line.text.slice(0, range.head - line.from);
    for (const { open, close } of closeBracketsList) {
      if (before.endsWith(open)) {
        return {
          range: EditorState.selectionRange(range.head + close.length),
          changes: { from: range.head, insert: close },
        };
      }
    }
    return { range };
  });
  if (changes.changes.empty) return false;
  dispatch(state.update(changes, { scrollIntoView: true, userEvent: 'input.type' }));
  return true;
};

export function dramarkConfig() {
  return [
    keymap.of([
      {
        key: 'Enter',
        run: closeBrackets,
      },
    ]),
    dramarkLanguage.data.of({
      commentTokens: {
        line: '%',
        block: { open: '%%', close: '%%' },
      },
      indentOnInput: /^\s*[}\]｝]$|^\s*>>>$|^\s*\$\$$|^\s*%%$/,
    }),
  ];
}

export function dramark() {
  return new LanguageSupport(dramarkLanguage, dramarkConfig());
}
