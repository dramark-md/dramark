import { strict as assert } from 'node:assert';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';

export async function testGeneratedClosers(): Promise<void> {
  const document = await vscode.workspace.openTextDocument({ language: 'dramark', content: '' });
  let editor = await vscode.window.showTextDocument(document, { preview: false });
  const command = (name: string): Thenable<unknown> => vscode.commands.executeCommand(name);
  const type = async (keys: string): Promise<void> => {
    await command('workbench.action.focusActiveEditorGroup');
    for (const text of keys) await vscode.commands.executeCommand('type', { text });
  };
  const setup = async (marked: string, crlf = false): Promise<void> => {
    await command('workbench.action.focusActiveEditorGroup');
    const all = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
    assert.ok(await editor.edit((edit) => {
      edit.replace(all, marked.replace('|', ''));
      edit.setEndOfLine(crlf ? vscode.EndOfLine.CRLF : vscode.EndOfLine.LF);
    }));
    const target = document.positionAt(marked.indexOf('|'));
    editor.selection = new vscode.Selection(target, target);
    await delay(50);
  };
  const check = async (marked: string): Promise<void> => {
    const actual = (): string => {
      const source = document.getText();
      const offset = document.offsetAt(editor.selection.active);
      return source.slice(0, offset) + '|' + source.slice(offset);
    };
    const deadline = Date.now() + 3000;
    while (actual() !== marked && Date.now() < deadline) await delay(15);
    await delay(80);
    assert.equal(actual(), marked);
  };
  try {
    for (const marker of ['$$', '++', '^^', '%%']) {
      const prefix = marker === '++' ? '$$ 曲\n' : '';
      const opening = marker === '$$' ? '$$ 归航' : marker;
      const start = prefix + opening + '\n';
      await setup(prefix + '|');
      await type(opening + '\n');
      await check(start + '|\n' + marker);
      await type(marker[0]);
      await delay(50);
      const partial = document.getText();
      assert.ok(partial === start + marker[0] + '\n' + marker ||
        (marker !== '%%' && partial === start + marker + '\n' + marker), partial);
      assert.equal(editor.selection.active.character, 1);
      await type(marker[1] + '\n');
      await check(start + marker + '\n|');

      await setup(start + '|\n' + marker);
      await type(marker + '\n');
      await check(start + marker + '\n|\n' + marker);
    }

    await setup('|', true);
    await type('$$ 歌\n');
    await check('$$ 歌\r\n|\r\n$$');
    await type('🌊\n++\n');
    await check('$$ 歌\r\n🌊\r\n++\r\n|\r\n++\r\n$$');
    await type('白\n++\n');
    await check('$$ 歌\r\n🌊\r\n++\r\n白\r\n++\r\n|\r\n$$');
    await type('$$\n');
    await check('$$ 歌\r\n🌊\r\n++\r\n白\r\n++\r\n$$\r\n|');

    for (const action of ['move', 'undo', 'replace', 'switch', 'selection']) {
      await setup('|');
      await type('$$\n');
      await check('$$\n|\n$$');
      if (action === 'move') {
        await command('cursorUp');
        await command('cursorDown');
      } else if (action === 'undo') {
        await command('undo');
        await check('$$\n|');
        await command('redo');
      } else if (action === 'replace') {
        assert.ok(await editor.edit((edit) => edit.replace(document.lineAt(2).range, '$$')));
      } else if (action === 'switch') {
        const other = await vscode.workspace.openTextDocument({ language: 'dramark', content: '' });
        await vscode.window.showTextDocument(other, { preview: false });
        await command('workbench.action.revertAndCloseActiveEditor');
        editor = await vscode.window.showTextDocument(document);
      } else {
        editor.selections = [editor.selection, new vscode.Selection(0, 0, 0, 0)];
        await delay(50);
      }
      editor.selection = new vscode.Selection(1, 0, 1, 0);
      await check('$$\n|\n$$');
      await type('$$\n');
      await check('$$\n$$\n|\n$$');
    }

    await setup('|');
    await type('$$\n');
    await check('$$\n|\n$$');
    await type('$唱$\n');
    await check('$$\n$唱$\n|\n$$');
    assert.ok(await editor.edit((edit) => edit.insert(editor.selection.active, '$$\n')));
    await check('$$\n$唱$\n$$\n|\n$$');

    await setup('|');
    await type('+ ');
    await check('+ |');
    await setup('+|+');
    await type(' ');
    await check('+ |+');
    await setup('|');
    assert.ok(await editor.edit((edit) => edit.insert(editor.selection.active, '++')));
    await command('cursorLeft');
    await type(' ');
    await check('+ |+');
  } finally {
    if (vscode.window.activeTextEditor === editor) await command('workbench.action.revertAndCloseActiveEditor');
  }
}
