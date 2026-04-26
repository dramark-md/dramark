export const STORAGE_KEY = 'dramark-draft';
export const EXPORT_DEFAULT_FILENAME = 'script.dra.md';

let saveTimeout: ReturnType<typeof setTimeout> | null = null;

export function loadDraft(): string | null {
  return localStorage.getItem(STORAGE_KEY);
}

export function saveDraft(text: string): void {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }

  saveTimeout = setTimeout(() => {
    localStorage.setItem(STORAGE_KEY, text);
    saveTimeout = null;
  }, 500);
}

export function downloadFile(text: string, filename: string = EXPORT_DEFAULT_FILENAME): void {
  const blob = new Blob([text], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
