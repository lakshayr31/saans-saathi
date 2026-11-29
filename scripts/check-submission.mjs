import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';

const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
  .toString('utf8')
  .split('\0')
  .filter(Boolean))];

const forbidden = files.filter((path) =>
  path === '.env' || path.startsWith('node_modules/') || path.startsWith('dist/'),
);
if (forbidden.length) {
  throw new Error(`Generated or secret files are tracked: ${forbidden.join(', ')}`);
}

const bytes = files.reduce((total, path) => total + statSync(path).size, 0);
if (bytes >= 10_000_000) {
  throw new Error(`Tracked source is ${bytes} bytes; the limit is under 10 MB`);
}
console.log(`Submission source: ${(bytes / 1_000_000).toFixed(2)} MB (<10 MB)`);
