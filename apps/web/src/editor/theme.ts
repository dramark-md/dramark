import { EditorView } from '@codemirror/view';
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import type { Extension } from '@codemirror/state';

const lightColors = {
  bg: '#ffffff',
  gutterBg: '#faf9f5',
  gutterText: '#8a8a80',
  gutterActiveText: '#1f241d',
  selection: '#d7efe8',
  cursor: '#0f6c5b',
  activeLine: '#f5f4ee',
  panelBg: '#fffcf2',
  border: '#dad3bf',
  text: '#1f241d',
};

const darkColors = {
  bg: '#1e1a14',
  gutterBg: '#211d16',
  gutterText: '#6a6050',
  gutterActiveText: '#e8e4dc',
  selection: '#2a4a40',
  cursor: '#c4a86a',
  activeLine: '#252018',
  panelBg: '#1a1610',
  border: '#3a342a',
  text: '#e8e4dc',
};

const editorThemeLight = EditorView.theme({
  '&': { backgroundColor: lightColors.bg, color: lightColors.text },
  '.cm-content': { color: lightColors.text, caretColor: lightColors.cursor },
  '.cm-cursor': { borderLeftColor: lightColors.cursor },
  '.cm-activeLine': { backgroundColor: lightColors.activeLine },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: lightColors.selection + ' !important',
  },
  '.cm-gutters': {
    backgroundColor: lightColors.gutterBg,
    color: lightColors.gutterText,
    borderRight: `1px solid ${lightColors.border}`,
  },
  '.cm-activeLineGutter': { backgroundColor: lightColors.activeLine, color: lightColors.gutterActiveText },
  '.cm-line': { padding: '0 4px' },
}, { dark: false });

const editorThemeDark = EditorView.theme({
  '&': { backgroundColor: darkColors.bg, color: darkColors.text },
  '.cm-content': { color: darkColors.text, caretColor: darkColors.cursor },
  '.cm-cursor': { borderLeftColor: darkColors.cursor },
  '.cm-activeLine': { backgroundColor: darkColors.activeLine },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: darkColors.selection + ' !important',
  },
  '.cm-gutters': {
    backgroundColor: darkColors.gutterBg,
    color: darkColors.gutterText,
    borderRight: `1px solid ${darkColors.border}`,
  },
  '.cm-activeLineGutter': { backgroundColor: darkColors.activeLine, color: darkColors.gutterActiveText },
  '.cm-line': { padding: '0 4px' },
}, { dark: true });

const highlightLight = HighlightStyle.define([
  { tag: tags.keyword, color: '#0f6c5b', fontWeight: '600' },
  { tag: tags.name, color: '#b45309', fontWeight: '600' },
  { tag: tags.string, color: '#a11' },
  { tag: tags.comment, color: '#6b7280', fontStyle: 'italic' },
  { tag: tags.atom, color: '#7c3aed' },
  { tag: tags.operator, color: '#6b7280', fontStyle: 'italic' },
  { tag: tags.meta, color: '#6b7280' },
  { tag: tags.heading1, color: '#1f241d', fontWeight: '700', fontSize: '1.4em' },
  { tag: tags.heading2, color: '#1f241d', fontWeight: '700', fontSize: '1.2em' },
  { tag: tags.heading3, color: '#1f241d', fontWeight: '600', fontSize: '1.1em' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
]);

const highlightDark = HighlightStyle.define([
  { tag: tags.keyword, color: '#6cc4a8', fontWeight: '600' },
  { tag: tags.name, color: '#e8a849', fontWeight: '600' },
  { tag: tags.string, color: '#e87474' },
  { tag: tags.comment, color: '#7a7060', fontStyle: 'italic' },
  { tag: tags.atom, color: '#a78bfa' },
  { tag: tags.operator, color: '#7a7060', fontStyle: 'italic' },
  { tag: tags.meta, color: '#7a7060' },
  { tag: tags.heading1, color: '#e8e4dc', fontWeight: '700', fontSize: '1.4em' },
  { tag: tags.heading2, color: '#e8e4dc', fontWeight: '700', fontSize: '1.2em' },
  { tag: tags.heading3, color: '#e8e4dc', fontWeight: '600', fontSize: '1.1em' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
]);

const themeLight = [
  editorThemeLight,
  syntaxHighlighting(highlightLight),
];

const themeDark = [
  editorThemeDark,
  syntaxHighlighting(highlightDark),
];

const mql = typeof window !== 'undefined'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function isSystemDark(): boolean {
  return mql ? mql.matches : false;
}

export function getEditorTheme(dark: boolean = isSystemDark()) {
  return dark ? themeDark : themeLight;
}

export function createThemeExtension(dark?: boolean): Extension[] {
  return getEditorTheme(dark);
}

export function onSystemThemeChange(callback: (isDark: boolean) => void): () => void {
  if (!mql) return () => {};
  const handler = (e: MediaQueryListEvent) => callback(e.matches);
  mql.addEventListener('change', handler);
  return () => mql.removeEventListener('change', handler);
}
