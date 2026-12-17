import * as vscode from 'vscode';
import type { ServiceApi } from '../contracts.js';
import {
  enterBlockCloser,
  isMarkerOvertype,
  mapGeneratedCloser,
  newOpeningMarker,
  openingMarkerPrefix,
  replacesGeneratedCloser,
  type BlockMarker,
  type GeneratedCloser,
} from '../service/pairing.js';

interface BlockDraft {
  readonly line: number;
  readonly lineStart: number;
  readonly length: number;
  readonly marker: BlockMarker;
  readonly version: number;
  readonly sessionToken: number;
  readonly lastColumn: number;
}

export function registerPairing(service: ServiceApi): vscode.Disposable {
  let plusPair: { version: number; line: number; confirmed: boolean } | undefined;
  let blockDraft: BlockDraft | undefined;
  let generated = new Map<BlockMarker, GeneratedCloser>();
  let owner: vscode.TextEditor | undefined;

  function clearPairing(): void {
    plusPair = undefined;
    blockDraft = undefined;
    generated = new Map();
    owner = undefined;
  }

  return vscode.Disposable.from(
    vscode.workspace.onDidCloseTextDocument((document) => {
      if (owner?.document === document) clearPairing();
    }),
    vscode.window.onDidChangeActiveTextEditor(clearPairing),
    vscode.window.onDidChangeTextEditorSelection(({ textEditor, selections, kind }) => {
      if (owner !== textEditor) return;
      if (generated.size) {
        const selection = selections[0];
        const offset = selections.length === 1 && selection?.isEmpty
          ? textEditor.document.offsetAt(selection.active) : -1;
        for (const [marker, closer] of generated) {
          if (offset < closer.body || offset > closer.boundary) generated.delete(marker);
        }
      }
      if (plusPair) {
        const { selection } = textEditor;
        if (kind !== vscode.TextEditorSelectionChangeKind.Keyboard || selections.length !== 1 ||
            !selection.isEmpty || selection.active.line !== plusPair.line ||
            selection.active.character !== 1) plusPair = undefined;
        else plusPair.confirmed = true;
      }
      if (blockDraft) {
        const selection = selections[0];
        if (selections.length !== 1 || !selection?.isEmpty || selection.active.line !== blockDraft.line ||
            kind === vscode.TextEditorSelectionChangeKind.Mouse) {
          blockDraft = undefined;
          return;
        }
        const { character } = selection.active;
        const atEnd = character === blockDraft.length;
        const withinPair = blockDraft.length === 2 && character === 1 && blockDraft.lastColumn === 0;
        const catchingUp = kind === undefined && character > blockDraft.lastColumn && character < blockDraft.length;
        if (atEnd || withinPair || catchingUp) {
          blockDraft = { ...blockDraft, lastColumn: character };
        } else {
          blockDraft = undefined;
        }
      }
    }),
    vscode.workspace.onDidChangeTextDocument(async ({ document, contentChanges, reason }) => {
      const uri = document.uri.toString();
      const editor = vscode.window.activeTextEditor;
      if (editor?.document !== document) {
        if (owner?.document === document) clearPairing();
        return;
      }
      if (contentChanges.length === 0) return;
      if (owner !== editor) {
        clearPairing();
        owner = editor;
      }

      const previousPlus = plusPair;
      const previousDraft = blockDraft;
      plusPair = undefined;
      blockDraft = undefined;

      if (document.languageId !== 'dramark' || reason !== undefined ||
          editor.selections.length !== 1 || !editor.selection.isEmpty || contentChanges.length !== 1) {
        generated.clear();
        return;
      }

      const { version } = document;
      const single = contentChanges[0];
      for (const [marker, closer] of generated) {
        const mapped = mapGeneratedCloser(closer, version, single);
        if (mapped) generated.set(marker, mapped);
        else generated.delete(marker);
      }

      if (single.range.isEmpty && single.range.start.isEqual(editor.selection.active)) {
        const { range, text } = single;
        const { line, character } = range.start;
        const lineText = document.lineAt(line).text;
        if (text === '++' && character === 0 && lineText === '++') {
          plusPair = { version, line, confirmed: false };
        } else if (text === ' ' && previousPlus?.confirmed && previousPlus.line === line &&
            previousPlus.version + 1 === version && character === 1 && lineText === '+ +') {
          await editor.edit((edit) => edit.delete(new vscode.Range(line, 2, line, 3)), {
            undoStopBefore: false,
            undoStopAfter: true,
          });
          return;
        }
      }

      if (previousDraft) {
        if (previousDraft.version + 1 !== version || single.range.start.line !== previousDraft.line) return;
        const { length, marker } = previousDraft;
        const column = single.range.start.character;
        if (length === 2 && isMarkerOvertype(
          marker, document.lineAt(previousDraft.line).text, column, single.rangeLength, single.text,
        )) {
          blockDraft = { ...previousDraft, version };
          return;
        }
        if (!single.range.isEmpty || column !== length) return;
        if (!/[\r\n]/.test(single.text)) {
          const lineText = document.lineAt(previousDraft.line).text;
          if (openingMarkerPrefix(lineText) !== marker) return;
          blockDraft = { ...previousDraft, version, length: lineText.length };
          return;
        }
        if (single.text !== '\n' && single.text !== '\r\n') return;
        const { range, text } = single;
        if (length < 2) return;
        const line = range.start.line;
        if (line + 1 >= document.lineCount || !document.lineAt(line + 1).range.isEmpty) return;
        const currentSource = document.getText();
        if (service.getSessionToken(uri) !== previousDraft.sessionToken ||
            !service.isCurrent({ uri, version, source: currentSource })) return;
        const lineText = document.lineAt(line).text;
        const body = single.rangeOffset + text.length;
        const tracked = generated.get(marker);
        if (tracked && tracked.boundary === body && lineText === marker) {
          generated.delete(marker);
          if (replacesGeneratedCloser(currentSource, tracked, previousDraft.lineStart, text)) {
            const end = body + text.length + marker.length;
            const duplicate = new vscode.Range(document.positionAt(body), document.positionAt(end));
            await editor.edit((edit) => edit.delete(duplicate), { undoStopBefore: false, undoStopAfter: true });
          }
          return;
        }
        const closer = enterBlockCloser(
          currentSource.slice(0, previousDraft.lineStart) + currentSource.slice(body),
          currentSource,
          previousDraft.lineStart,
          lineText,
          text,
        );
        if (!closer || vscode.window.activeTextEditor !== editor || editor.document !== document ||
            document.version !== version) return;
        const snippet = new vscode.SnippetString().appendTabstop(0).appendText(text + closer);
        const active = generated;
        const inserted = await editor.insertSnippet(snippet, new vscode.Position(line + 1, 0));
        if (inserted && generated === active && vscode.window.activeTextEditor === editor &&
            !document.isClosed && document.version === version + 1 &&
            service.getSessionToken(uri) === previousDraft.sessionToken &&
            line + 2 < document.lineCount && document.lineAt(line + 1).range.isEmpty &&
            document.lineAt(line + 2).text === closer) {
          generated.set(closer, {
            marker: closer, opening: previousDraft.lineStart, body, boundary: body, version: document.version,
          });
        }
        return;
      }

      if (!single.range.isEmpty || single.range.start.character !== 0) return;
      const { line, character } = single.range.start;
      const lineStart = single.rangeOffset;
      const marker = newOpeningMarker(document.lineAt(line).text, single.text, character);
      if (marker === undefined) return;
      const sessionToken = service.getSessionToken(uri);
      if (sessionToken === undefined) return;
      blockDraft = {
        line,
        lineStart,
        length: single.text.length,
        marker,
        version,
        sessionToken,
        lastColumn: 0,
      };
    }),
  );
}
