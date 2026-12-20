// Build the shared text checker bundles and copy the vendored Markdown scripts.
// Usage: npm run build:text-checker
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'shared', 'vendor', 'text-checker');
const srcDir = path.join(root, 'shared', 'text-checker', 'src');

fs.mkdirSync(outDir, { recursive: true });

const aff = fs.readFileSync(path.join(root, 'node_modules', 'dictionary-en', 'index.aff'), 'utf8');
const dic = fs.readFileSync(path.join(root, 'node_modules', 'dictionary-en', 'index.dic'), 'utf8');

const dictionaryPlugin = {
  name: 'dictionary-text',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^virtual:dictionary-en\/(aff|dic)$/ }, (args) => ({
      path: args.path,
      namespace: 'dictionary-text',
    }));
    pluginBuild.onLoad({ filter: /.*/, namespace: 'dictionary-text' }, (args) => ({
      contents: `export default ${JSON.stringify(args.path.endsWith('/dic') ? dic : aff)};`,
      loader: 'js',
    }));
  },
};

const common = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  plugins: [dictionaryPlugin],
};

await build({
  ...common,
  entryPoints: [path.join(srcDir, 'worker.mjs')],
  outfile: path.join(outDir, 'worker.js'),
});

await build({
  ...common,
  entryPoints: [path.join(srcDir, 'fallback.mjs')],
  outfile: path.join(outDir, 'fallback.js'),
});

fs.copyFileSync(
  path.join(root, 'node_modules', 'markdown-it', 'dist', 'browser', 'markdown-it.umd.min.js'),
  path.join(root, 'shared', 'vendor', 'markdown-it.min.js'),
);

fs.copyFileSync(
  path.join(root, 'node_modules', 'dompurify', 'dist', 'purify.min.js'),
  path.join(root, 'shared', 'vendor', 'purify.min.js'),
);

for (const name of ['worker.js', 'fallback.js']) {
  const size = fs.statSync(path.join(outDir, name)).size;
  console.log(`${name}: ${(size / 1024).toFixed(1)} KB`);
}
console.log('Copied shared/vendor/markdown-it.min.js and shared/vendor/purify.min.js');
