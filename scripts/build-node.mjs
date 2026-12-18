import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(root, '..');

await build({
  entryPoints: [path.join(projectRoot, 'electron', 'main.ts')],
  outfile: path.join(projectRoot, 'dist-electron', 'main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron', 'electron-updater'],
  sourcemap: true,
});
