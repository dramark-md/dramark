export interface BraceIssue {
  start: number;
  end: number;
  severity: 'warning' | 'hint';
  code: 'UNMATCHED_ACTION' | 'NESTED_ACTION';
}

export function lintBraces(text: string, offset: number): BraceIssue[] {
  const braces: number[] = [];
  const stack: number[] = [];
  const pairs = new Map<number, number>();
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] === '{') {
      stack.push(braces.length);
    } else if (text[i] === '}') {
      const open = stack.pop();
      if (open !== undefined) pairs.set(open, braces.length);
    } else {
      continue;
    }
    braces.push(i);
  }

  const issues: BraceIssue[] = [];
  for (let i = 0; i < braces.length; i++) {
    const start = offset + braces[i];
    if (text[braces[i]] === '{') {
      let close = i + 1;
      while (close < braces.length && text[braces[close]] === '{') close++;
      if (close === braces.length) {
        for (; i < braces.length; i++) {
          const at = offset + braces[i];
          issues.push({ start: at, end: at + 1, severity: 'warning', code: 'UNMATCHED_ACTION' });
        }
        break;
      }
      if (close > i + 1) {
        close = pairs.get(i) ?? close;
        issues.push({ start, end: offset + braces[close] + 1, severity: 'hint', code: 'NESTED_ACTION' });
      }
      i = close;
    } else {
      issues.push({ start, end: start + 1, severity: 'warning', code: 'UNMATCHED_ACTION' });
    }
  }
  return issues;
}
