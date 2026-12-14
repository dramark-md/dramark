import { EditorView, basicSetup } from 'codemirror';
import { EditorState, Compartment } from '@codemirror/state';
import { autocompletion } from '@codemirror/autocomplete';
import { linter, type Diagnostic } from '@codemirror/lint';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { dramark } from './dramark-config.js';
import { createDramarkCompletionSource } from './dramark-completions.js';
import { imeHandler } from './ime-handler.js';
import { createThemeExtension, onSystemThemeChange } from './theme.js';
import type { ParseViewModel } from '../../../../src/core/index.js';
import type { DraMarkWarning } from '../../../../src/types.js';

const DEMO_TEXT = `---
meta:
  title: Hamlet Demo
  author: Shakespeare
translation:
  enabled: true
casting:
  characters:
    - name: 哈姆雷特
      actor: 演员A
tech:
  mics:
    - id: HM1
      label: Hamlet 主麦
---

# 第一幕

@哈姆雷特
= To be, or not to be
  生存还是毁灭

---

$$
@奥菲莉娅
$我听见风在唱$
$$
`;

let currentViewModel: ParseViewModel | null = null;

function warningsToDiagnostics(warnings: DraMarkWarning[]): Diagnostic[] {
  return warnings.map((w): Diagnostic => {
    return {
      from: 0,
      to: 0,
      severity: 'warning',
      message: `${w.code}: ${w.message}`,
      source: 'DraMark',
    };
  });
}

const themeCompartment = new Compartment();

export type TextChangeCallback = (text: string) => void;

export function createEditor(
  parent: HTMLElement,
  onTextChange: TextChangeCallback,
): EditorView {
  const initialText = localStorage.getItem('dramark-draft') ?? DEMO_TEXT;

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const completionSource = createDramarkCompletionSource(() => currentViewModel);

  const state = EditorState.create({
    doc: initialText,
    extensions: [
      basicSetup,
      dramark(),
      keymap.of([indentWithTab]),
      themeCompartment.of(createThemeExtension()),
      autocompletion({
        override: [completionSource],
      }),
      imeHandler,
      linter((): Diagnostic[] => {
        if (!currentViewModel) return [];
        return warningsToDiagnostics(currentViewModel.warnings);
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            const text = update.state.doc.toString();
            onTextChange(text);
            localStorage.setItem('dramark-draft', text);
          }, 180);
        }
      }),
    ],
  });

  const view = new EditorView({
    state,
    parent,
  });

  onSystemThemeChange((isDark) => {
    view.dispatch({
      effects: themeCompartment.reconfigure(createThemeExtension(isDark)),
    });
  });

  return view;
}

export function reconfigureTheme(view: EditorView, dark: boolean): void {
  view.dispatch({
    effects: themeCompartment.reconfigure(createThemeExtension(dark)),
  });
}

export function setViewModel(vm: ParseViewModel): void {
  currentViewModel = vm;
}

export { DEMO_TEXT };
