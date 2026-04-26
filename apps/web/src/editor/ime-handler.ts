import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

const replacements: [string, string][] = [
  ['《《', '<<'],
  ['》》', '>>'],
  ['￥￥', '$$'],
  ['【【', '{'],
  ['】】', '}'],
];

export const imeHandler: Extension = EditorView.inputHandler.of((view: EditorView, from: number, to: number, text: string): boolean => {
  if (text.length !== 1 || from !== to) {
    return false;
  }

  const prevChar = view.state.sliceDoc(from - 1, from);
  const pattern = prevChar + text;
  const match = replacements.find((r: [string, string]): boolean => r[0] === pattern);

  if (match) {
    view.dispatch({
      changes: {
        from: from - 1,
        to: from,
        insert: match[1],
      },
      selection: { anchor: from - 1 + match[1].length },
    });
    return true;
  }

  return false;
});
