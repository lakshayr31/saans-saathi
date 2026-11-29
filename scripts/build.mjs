import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'dist');
const runFile = promisify(execFile);
const client = await build({
  absWorkingDir: root,
  entryPoints: ['src/client/app.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  write: false,
  logLevel: 'warning',
});

const clientJs = client.outputFiles?.[0]?.text;
if (!clientJs) throw new Error('Client bundle was empty');
await mkdir(output, { recursive: true });
const builtCssPath = resolve(output, 'client.css');
await runFile(resolve(root, 'node_modules/.bin/tailwindcss'), [
  '-i', resolve(root, 'src/client/styles.css'), '-o', builtCssPath, '--minify',
], { cwd: root });
const clientCss = await readFile(builtCssPath, 'utf8');
if (!clientCss.trim()) throw new Error('Client styles were empty');

await mkdir(resolve(output, 'server'), { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/server/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  define: {
    __CLIENT_JS__: JSON.stringify(clientJs),
    __CLIENT_CSS__: JSON.stringify(clientCss),
  },
  logLevel: 'warning',
});

const manifest = await readFile(resolve(root, '.openai/hosting.json'), 'utf8');
await mkdir(resolve(output, '.openai'), { recursive: true });
await writeFile(resolve(output, '.openai/hosting.json'), manifest);

const artifact = await readFile(resolve(output, 'server/index.js'));
if (artifact.byteLength > 10_000_000) {
  throw new Error('Server bundle exceeds the 10 MB submission target');
}
console.log(`Built deployable Worker (${Math.ceil(artifact.byteLength / 1024)} KB)`);
