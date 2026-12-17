import { readFileSync, readdirSync } from 'node:fs';

export interface Example {
  id: string;
  source: string;
}

export const fenceCases: Example[] = ['\u2028', '\u2029'].map(separator => ({
  id: 'fence-' + separator.charCodeAt(0).toString(16),
  source: ['~~~' + separator, '^^', '~~~', '^^', '@乙', '走。'].join('\n'),
}));

const fragments = [
  '^^', '%%', '~~~', '```', '<!--', '-->', '<div>', '', '@甲', '@乙', '@@', '++', '$$', '$$ 归航',
  '= Go', '  @乙', '    ^灯^', '> 甲', '- 乙', '# 换场', '---', '走。', '% 注', '^灯^', '{转身}',
  '$ {转}唱$', '+念+', '*甲 % 注*', '`% 注`', '[乙](url)', '甲&amp;乙', '\\^', '😀',
  '\u2028', '\u2029', '\ufeff', '\0', '\t', '  ',
];
const endings = ['\n', '\r\n', '\r'];

function* boundaries(): Generator<string> {
  for (const mark of ['^^', '%%']) {
    for (const ending of endings) {
      for (const [open, close] of [['~~~', '~~~'], ['```', '```'], ['<!--', '-->'], ['<div>', '']]) {
        for (const suffix of ['', '\u2028', '\u2029', '  ']) {
          for (const body of [
            [mark, open + suffix, mark, close],
            [open + suffix, mark, close, mark],
            [open + suffix, mark, mark, close],
            [mark, open + suffix, close],
          ]) {
            yield [...body, '@乙', '走。'].join(ending);
          }
        }
      }
      for (const prefix of [[], ['$$ 归航'], ['$$', '++']]) {
        for (const close of [[mark, '@乙'], ['@乙', mark], ['@乙']]) {
          yield [...prefix, '@甲', '= Wait', mark, '换景', ...close, '走。'].join(ending);
        }
      }
    }
  }
  for (const text of ['甲', '😀', '甲&amp;乙', '\u0000', '\ufeff乙', '  甲', '*乙*', '~~~', '# 甲', '1. 乙']) {
    for (const line of [text, '$' + text + '$', '^' + text + '^', '= ' + text, '++ % ' + text, text + '  % 注']) {
      yield ['$$', '@甲', line, '等。', '$$'].join('\n');
    }
  }
}

export function* generate(seed: number, runs: number): Generator<Example> {
  let state = seed;
  const pick = (items: string[]): string => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return items[Math.floor((state >>> 0) / 0x100000000 * items.length)];
  };
  for (let i = 0; i < runs; i += 1) {
    const ending = pick(endings);
    const rows = Array.from({ length: 2 + i % 7 }, () => {
      const part = pick(fragments);
      return i % 2 ? part + pick(['', ' ', '\t']) + pick(fragments) : part;
    });
    if (i % 3 === 0) rows.unshift('$$ 归航', '@甲');
    rows.push('@乙', '走。');
    yield { id: 'generated-' + i, source: rows.join(ending) };
  }
}

export function* corpus(seed: number, runs: number): Generator<Example> {
  const vectors: { id: string; input: string }[] = JSON.parse(readFileSync('spec/conformance-v1.json', 'utf8'));
  for (const { id, input } of vectors) yield { id: 'vector-' + id, source: input };
  yield { id: 'acceptance', source: readFileSync('apps/vscode/src/tests/fixtures/acceptance.dramark', 'utf8') };
  for (const name of readdirSync('legacy/examples').sort()) {
    if (name.endsWith('.dramark')) yield { id: 'legacy-' + name, source: readFileSync('legacy/examples/' + name, 'utf8') };
  }
  const witnesses = [
    ...fenceCases,
    { id: 'action-after-space', source: '@甲\n$ {转}唱$' },
    { id: 'action-after-space-comment', source: '@甲\n$ {转}唱$ % 注' },
    { id: 'interior-feff', source: '@甲\n\ufeff台词' },
  ];
  yield* witnesses;
  const known = new Set(witnesses.map(example => example.source));
  let index = 0;
  for (const source of boundaries()) {
    if (known.has(source)) continue;
    known.add(source);
    yield { id: 'boundary-' + index++, source };
  }
  yield* generate(seed, runs);
}
