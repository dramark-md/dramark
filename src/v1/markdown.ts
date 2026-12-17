import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';

export function markdownRoot(source: string): Root {
  return fromMarkdown(source.startsWith('\ufeff') ? '\ufeff' + source : source);
}
