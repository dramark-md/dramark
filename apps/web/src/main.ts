import { DocumentEngine } from '../../core/document-engine.js';
import type { DocumentSnapshot } from '../../core/protocol.js';
import { createEditor, setViewModel, reconfigureTheme, DEMO_TEXT } from './editor/index.js';
import { createPreviewPanel } from './preview/index.js';
import { downloadFile } from './persistence.js';
import type { PreviewConfig } from '../../core/index.js';
import './styles/layout.css';

const editorPanel = document.getElementById('editor-panel') as HTMLElement;
const previewPanel = document.getElementById('preview-panel') as HTMLElement;

if (!editorPanel || !previewPanel) {
  throw new Error('Missing #editor-panel or #preview-panel in HTML');
}

const engine = new DocumentEngine({ debounceMs: 180 });

let currentConfig: PreviewConfig = {
  showTechCues: true,
  showComments: true,
  translationMode: 'bilingual',
  translationLayout: 'side-by-side',
  theme: 'auto',
};

let latestSnapshot: DocumentSnapshot | null = null;

function resolveEditorDark(config: PreviewConfig): boolean {
  if (config.theme === 'dark') return true;
  if (config.theme === 'light' || config.theme === 'print') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const preview = createPreviewPanel(previewPanel, (config: PreviewConfig) => {
  currentConfig = config;
  reconfigureTheme(editorView, resolveEditorDark(config));
  if (latestSnapshot) {
    preview.update(latestSnapshot, currentConfig);
  }
});

engine.subscribe((snapshot: DocumentSnapshot) => {
  latestSnapshot = snapshot;
  setViewModel(snapshot.viewModel);
  preview.update(snapshot, currentConfig);
});

const editorView = createEditor(editorPanel, (text: string) => {
  engine.updateDocument('dramark://editor/current', text);
});

engine.openDocument('dramark://editor/current', localStorage.getItem('dramark-draft') ?? DEMO_TEXT);

const downloadBtn = document.createElement('button');
downloadBtn.textContent = '⬇ Download .dra.md';
downloadBtn.className = 'download-btn';
downloadBtn.addEventListener('click', () => {
  const text = editorView.state.doc.toString();
  downloadFile(text);
});

const toolbar = document.createElement('div');
toolbar.className = 'toolbar';
toolbar.appendChild(downloadBtn);

const header = document.createElement('header');
header.className = 'app-header';
const title = document.createElement('h1');
title.textContent = 'DraMark Editor';
header.appendChild(title);
header.appendChild(toolbar);

const app = document.getElementById('app') as HTMLElement;
const panels = app.querySelector('.panels') as HTMLElement;
app.insertBefore(header, panels);

const mobileToggle = document.createElement('div');
mobileToggle.className = 'mobile-toggle';
const editorTab = document.createElement('button');
editorTab.textContent = 'Editor';
editorTab.className = 'tab active';
const previewTab = document.createElement('button');
previewTab.textContent = 'Preview';
previewTab.className = 'tab';

editorTab.addEventListener('click', () => {
  editorPanel.classList.add('active');
  previewPanel.classList.remove('active');
  editorTab.classList.add('active');
  previewTab.classList.remove('active');
});

previewTab.addEventListener('click', () => {
  previewPanel.classList.add('active');
  editorPanel.classList.remove('active');
  previewTab.classList.add('active');
  editorTab.classList.remove('active');
});

mobileToggle.appendChild(editorTab);
mobileToggle.appendChild(previewTab);
app.insertBefore(mobileToggle, panels);
