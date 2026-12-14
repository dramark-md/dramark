import { lintBraces } from './braces.js';
import type { Block, Inline, ParseResult } from './types.js';

export interface LintIssue {
  start: number;
  end: number;
  severity: 'warning' | 'hint';
  code: 'UNMATCHED_ACTION' | 'MISMATCHED_ACTION' | 'NESTED_ACTION' | 'NESTED_MODE' | 'ARITHMETIC_PLUS';
  message: string;
}

function markerPair(source: string, start: number, end: number, marker: string): { start: number; end: number } | undefined {
  const isEscaped = (index: number): boolean => {
    let slashes = 0;
    for (let cursor = index - 1; cursor >= start && source[cursor] === '\\'; cursor -= 1) slashes += 1;
    return slashes % 2 === 1;
  };
  for (let open = start; open < end; open += 1) {
    if (source[open] !== marker || isEscaped(open)) continue;
    const next = source[open + 1];
    if (next === ' ' || next === '\t') continue;
    for (let close = open + 1; close < end; close += 1) {
      if (close <= open + 1 || source[close] !== marker || isEscaped(close) || source[close - 1] === ' ' || source[close - 1] === '\t') continue;
      return { start: open, end: close + 1 };
    }
  }
  return undefined;
}

function nestedModeIssues(nodes: Inline[] = [], source: string): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const node of nodes) {
    if (node.type === 'song' || node.type === 'spoken') {
      const innerStart = node.start + 1;
      const innerEnd = Math.max(innerStart, node.end - 1);
      const masked = source.slice(innerStart, innerEnd).split('');
      const protect = (from: number, to: number): void => {
        for (let cursor = Math.max(innerStart, from); cursor < Math.min(innerEnd, to); cursor += 1) masked[cursor - innerStart] = ' ';
      };
      const maskChildren = (children: Inline[] = []): void => {
        for (const child of children) {
          if (child.type === 'action' || child.type === 'cue' || child.type === 'comment' || child.type === 'code' || child.type === 'html' || child.type === 'image') {
            protect(child.start, child.end);
          } else if (child.type === 'link') {
            const local = source.slice(child.start, child.end);
            const targetStart = local.indexOf('](');
            if (targetStart >= 0) protect(child.start + targetStart + 2, child.end - 1);
            maskChildren(child.children);
          } else {
            maskChildren(child.children);
          }
        }
      };
      maskChildren(node.children);
      const maskedInner = masked.join('');
      const marker = node.type === 'song' ? '+' : '$';
      let searchFrom = 0;
      while (searchFrom < maskedInner.length) {
        const pair = markerPair(maskedInner, searchFrom, maskedInner.length, marker);
        if (!pair) break;
        const hasArithmeticDigits = marker === '+' && /[0-9]/.test(maskedInner[pair.start - 1] ?? '') &&
          /[0-9]/.test(maskedInner[pair.start + 1] ?? '') && /[0-9]/.test(maskedInner[pair.end - 2] ?? '') &&
          /[0-9]/.test(maskedInner[pair.end] ?? '');
        if (!hasArithmeticDigits) {
          issues.push({
            start: innerStart + pair.start,
            end: innerStart + pair.end,
            severity: 'hint',
            code: 'NESTED_MODE',
            message: '检查是否意外嵌套了演唱与念白标记。',
          });
        }
        searchFrom = pair.end;
      }
      issues.push(...nestedModeIssues(node.children, source));
    } else if (node.type === 'emphasis' || node.type === 'strong') {
      issues.push(...nestedModeIssues(node.children, source));
    }
  }
  return issues;
}

function arithmeticIssues(nodes: Inline[], source: string): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const node of nodes) {
    if (node.type === 'song') {
      const innerStart = node.start + 1;
      const innerEnd = Math.max(innerStart, node.end - 1);
      const masked = source.slice(innerStart, innerEnd).split('');
      for (const child of node.children ?? []) {
        if (child.type === 'action' || child.type === 'cue' || child.type === 'comment' || child.type === 'code' || child.type === 'html') {
          for (let cursor = Math.max(innerStart, child.start); cursor < Math.min(innerEnd, child.end); cursor += 1) masked[cursor - innerStart] = ' ';
        }
      }
      const maskedText = masked.join('');
      let searchFrom = 0;
      while (searchFrom < maskedText.length) {
        const pair = markerPair(maskedText, searchFrom, maskedText.length, '+');
        if (!pair) break;
        if (/[0-9]/.test(maskedText[pair.start - 1] ?? '') && /[0-9]/.test(maskedText[pair.start + 1] ?? '') &&
          /[0-9]/.test(maskedText[pair.end - 2] ?? '') && /[0-9]/.test(maskedText[pair.end] ?? '')) {
        issues.push({
          start: innerStart + pair.start,
          end: innerStart + pair.end,
          severity: 'hint',
          code: 'ARITHMETIC_PLUS',
          message: '若要保留算式中的加号，可将其转义。',
        });
        }
        searchFrom = pair.end;
      }
    } else if (node.type === 'spoken' && node.start > 0 && node.end < source.length && source[node.start] === '+' && source[node.end - 1] === '+' &&
      /[0-9]/.test(source[node.start - 1] ?? '') && /[0-9]/.test(source[node.start + 1] ?? '') &&
      /[0-9]/.test(source[node.end - 2] ?? '') && /[0-9]/.test(source[node.end] ?? '')) {
      issues.push({
        start: node.start,
        end: node.end,
        severity: 'hint',
        code: 'ARITHMETIC_PLUS',
        message: '若要保留算式中的加号，可将其转义。',
      });
    }
    if (node.type === 'emphasis' || node.type === 'strong' || node.type === 'song' || node.type === 'spoken') issues.push(...arithmeticIssues(node.children ?? [], source));
  }
  return issues;
}

function maskProtected(source: string, block: Block): string {
  const masked = source.slice(block.start, block.end).split('');
  const mask = (start: number, end: number): void => {
    for (let cursor = Math.max(block.start, start); cursor < Math.min(block.end, end); cursor += 1) {
      const local = cursor - block.start;
      if (masked[local] !== '\r' && masked[local] !== '\n') masked[local] = ' ';
    }
  };
  const visit = (nodes: Inline[] = []): void => {
    for (const node of nodes) {
      if (node.type === 'code' || node.type === 'cue' || node.type === 'comment' || node.type === 'html' || node.type === 'image') {
        mask(node.start, node.end);
      } else if (node.type === 'link') {
        const local = source.slice(node.start, node.end);
        const destination = local.indexOf('](');
        if (destination >= 0) mask(node.start + destination + 2, node.end - 1);
        visit(node.children);
      } else {
        visit(node.children);
      }
    }
  };
  visit(block.children);
  return masked.join('');
}

function physicalLineSlices(source: string, block: Block): Array<{ text: string; offset: number }> {
  const lines: Array<{ text: string; offset: number }> = [];
  let start = 0;
  while (start < source.length) {
    let end = start;
    while (end < source.length && source[end] !== '\r' && source[end] !== '\n') end += 1;
    lines.push({ text: source.slice(start, end), offset: block.start + start });
    if (source[end] === '\r' && source[end + 1] === '\n') start = end + 2;
    else if (end < source.length) start = end + 1;
    else start = end;
  }
  return lines;
}

export function lintDraMark(result: ParseResult): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const block of result.blocks) {
    if (block.type !== 'dialogue' && block.type !== 'primary' && block.type !== 'scene' && block.type !== 'reference') continue;
    issues.push(...nestedModeIssues(block.children, result.source));
    issues.push(...arithmeticIssues(block.children ?? [], result.source));
    const maskedSource = maskProtected(result.source, block);
    for (const { text, offset } of physicalLineSlices(maskedSource, block)) {
      for (const issue of lintBraces(text, offset)) {
        const message = issue.code === 'UNMATCHED_ACTION'
          ? '动作括号未配对，请转义字面括号或补上对应闭符。'
          : issue.code === 'MISMATCHED_ACTION'
            ? '动作括号左右类型不匹配，请统一使用半角或全角括号。'
            : '动作括号疑似嵌套；动作按第一个同型右括号闭合。';
        issues.push({ ...issue, message });
      }
    }
  }
  const unique = new Map<string, LintIssue>();
  for (const issue of issues) unique.set(`${issue.start}:${issue.end}:${issue.code}`, issue);
  return [...unique.values()].sort((left, right) => left.start - right.start || left.end - right.end);
}
