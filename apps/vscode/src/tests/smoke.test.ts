import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lintDraMark, parseDraMark } from 'remark-dramark/v1';

const source = fs.readFileSync(new URL('./fixtures/acceptance.dramark', import.meta.url), 'utf8');

describe('package baseline', () => {
  it('reads the shared acceptance fixture through the public v1 entry', () => {
    const result = parseDraMark(source);
    expect(result.source).toBe(source);
    expect(source.length).toBe(150);
    expect(result.blocks[0]).toMatchObject({ type: 'frontmatter', start: 0, end: 86 });
    expect(result.diagnostics).toEqual([]);
    expect(lintDraMark(result)).toMatchObject([
      { code: 'REDUNDANT_MODE', severity: 'warning', start: 114, end: 119 },
    ]);
  });
});
