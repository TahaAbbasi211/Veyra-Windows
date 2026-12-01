import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

async function main() {
  await Promise.all([
    build({
      entryPoints: [path.join(root, 'src/main/index.ts')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      outfile: path.join(root, 'dist/main/index.js'),
      external: ['electron'],
      sourcemap: false,
      logLevel: 'info',
    }),
    build({
      entryPoints: [path.join(root, 'src/preload/index.ts')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      outfile: path.join(root, 'dist/preload/index.js'),
      external: ['electron'],
      sourcemap: false,
      logLevel: 'info',
    }),
  ]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
