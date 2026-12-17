import { strict as assert } from 'node:assert';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { testGeneratedClosers } from './generatedClosers.host.js';

async function waitFor(check: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() >= deadline) assert.fail(message);
    await delay(20);
  }
}

async function expectEditorState(
  editor: vscode.TextEditor,
  text: string,
  offset: number,
  message: string,
): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (editor.document.getText() === text &&
        editor.document.offsetAt(editor.selection.active) === offset) return;
    await delay(20);
  }
  assert.deepEqual(
    {
      text: editor.document.getText(),
      offset: editor.document.offsetAt(editor.selection.active),
    },
    { text, offset },
    message,
  );
}

async function setEditorState(
  editor: vscode.TextEditor,
  text: string,
  offset: number,
  message: string,
): Promise<void> {
  const { document } = editor;
  if (document.getText() !== text) {
    const all = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
    assert.ok(await editor.edit((edit) => edit.replace(all, text)), message);
  }
  const position = document.positionAt(offset);
  editor.selection = new vscode.Selection(position, position);
  await expectEditorState(editor, text, offset, message);
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension('dramark.dramark-rc1');
  assert.ok(extension);
  await extension.activate();
  const type = (text: string): Thenable<unknown> => vscode.commands.executeCommand('type', { text });
  const backspace = (): Thenable<unknown> => vscode.commands.executeCommand('deleteLeft');
  const title = '$$ 归航';
  for (const scenario of ['group', 'separate-space', 'old', 'move', 'move-marker']) {
    const initial = scenario === 'old' ? title : '';
    const document = await vscode.workspace.openTextDocument({ language: 'dramark', content: initial });
    const editor = await vscode.window.showTextDocument(document, { preview: false });
    try {
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      const end = document.positionAt(initial.length);
      editor.selection = new vscode.Selection(end, end);
      await waitFor(() => editor.selection.active.isEqual(end), scenario);
      if (scenario !== 'old') {
        await type('$');
        await type('$');
        if (scenario === 'separate-space') {
          await type(' ');
          await type('归航');
        } else if (scenario !== 'move-marker') {
          await type(' 归航');
        }
      }
      const opening = scenario === 'move-marker' ? '$$' : title;
      assert.equal(document.getText(), opening, scenario);
      const unclosed = (): boolean => vscode.languages.getDiagnostics(document.uri)
        .some((diagnostic) => diagnostic.code === 'UNCLOSED_SONG_CONTAINER');
      if (scenario !== 'group') {
        await waitFor(unclosed, scenario);
        await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      }
      await expectEditorState(editor, opening, opening.length, scenario);
      if (scenario.startsWith('move')) {
        await vscode.commands.executeCommand('cursorLeft');
        await vscode.commands.executeCommand('cursorRight');
      }
      await type('\n');
      const paired = scenario === 'group' || scenario === 'separate-space';
      const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
      const expected = opening + eol + (paired ? eol + '$$' : '');
      await expectEditorState(editor, expected, opening.length + eol.length, scenario);
      if (paired) await waitFor(() => !unclosed(), scenario);
      else await delay(150);
      assert.equal(document.getText(), expected, scenario);
      assert.equal(editor.selection.active.character, 0, scenario);
    } finally {
      if (vscode.window.activeTextEditor === editor) {
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
      }
    }
  }
  for (const marker of ['$$', '++', '^^', '%%']) {
    const prefix = marker === '++' ? '$$ 归航\n' : '';
    const opening = marker === '$$' ? title : marker;
    const document = await vscode.workspace.openTextDocument({ language: 'dramark', content: prefix });
    const editor = await vscode.window.showTextDocument(document, { preview: false });
    try {
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
      const base = document.getText();
      for (const next of [marker.charAt(0), marker, '甲']) {
        const label = JSON.stringify([marker, next]);
        const results: Array<[string, number]> = [];
        for (const fresh of [false, true]) {
          const initial = base + (fresh ? '' : opening);
          const all = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
          assert.ok(await editor.edit((edit) => edit.replace(all, initial)));
          const end = document.positionAt(initial.length);
          editor.selection = new vscode.Selection(end, end);
          await waitFor(() => editor.selection.active.isEqual(end), label);
          if (fresh) {
            for (const character of opening) await type(character);
          }
          assert.equal(document.getText(), base + opening, label);
          await Promise.all(['\n', ...next].map(type));
          await delay(250);
          const text = document.getText();
          assert.ok(text.startsWith(base + opening + eol + next), label);
          results.push([text, document.offsetAt(editor.selection.active)]);
        }
        assert.deepEqual(results[1], results[0], label);
      }
    } finally {
      if (vscode.window.activeTextEditor === editor) {
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
      }
    }
  }
  for (const [open, close] of [
    ['$', '$'],
    ['+', '+'],
    ['^', '^'],
    ['[', ']'],
    ['{', '}'],
  ] as const) {
    const label = JSON.stringify([open, close]);
    const document = await vscode.workspace.openTextDocument({ language: 'dramark', content: '' });
    const editor = await vscode.window.showTextDocument(document, { preview: false });
    try {
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');

      await setEditorState(editor, '甲', 1, `${label}: auto start`);
      await type(open);
      await expectEditorState(editor, `甲${open}${close}`, 2, `${label}: auto closer`);
      await type('乙');
      await expectEditorState(editor, `甲${open}乙${close}`, 3, `${label}: auto inside`);
      await type(close);
      await expectEditorState(editor, `甲${open}乙${close}`, 4, `${label}: auto overtype`);

      await setEditorState(editor, '甲', 1, `${label}: auto backspace start`);
      await type(open);
      await expectEditorState(editor, `甲${open}${close}`, 2, `${label}: auto backspace pair`);
      await type('乙');
      await expectEditorState(editor, `甲${open}乙${close}`, 3, `${label}: auto backspace inside`);
      await backspace();
      await expectEditorState(editor, `甲${open}${close}`, 2, `${label}: auto backspace content`);
      await backspace();
      await expectEditorState(editor, '甲', 1, `${label}: auto backspace closer`);

      await setEditorState(editor, `甲${close}`, 1, `${label}: existing start`);
      await type(open);
      await expectEditorState(editor, `甲${open}${close}`, 2, `${label}: existing closer`);
      await type('乙');
      await expectEditorState(editor, `甲${open}乙${close}`, 3, `${label}: existing inside`);
      await backspace();
      await expectEditorState(editor, `甲${open}${close}`, 2, `${label}: existing backspace content`);
      await backspace();
      await expectEditorState(editor, `甲${close}`, 1, `${label}: existing preserved`);

      await setEditorState(editor, `甲${open}乙${close}`, 3, `${label}: original text`);
      await type(close);
      await expectEditorState(editor, `甲${open}乙${close}${close}`, 4, `${label}: original closer preserved`);
    } finally {
      if (vscode.window.activeTextEditor === editor) {
        await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
      }
    }
  }
  await testGeneratedClosers();
}
