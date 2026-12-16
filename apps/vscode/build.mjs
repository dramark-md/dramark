import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(directory, '../..');
const v1Entry = path.resolve(root, 'dist/v1/index.js');

await esbuild.build({
  absWorkingDir: directory,
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.cjs',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  external: ['vscode'],
  sourcemap: false,
  minify: false,
  plugins: [
    {
      name: 'remark-dramark-v1',
      setup(build) {
        build.onResolve({ filter: /^remark-dramark\/v1$/ }, () => ({ path: v1Entry }));
      },
    },
  ],
});

console.log('built dist/extension.cjs');
