import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compare } from './compare.js';
import type { Parser } from './compare.js';
import { corpus } from './corpus.js';
import { reduceSource } from './reduce.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    baseline: { type: 'string', default: 'dist/v1/index.js' },
    seed: { type: 'string', default: '42' },
    runs: { type: 'string', default: '2000' },
    case: { type: 'string' },
    input: { type: 'string', multiple: true },
    help: { type: 'boolean', short: 'h' },
  },
});
const usage = 'Usage: bun run diff:v1 candidate.js [--baseline baseline.js] [--seed 1..4294967295] [--runs N] [--case ID] [--input file ...]';
if (values.help) {
  console.log(usage);
  process.exit(0);
}
const seed = Number(values.seed);
const runs = Number(values.runs);
if (positionals.length !== 1 || !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff
  || !Number.isSafeInteger(runs) || runs < 0) {
  throw new Error(usage);
}

async function load(entry: string): Promise<Parser> {
  const parser = await import(pathToFileURL(entry).href);
  if (typeof parser.parseDraMark !== 'function' || typeof parser.lintDraMark !== 'function') {
    throw new Error('Expected parseDraMark and lintDraMark in ' + entry);
  }
  return parser;
}

function show(value: unknown, limit = 240): string {
  const text = (JSON.stringify(value) ?? 'undefined').replace(/[\u2028\u2029\ufeff]/g,
    char => '\\u' + char.charCodeAt(0).toString(16));
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}

const baseline = await load(values.baseline);
const candidate = await load(positionals[0]);
if (baseline === candidate) throw new Error('Choose a separate candidate entry.');
const examples = values.input?.map((file, i) => ({
  id: 'file-' + i, source: readFileSync(file, 'utf8'),
})) ?? corpus(seed, runs);
const check = (source: string) => compare(baseline, candidate, source);
const groups = new Map<string, number>();
let total = 0;
let failures = 0;

for (const { id, source } of examples) {
  if (values.case !== undefined && values.case !== id) continue;
  total += 1;
  const difference = check(source);
  if (!difference) continue;
  failures += 1;
  const { signature } = difference;
  const count = groups.get(signature) ?? 0;
  groups.set(signature, count + 1);
  if (values.input) {
    console.log(id, difference.path);
  } else if (!count) {
    const reduced = reduceSource(source, text => check(text)?.signature === signature);
    const diff = check(reduced);
    if (diff?.signature !== signature) throw new Error('Unstable failure for ' + id);
    console.log(id, signature, source.length + ' -> ' + reduced.length, show(reduced, Infinity));
    console.log(' ', diff.path, show(diff.before), '->', show(diff.after));
  }
}
if (!total) throw new Error('No matching case: ' + values.case);
for (const [signature, count] of groups) console.log(count, signature);
console.log(values.input ? { total, failures } : { seed, runs, total, failures });
if (failures) process.exitCode = 1;
