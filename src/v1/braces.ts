const OPEN_ASCII = 0;
const CLOSE_ASCII = 1;
const OPEN_WIDE = 2;
const CLOSE_WIDE = 3;

type BraceKind =
  | typeof OPEN_ASCII
  | typeof CLOSE_ASCII
  | typeof OPEN_WIDE
  | typeof CLOSE_WIDE;

interface BraceToken {
  at: number;
  kind: BraceKind;
}

export interface BraceIssue {
  start: number;
  end: number;
  severity: 'warning' | 'hint';
  code: 'UNMATCHED_ACTION' | 'MISMATCHED_ACTION' | 'NESTED_ACTION';
}

function isOpen(kind: BraceKind): boolean {
  return kind === OPEN_ASCII || kind === OPEN_WIDE;
}

export function lintBraces(text: string, offset: number): BraceIssue[] {
  const tokens: BraceToken[] = [];
  let slashes = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 92) {
      slashes++;
      continue;
    }

    let kind: BraceKind | null = null;
    if (code === 123) kind = OPEN_ASCII;
    else if (code === 125) kind = CLOSE_ASCII;
    else if (code === 65371) kind = OPEN_WIDE;
    else if (code === 65373) kind = CLOSE_WIDE;

    if (slashes % 2 === 0 && kind !== null) {
      tokens.push({ at: i, kind });
    }
    slashes = 0;
  }

  const count = tokens.length;
  if (count === 0) return [];

  const nextAscii = new Int32Array(count + 1);
  const nextWide = new Int32Array(count + 1);
  nextAscii[count] = count;
  nextWide[count] = count;

  for (let i = count - 1; i >= 0; i--) {
    const kind = tokens[i].kind;
    nextAscii[i] = kind === CLOSE_ASCII ? i : nextAscii[i + 1];
    nextWide[i] = kind === CLOSE_WIDE ? i : nextWide[i + 1];
  }

  const intended = new Int32Array(count).fill(-1);
  const alive = new Uint8Array(count);
  const stack: number[] = [];
  const asciiOpeners: number[] = [];
  const wideOpeners: number[] = [];

  for (let i = 0; i < count; i++) {
    const kind = tokens[i].kind;
    if (isOpen(kind)) {
      stack.push(i);
      alive[i] = 1;
      if (kind === OPEN_ASCII) asciiOpeners.push(i);
      else wideOpeners.push(i);
      continue;
    }

    const wanted = kind === CLOSE_ASCII ? OPEN_ASCII : OPEN_WIDE;
    const typed = wanted === OPEN_ASCII ? asciiOpeners : wideOpeners;
    while (typed.length > 0 && alive[typed[typed.length - 1]] === 0) {
      typed.pop();
    }

    const candidate = typed[typed.length - 1];
    if (candidate === undefined) continue;

    intended[candidate] = i;
    typed.pop();
    for (;;) {
      const removed = stack.pop();
      if (removed === undefined) break;
      alive[removed] = 0;
      if (removed === candidate) break;
    }
  }

  const issues: Array<BraceIssue | null> = new Array<BraceIssue | null>(count).fill(null);
  const unresolved: number[] = [];
  let index = 0;

  while (index < count) {
    const kind = tokens[index].kind;
    if (isOpen(kind)) {
      const close = kind === OPEN_ASCII ? nextAscii[index + 1] : nextWide[index + 1];
      if (close < count) {
        let nested = false;
        for (let j = index + 1; j < close; j++) {
          if (isOpen(tokens[j].kind)) {
            nested = true;
            break;
          }
        }

        if (nested) {
          const endToken = intended[index] > close ? intended[index] : close;
          issues[index] = {
            start: offset + tokens[index].at,
            end: offset + tokens[endToken].at + 1,
            severity: 'hint',
            code: 'NESTED_ACTION',
          };
          index = endToken + 1;
        } else {
          index = close + 1;
        }
        continue;
      }
    }

    unresolved.push(index);
    index++;
  }

  const pending: number[] = [];

  for (const tokenIndex of unresolved) {
    const kind = tokens[tokenIndex].kind;
    if (isOpen(kind)) {
      pending.push(tokenIndex);
      continue;
    }

    const needed = kind === CLOSE_ASCII ? OPEN_WIDE : OPEN_ASCII;
    const opener = pending[pending.length - 1];
    if (opener !== undefined && tokens[opener].kind === needed) {
      pending.pop();
      issues[opener] = {
        start: offset + tokens[opener].at,
        end: offset + tokens[tokenIndex].at + 1,
        severity: 'hint',
        code: 'MISMATCHED_ACTION',
      };
    } else {
      const at = offset + tokens[tokenIndex].at;
      issues[tokenIndex] = {
        start: at,
        end: at + 1,
        severity: 'warning',
        code: 'UNMATCHED_ACTION',
      };
    }
  }

  for (const opener of pending) {
    const at = offset + tokens[opener].at;
    issues[opener] = {
      start: at,
      end: at + 1,
      severity: 'warning',
      code: 'UNMATCHED_ACTION',
    };
  }

  return issues.filter((issue): issue is BraceIssue => issue !== null);
}
