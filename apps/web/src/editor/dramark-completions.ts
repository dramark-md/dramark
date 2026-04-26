import type { CompletionContext as CMCompletionContext, CompletionResult, Completion } from '@codemirror/autocomplete';
import type { ParseViewModel } from '../../../../src/core/index.js';
import { resolveCompletionContext, collectCompletions } from '../../../core/completions.js';
import type { CompletionItem } from '../../../core/completions.js';

export function createDramarkCompletionSource(
  getViewModel: () => ParseViewModel | null
): (context: CMCompletionContext) => CompletionResult | null {
  return (context: CMCompletionContext): CompletionResult | null => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos);
    const linePrefix = line.text.slice(0, pos - line.from);

    const draContext = resolveCompletionContext(linePrefix);
    if (draContext.trigger === 'none') {
      return null;
    }

    const viewModel = getViewModel();
    if (!viewModel) {
      return null;
    }

    const items = collectCompletions(viewModel, draContext);
    if (items.length === 0) {
      return null;
    }

    const options: Completion[] = items.map((item: CompletionItem) => ({
      label: item.label,
      detail: item.detail,
      apply: item.insertText,
      type: item.kind === 'character' ? 'variable' : item.kind === 'tech-cue' ? 'constant' : 'snippet',
    }));

    let from = pos;
    if (draContext.trigger === '@') {
      const lastAt = linePrefix.lastIndexOf('@');
      from = line.from + lastAt + 1;
    } else if (draContext.trigger === '<<') {
      const lastCue = linePrefix.lastIndexOf('<<');
      from = line.from + lastCue + 2;
    }

    return {
      from,
      options,
    };
  };
}
