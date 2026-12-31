import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

for (const directory of ['backend', 'intelligence', 'shared', 'scripts', 'evaluation', 'tests']) {
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.mjs')) {
      execFileSync(process.execPath, ['--check', resolve(entry.parentPath, entry.name)], { stdio: 'inherit' });
    }
  }
}
console.log('JavaScript syntax checks passed. Run npm --prefix frontend run check for TypeScript.');
